import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  Condition,
  DecimalString,
  ForexExitRule,
  ForexLevel,
  ForexSideRules,
  ForexStrategyDefinition,
  ForexTimeframe,
  IndicatorSpec,
  Instant,
  MinorUnits,
  SessionDate,
} from "@fetha/contracts";
import type { Candle } from "../api";
import { forexCandleSlotsInRange, forexSessionsInRange } from "../internal/forex/calendar";
import { computeForexCalendar } from "../internal/forex/forex-calendar";
import { markForexAccount } from "../internal/forex/mark-forex-account";
import { priceForexOperation } from "../internal/forex/price-forex-operation";
import { computeForexBacktestRun } from "../internal/forex/forex-backtest-run";
import { FOREX_PROVENANCE_BASE, forexView } from "../test/forex-support";
import {
  markForexAccountInputArbitrary,
  priceForexOperationInputArbitrary,
} from "./forex-arbitraries";

const pad = (value: number, width: number) => String(value).padStart(width, "0");

// Calendar-shaped strings well past the supported range on both sides, impossible days
// included, plus arbitrary text.
const dateLike = fc
  .tuple(
    fc.integer({ min: 0, max: 9999 }),
    fc.integer({ min: 0, max: 13 }),
    fc.integer({ min: 0, max: 32 }),
  )
  .map(([year, month, day]) => `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`);
const monthDay = fc.tuple(fc.integer({ min: 0, max: 13 }), fc.integer({ min: 0, max: 32 }));

// Within one year when both ends are calendar-shaped, so a valid range stays a few hundred
// sessions long.
const calendarRangeLike: fc.Arbitrary<{ from: SessionDate; to: SessionDate }> = fc.oneof(
  fc
    .tuple(fc.integer({ min: 0, max: 9999 }), monthDay, monthDay)
    .map(([year, [fromMonth, fromDay], [toMonth, toDay]]) => ({
      from: `${pad(year, 4)}-${pad(fromMonth, 2)}-${pad(fromDay, 2)}`,
      to: `${pad(year, 4)}-${pad(toMonth, 2)}-${pad(toDay, 2)}`,
    })),
  fc.record({ from: fc.oneof(dateLike, fc.string()), to: fc.oneof(dateLike, fc.string()) }),
);
const instantLike: fc.Arbitrary<Instant> = fc.oneof(
  fc
    .tuple(dateLike, fc.integer({ min: 0, max: 25 }), fc.integer({ min: 0, max: 61 }))
    .map(([date, hour, minute]) => `${date}T${pad(hour, 2)}:${pad(minute, 2)}:00.000Z`),
  fc.string(),
);

// A forex run's input in its own TypeScript shape. Two thirds of the draws are valid in every
// scalar, so the run walks its bars; the rest draw each scalar mostly from valid values and
// otherwise from values the contracts schemas refuse, so each refusal is reached on its own.
function pick<T>(valid: boolean, good: readonly T[], bad: readonly T[]): fc.Arbitrary<T> {
  if (valid) return fc.constantFrom(...good);
  return fc.oneof(
    { weight: 4, arbitrary: fc.constantFrom(...good) },
    { weight: 1, arbitrary: fc.constantFrom(...bad) },
  );
}
// A 33-character decimal is one past the engine's bound, and a 500,000-digit one is what an
// unbounded string would let a caller have re-parsed at every bar.
const BAD_DECIMALS = [
  "0",
  "-1",
  "1e3",
  "abc",
  "",
  `1.${"0".repeat(31)}`,
  `0.${"1".repeat(500_000)}`,
];
const BAD_COUNTS = [-1, 0, 1.5, Number.NaN];
const decimalOf = (valid: boolean, ...good: string[]): fc.Arbitrary<DecimalString> =>
  pick(valid, good, BAD_DECIMALS).map((value) => value as DecimalString);

function indicatorArbitrary(valid: boolean, priceUnit = false): fc.Arbitrary<IndicatorSpec> {
  const lengthKinds = priceUnit
    ? (["sma", "ema", "donchian_high", "donchian_low"] as const)
    : (["sma", "ema", "rsi", "atr", "donchian_high", "donchian_low", "adx"] as const);
  const kinds: fc.Arbitrary<IndicatorSpec>[] = [
    fc
      .record({ kind: fc.constantFrom(...lengthKinds), length: pick(valid, [1, 2, 3], BAD_COUNTS) })
      .map((spec) => spec as IndicatorSpec),
    fc
      .record({
        kind: fc.constantFrom("bollinger_upper" as const, "bollinger_lower" as const),
        length: pick(valid, [2, 3], [1, ...BAD_COUNTS]),
        deviations: decimalOf(valid, "1", "2"),
      })
      .map((spec) => spec as IndicatorSpec),
  ];
  if (!valid) {
    kinds.push(
      fc.record({
        kind: fc.constant("iv_rank" as const),
        lookbackSessions: pick(valid, [2, 20], BAD_COUNTS),
      }),
    );
  }
  return fc.oneof(...kinds);
}

function conditionArbitrary(valid: boolean): fc.Arbitrary<Condition> {
  const operand = fc.oneof(
    fc.record({ kind: fc.constant("price" as const), field: fc.constant("close" as const) }),
    fc.record({ kind: fc.constant("indicator" as const), indicator: indicatorArbitrary(valid) }),
  );
  return fc.record({
    kind: fc.constant("compare" as const),
    left: operand,
    comparator: fc.constantFrom(">" as const, "<" as const),
    right: fc.oneof(
      fc.record({
        kind: fc.constant("constant" as const),
        value: pick(valid, ["1.1", "0"], ["abc", "1e3", "", `1.${"0".repeat(31)}`]).map(
          (value) => value as DecimalString,
        ),
      }),
      operand,
    ),
  });
}

function levelArbitrary(valid: boolean): fc.Arbitrary<ForexLevel> {
  return fc.oneof(
    fc.record({ kind: fc.constant("pips" as const), pips: decimalOf(valid, "5", "20", "100") }),
    fc.record({
      kind: fc.constant("atr" as const),
      length: pick(valid, [1, 2, 3], BAD_COUNTS),
      multiple: decimalOf(valid, "0.5", "2"),
    }),
    fc.record({
      kind: fc.constant("indicator" as const),
      indicator: valid ? indicatorArbitrary(true, true) : indicatorArbitrary(false),
    }),
  );
}

function exitArbitrary(valid: boolean): fc.Arbitrary<ForexExitRule> {
  return fc.oneof(
    fc.record({
      kind: fc.constantFrom("stop" as const, "target" as const),
      level: levelArbitrary(valid),
    }),
    fc.record({
      kind: fc.constant("time" as const),
      bars: pick(valid, [1, 2, 3, 500], [0, 501, 1.5]),
    }),
    fc.constant({ kind: "opposite_signal" as const }),
    fc.record({ kind: fc.constant("condition" as const), condition: conditionArbitrary(valid) }),
  );
}

// A valid side has its one stop and at most one of each other kind, in any order; an
// adversarial one any list of up to twelve exits.
function sideArbitrary(valid: boolean): fc.Arbitrary<ForexSideRules> {
  const coherentExits = fc
    .record({
      stop: fc.record({ kind: fc.constant("stop" as const), level: levelArbitrary(true) }),
      others: fc.subarray([
        { kind: "target" as const },
        { kind: "time" as const },
        { kind: "opposite_signal" as const },
        { kind: "condition" as const },
      ]),
      target: levelArbitrary(true),
      bars: fc.constantFrom(1, 2, 3),
      condition: conditionArbitrary(true),
    })
    .chain(({ stop, others, target, bars, condition }) =>
      fc.shuffledSubarray(
        [
          stop,
          ...others.map((other): ForexExitRule => {
            switch (other.kind) {
              case "target":
                return { kind: "target", level: target };
              case "time":
                return { kind: "time", bars };
              case "opposite_signal":
                return { kind: "opposite_signal" };
              case "condition":
                return { kind: "condition", condition };
            }
          }),
        ],
        { minLength: others.length + 1 },
      ),
    );
  return fc.record({
    entry: conditionArbitrary(valid),
    exit: valid ? coherentExits : fc.array(exitArbitrary(false), { maxLength: 12 }),
  });
}

function definitionArbitrary(valid: boolean): fc.Arbitrary<ForexStrategyDefinition> {
  return fc
    .record({
      timeframe: pick(valid, ["60m", "240m", "D1"], ["15m", "W1"]),
      sides: valid
        ? fc.constantFrom("long", "short", "both")
        : fc.constantFrom("long", "short", "both", "none"),
      long: sideArbitrary(valid),
      short: sideArbitrary(valid),
      fraction: decimalOf(valid, "0.02", "0.5", "1"),
    })
    .map(({ timeframe, sides, long, short, fraction }) => {
      const withoutOpposite = (side: ForexSideRules): ForexSideRules =>
        valid && sides !== "both"
          ? { ...side, exit: side.exit.filter((rule) => rule.kind !== "opposite_signal") }
          : side;
      return {
        instrument: "fx_pair" as const,
        name: "totality",
        timeframe: timeframe as ForexTimeframe,
        ...(sides === "long" || sides === "both" ? { long: withoutOpposite(long) } : {}),
        ...(sides === "short" || sides === "both" ? { short: withoutOpposite(short) } : {}),
        sizing: { kind: "fixed_risk" as const, fraction },
      };
    });
}

const SESSIONS = forexSessionsInRange("2024-07-01", "2024-07-12");

// EURUSD bars on the strategy's own slots, some missing, from a tick walk; adversarial draws may
// misalign them or start near zero, where the walk can cross it.
const barsArbitrary = (timeframe: string, valid: boolean): fc.Arbitrary<Candle[]> => {
  const slots = forexCandleSlotsInRange(
    SESSIONS,
    timeframe === "60m" || timeframe === "240m" ? timeframe : "D1",
  ).slice(0, 40);
  return fc
    .record({
      steps: fc.array(fc.integer({ min: valid ? -60 : -400, max: valid ? 60 : 400 }), {
        minLength: slots.length,
        maxLength: slots.length,
      }),
      present: fc.array(pick(valid, [true, true, true, false], [false]), {
        minLength: slots.length,
        maxLength: slots.length,
      }),
      start: pick(valid, [11_000], [300, 0]),
      shift: pick(valid, [0], [1_800_000]),
    })
    .map(({ steps, present, start, shift }) => {
      let close = start;
      return slots.flatMap((slot, index) => {
        const open = close;
        close = open + (steps[index] ?? 0);
        if (present[index] === false) return [];
        const price = (ticks: number) => (ticks / 10_000).toFixed(4) as DecimalString;
        return [
          {
            ticker: "EURUSD",
            timeframe: timeframe as Candle["timeframe"],
            session: slot.session,
            asOf: new Date(Date.parse(slot.close) - shift).toISOString(),
            open: price(open),
            high: price(Math.max(open, close) + 20),
            low: price(Math.min(open, close) - 20),
            close: price(close),
            tradedQuantity: 0,
          },
        ];
      });
    });
};

function runInputOf(valid: boolean) {
  return definitionArbitrary(valid).chain((definition) =>
    fc.record({
      definition: fc.constant(definition),
      candles: barsArbitrary(definition.timeframe, valid),
      period: valid
        ? fc.constant({ from: "2024-07-01", to: "2024-07-12" })
        : fc.oneof(
            { weight: 4, arbitrary: fc.constant({ from: "2024-07-01", to: "2024-07-12" }) },
            { weight: 1, arbitrary: calendarRangeLike },
          ),
      initialCapital: pick(valid, [100, 1_000_000, Number.MAX_SAFE_INTEGER], [-1, 0, 1.5, 1e20]),
      spreadPips: pick<DecimalString | undefined>(valid, ["0", "1", "2.5"] as DecimalString[], [
        undefined,
        "-1" as DecimalString,
      ]),
      slippagePips: decimalOf(valid, "0", "0.5"),
      stopOutLevel: pick<DecimalString | undefined>(
        valid,
        [undefined, "0.5" as DecimalString, "1" as DecimalString],
        ["0" as DecimalString, "2" as DecimalString],
      ),
      windowSessions: pick<number | null>(valid, [null, 1, 5], [0, 1.5]),
    }),
  );
}

function withConstant(condition: Condition, value: DecimalString): Condition {
  switch (condition.kind) {
    case "compare":
      return { ...condition, right: { kind: "constant", value } };
    case "not":
      return { ...condition, condition: withConstant(condition.condition, value) };
    case "and":
    case "or":
      return {
        ...condition,
        conditions: condition.conditions.map((child) => withConstant(child, value)) as [
          Condition,
          ...Condition[],
        ],
      };
  }
}

// An otherwise valid run whose long entry compares against a malformed or over-long constant:
// only then does the constant reach the condition evaluator, so the adversarial draws above,
// which nearly always fail earlier, cannot stand in for it.
const badConstantRunArbitrary = fc
  .tuple(
    runInputOf(true),
    fc.constantFrom("abc", "1e3", "", `1.${"0".repeat(31)}`, `0.${"1".repeat(500_000)}`),
  )
  .map(([input, value]) => {
    const long = input.definition.long ?? input.definition.short;
    if (!long) return input;
    return {
      ...input,
      definition: {
        ...input.definition,
        long: { ...long, entry: withConstant(long.entry, value as DecimalString) },
      },
    };
  });

// An otherwise valid run whose long entry is an `or` of that entry repeated, around the cap on
// condition nodes and far past it.
const wideConditionRunArbitrary = fc
  .tuple(runInputOf(true), fc.constantFrom(1, 99, 199, 200, 100_000))
  .map(([input, copies]) => {
    const long = input.definition.long ?? input.definition.short;
    if (!long) return input;
    const entry: Condition = {
      kind: "or",
      conditions: Array.from({ length: copies }, () => long.entry) as [Condition, ...Condition[]],
    };
    return { ...input, definition: { ...input.definition, long: { ...long, entry } } };
  });

const runInputArbitrary = fc.oneof(
  { weight: 2, arbitrary: runInputOf(true) },
  { weight: 1, arbitrary: runInputOf(false) },
  { weight: 1, arbitrary: badConstantRunArbitrary },
  { weight: 1, arbitrary: wideConditionRunArbitrary },
);

describe("forex methods return a Result, never a throw, for any input a caller can build (ADR-0088)", () => {
  it("forexCalendar", () => {
    fc.assert(
      fc.property(
        calendarRangeLike,
        fc.constantFrom<ForexTimeframe>("60m", "240m", "D1"),
        ({ from, to }, timeframe) => {
          expect(typeof computeForexCalendar({ from, to, timeframe }).ok).toBe("boolean");
        },
      ),
      { numRuns: 300 },
    );
  }, 30_000);

  it("priceForexOperation with any `at` and any row stamps", () => {
    fc.assert(
      fc.property(
        priceForexOperationInputArbitrary,
        instantLike,
        instantLike,
        dateLike,
        (input, at, stamp, session) => {
          const quotes = input.view.quotes.map((quote) => ({ ...quote, asOf: stamp }));
          const candles = input.view.candles.map((candle) => ({ ...candle, asOf: stamp, session }));
          for (const view of [input.view, { ...input.view, quotes }, { ...input.view, candles }]) {
            const result = priceForexOperation({ ...input, at, view }, FOREX_PROVENANCE_BASE);
            expect(typeof result.ok).toBe("boolean");
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("markForexAccount with any `at` and any `openedAt`", () => {
    fc.assert(
      fc.property(markForexAccountInputArbitrary, instantLike, instantLike, (input, at, opened) => {
        const operations = input.operations.map((operation) => ({
          ...operation,
          openedAt: opened,
        }));
        for (const candidate of [
          { ...input, at },
          { ...input, operations },
        ]) {
          const result = markForexAccount(candidate, FOREX_PROVENANCE_BASE);
          expect(typeof result.ok).toBe("boolean");
        }
      }),
      { numRuns: 300 },
    );
  }, 60_000);

  it("runForexBacktest (the run it assembles) with any definition, config and bars of the input's shape", () => {
    fc.assert(
      fc.property(runInputArbitrary, (input) => {
        const result = computeForexBacktestRun(
          {
            view: forexView({ candles: input.candles }),
            config: {
              strategy: { id: "totality", definition: input.definition },
              instrument: {
                pair: "EURUSD",
                ...(input.spreadPips === undefined ? {} : { spreadPips: input.spreadPips }),
              },
              account: {
                currency: "USD",
                ...(input.stopOutLevel === undefined ? {} : { stopOutLevel: input.stopOutLevel }),
              },
              period: input.period,
              initialCapital: input.initialCapital as MinorUnits,
              slippagePips: input.slippagePips,
              walkForward:
                input.windowSessions === null ? null : { windowSessions: input.windowSessions },
            },
          },
          FOREX_PROVENANCE_BASE,
        );
        expect(typeof result.ok).toBe("boolean");
      }),
      { numRuns: 400 },
    );
  }, 60_000);
});
