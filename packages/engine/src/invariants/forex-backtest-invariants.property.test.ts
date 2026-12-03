import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  Condition,
  DecimalString,
  ForexAccountCurrency,
  ForexExitRule,
  ForexLevel,
  ForexSideRules,
  ForexStrategyDefinition,
  ForexTimeframe,
  Instant,
  SessionDate,
} from "@fetha/contracts";
import type {
  Candle,
  ForexBacktestMetrics,
  ForexBacktestRun,
  ForexCloseReason,
  ForexSimulatedOperation,
  MarketView,
  Quote,
  Result,
  RunForexBacktestInput,
  TradingSession,
} from "../api";
import { forexCandleSlotsInRange, forexSessionsInRange } from "../internal/forex/calendar";
import { computeForexBacktestRun } from "../internal/forex/forex-backtest-run";
import { instantMs } from "../internal/instant";
import { assertDefined } from "../internal/invariant";
import { FOREX_PROVENANCE_BASE, forexQuote, forexView, minorUnits } from "../test/forex-support";
import { decimalString } from "../test/support";

const PAIR = "EURUSD";
const PIPETTE_SCALE = 5;
const SESSIONS: readonly TradingSession[] = forexSessionsInRange("2024-07-01", "2024-08-09");
const LAST_SESSION = assertDefined(SESSIONS.at(-1), "a last session");
// A session before the period, so a GBP account has a GBPUSD reading visible at the first fill.
const CONVERSION_SESSIONS = forexSessionsInRange("2024-06-28", "2024-08-09");

function closeVersusSma(comparator: ">" | "<", length: number): Condition {
  return {
    kind: "compare",
    left: { kind: "price", field: "close" },
    comparator,
    right: { kind: "indicator", indicator: { kind: "sma", length } },
  };
}

const levelArbitrary: fc.Arbitrary<ForexLevel> = fc.oneof(
  fc
    .integer({ min: 5, max: 80 })
    .map((pips): ForexLevel => ({ kind: "pips", pips: decimalString(String(pips)) })),
  fc
    .record({ length: fc.integer({ min: 1, max: 3 }), multiple: fc.integer({ min: 1, max: 3 }) })
    .map(({ length, multiple }): ForexLevel => ({
      kind: "atr",
      length,
      multiple: decimalString(String(multiple)),
    })),
  fc
    .integer({ min: 2, max: 3 })
    .map((length): ForexLevel => ({ kind: "indicator", indicator: { kind: "sma", length } })),
);

function sideArbitrary(
  entry: ">" | "<",
  exit: ">" | "<",
  bothSides: boolean,
): fc.Arbitrary<ForexSideRules> {
  return fc
    .record({
      entryLength: fc.integer({ min: 2, max: 4 }),
      exitLength: fc.integer({ min: 2, max: 4 }),
      stop: levelArbitrary,
      target: fc.option(levelArbitrary, { nil: null }),
      timeBars: fc.integer({ min: 1, max: 6 }),
      market: fc.shuffledSubarray(
        bothSides
          ? (["opposite_signal", "time", "condition"] as const)
          : (["time", "condition"] as const),
      ),
    })
    .map(({ entryLength, exitLength, stop, target, timeBars, market }) => ({
      entry: closeVersusSma(entry, entryLength),
      exit: [
        ...market.map((kind): ForexExitRule => {
          switch (kind) {
            case "opposite_signal":
              return { kind: "opposite_signal" };
            case "time":
              return { kind: "time", bars: timeBars };
            case "condition":
              return { kind: "condition", condition: closeVersusSma(exit, exitLength) };
          }
        }),
        { kind: "stop", level: stop },
        ...(target ? [{ kind: "target", level: target } as const] : []),
      ],
    }));
}

const definitionArbitrary = (timeframe: ForexTimeframe): fc.Arbitrary<ForexStrategyDefinition> =>
  fc
    .record({
      sides: fc.constantFrom("both", "long", "short"),
      shortEntry: fc.constantFrom(">" as const, "<" as const),
      fraction: fc.constantFrom("0.02", "1"),
    })
    .chain(({ sides, shortEntry, fraction }) =>
      fc
        .record({
          long: sideArbitrary(">", "<", sides === "both"),
          short: sideArbitrary(shortEntry, ">", sides === "both"),
        })
        .map(({ long, short }): ForexStrategyDefinition => ({
          instrument: "fx_pair",
          name: "invariants",
          timeframe,
          ...(sides === "short" ? {} : { long }),
          ...(sides === "long" ? {} : { short }),
          sizing: { kind: "fixed_risk", fraction: decimalString(fraction) },
        })),
    );

const price = (ticks: number): DecimalString => decimalString((ticks / 10_000).toFixed(4));

const stepArbitrary = fc.record({
  gap: fc.integer({ min: -8, max: 8 }),
  move: fc.integer({ min: -40, max: 40 }),
  up: fc.integer({ min: 0, max: 25 }),
  down: fc.integer({ min: 0, max: 25 }),
  present: fc.oneof(
    { weight: 6, arbitrary: fc.constant(true) },
    { weight: 1, arbitrary: fc.constant(false) },
  ),
});

function pairBarsArbitrary(timeframe: ForexTimeframe): fc.Arbitrary<Candle[]> {
  const slots = forexCandleSlotsInRange(SESSIONS, timeframe);
  return fc
    .array(stepArbitrary, { minLength: slots.length, maxLength: slots.length })
    .map((steps) => {
      let close = 11_000;
      return slots.flatMap((slot, index) => {
        const step = assertDefined(steps[index], "a step per slot");
        const open = close + step.gap;
        close = open + step.move;
        if (index >= 2 && !step.present) return [];
        return [
          {
            ticker: PAIR,
            timeframe,
            session: slot.session,
            asOf: slot.close,
            open: price(open),
            high: price(Math.max(open, close) + step.up),
            low: price(Math.min(open, close) - step.down),
            close: price(close),
            tradedQuantity: 0,
          },
        ];
      });
    });
}

const conversionBars: Candle[] = CONVERSION_SESSIONS.map((session, index) => {
  const close = price(12_700 + (index % 5) * 10);
  return {
    ticker: "GBPUSD",
    timeframe: "D1",
    session: session.date,
    asOf: session.close,
    open: close,
    high: close,
    low: close,
    close,
    tradedQuantity: 0,
  };
});

type Scenario = {
  definition: ForexStrategyDefinition;
  bars: Candle[];
  currency: ForexAccountCurrency;
  spreadPips: string;
  slippagePips: string;
  swap: boolean;
  stopOutLevel: string | null;
  walkForward: number | null;
  toIndex: number;
};

const scenarioArbitrary: fc.Arbitrary<Scenario> = fc
  .constantFrom<ForexTimeframe>("D1", "D1", "240m")
  .chain((timeframe) =>
    fc.record({
      definition: definitionArbitrary(timeframe),
      bars: pairBarsArbitrary(timeframe),
      currency: fc.constantFrom<ForexAccountCurrency>("USD", "EUR", "GBP"),
      spreadPips: fc.constantFrom("0", "1", "2.5"),
      slippagePips: fc.constantFrom("0", "0.5"),
      swap: fc.boolean(),
      stopOutLevel: fc.constantFrom(null, "1"),
      walkForward: fc.constantFrom(null, 5),
      toIndex: fc.integer({ min: 0, max: SESSIONS.length - 2 }),
    }),
  );

const sessionAt = (index: number): TradingSession =>
  assertDefined(SESSIONS[index], "a session in range");

function inputOf(scenario: Scenario, to: SessionDate, rows: MarketView): RunForexBacktestInput {
  return {
    view: rows,
    config: {
      strategy: { id: "invariants", definition: scenario.definition },
      instrument: {
        pair: PAIR,
        spreadPips: decimalString(scenario.spreadPips),
        ...(scenario.swap
          ? {
              swap: {
                kind: "pips_per_night",
                long: decimalString("-0.37"),
                short: decimalString("0.12"),
              },
            }
          : {}),
      },
      account: {
        currency: scenario.currency,
        ...(scenario.stopOutLevel ? { stopOutLevel: decimalString(scenario.stopOutLevel) } : {}),
      },
      period: { from: sessionAt(0).date, to },
      initialCapital: minorUnits(1_000_000),
      slippagePips: decimalString(scenario.slippagePips),
      walkForward: scenario.walkForward ? { windowSessions: scenario.walkForward } : null,
    },
  };
}

const viewOf = (candles: Candle[], quotes: Quote[] = []): MarketView =>
  forexView({ candles: [...candles, ...conversionBars], quotes });

const run = (input: RunForexBacktestInput): Result<ForexBacktestRun> =>
  computeForexBacktestRun(input, FOREX_PROVENANCE_BASE);

function withoutTruncation(result: Result<ForexBacktestRun>): unknown {
  if (!result.ok) return result;
  return { ...result.value, provenance: { ...result.value.provenance, truncated: null } };
}

const shuffle = <T>(rows: readonly T[], seed: number): T[] => {
  const copy = [...rows];
  let s = seed;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    const a = assertDefined(copy[i], "shuffle: index out of bounds");
    copy[i] = assertDefined(copy[j], "shuffle: index out of bounds");
    copy[j] = a;
  }
  return copy;
};

const later = (at: Instant, hours: number): Instant =>
  new Date(instantMs(at) + hours * 3_600_000).toISOString();

const TIMEOUT = 120_000;

describe("runForexBacktest keeps the frozen invariants (ADR-0013, ADR-0089)", () => {
  it(
    "I1 future-blind: rows after the run's end instant change only provenance.truncated, which reports them",
    () => {
      fc.assert(
        fc.property(scenarioArbitrary, (scenario) => {
          const to = sessionAt(scenario.toIndex);
          const visible = scenario.bars.filter((bar) => instantMs(bar.asOf) <= instantMs(to.close));
          const future = scenario.bars.filter((bar) => instantMs(bar.asOf) > instantMs(to.close));
          const futureQuotes = [
            forexQuote(PAIR, later(to.close, 1), { bid: "1.09", ask: "1.0902" }),
            forexQuote("GBPUSD", later(to.close, 30), { last: "1.27" }),
          ];
          const base = run(inputOf(scenario, to.date, viewOf(visible)));
          const appended = run(
            inputOf(scenario, to.date, viewOf([...visible, ...future], futureQuotes)),
          );
          expect(withoutTruncation(appended)).toEqual(withoutTruncation(base));
          if (appended.ok) {
            expect(appended.value.provenance.truncated.length).toBeGreaterThan(0);
          }
        }),
        { numRuns: 60 },
      );
    },
    TIMEOUT,
  );

  it(
    "I3 order-invariance: any permutation of the view's candles and quotes leaves the run deep-equal",
    () => {
      fc.assert(
        fc.property(scenarioArbitrary, fc.nat(), (scenario, seed) => {
          const quotes = [forexQuote(PAIR, later(sessionAt(3).close, 2), { last: "1.1" })];
          const to = LAST_SESSION.date;
          const view = viewOf(scenario.bars, quotes);
          const shuffled = {
            ...view,
            candles: shuffle(view.candles, seed),
            quotes: shuffle(view.quotes, seed + 1),
          };
          expect(run(inputOf(scenario, to, shuffled))).toEqual(run(inputOf(scenario, to, view)));
        }),
        { numRuns: 60 },
      );
    },
    TIMEOUT,
  );

  it(
    "I4 determinism: identical inputs round-tripped through JSON give a byte-identical run",
    () => {
      fc.assert(
        fc.property(scenarioArbitrary, (scenario) => {
          const input = inputOf(scenario, LAST_SESSION.date, viewOf(scenario.bars));
          const copy = JSON.parse(JSON.stringify(input)) as RunForexBacktestInput;
          expect(JSON.stringify(run(copy))).toBe(JSON.stringify(run(input)));
        }),
        { numRuns: 40 },
      );
    },
    TIMEOUT,
  );
});

function isCanonicalAtLeast(value: string, scale: number): boolean {
  const decimals = value.includes(".") ? (value.split(".")[1] ?? "").length : 0;
  return (
    /^-?(0|[1-9]\d*)(\.\d+)?$/.test(value) &&
    !/^-0(\.0+)?$/.test(value) &&
    decimals === Math.max(scale, new Decimal(value).decimalPlaces())
  );
}

const isExactlyAt = (value: string, scale: number): boolean =>
  isCanonicalAtLeast(value, scale) && (value.split(".")[1] ?? "").length === scale;

const isMinorUnits = (value: number): boolean =>
  Number.isSafeInteger(value) && !Object.is(value, -0);

function checkOperation(op: ForexSimulatedOperation): void {
  expect(Number.isSafeInteger(op.units) && op.units > 0).toBe(true);
  expect(isCanonicalAtLeast(op.lots, 2)).toBe(true);
  for (const value of [
    op.entryReference,
    op.entry,
    op.stop,
    op.target,
    op.exitReference,
    op.exit,
  ]) {
    if (value !== null) expect(isCanonicalAtLeast(value, PIPETTE_SCALE)).toBe(true);
  }
  for (const money of [op.risk, op.pricePnl, op.spread, op.slippage, op.pnl, op.swap?.amount]) {
    if (money) expect(isMinorUnits(money.minorUnits)).toBe(true);
  }
  if (op.swap) expect(Number.isSafeInteger(op.swap.nights)).toBe(true);
}

function checkMetrics(metrics: ForexBacktestMetrics): void {
  for (const count of [metrics.sessions, metrics.operations, metrics.stopOuts]) {
    expect(Number.isSafeInteger(count)).toBe(true);
  }
  for (const ratio of [
    metrics.totalReturn,
    metrics.cagr,
    metrics.maxDrawdown,
    metrics.sharpe,
    metrics.winRate,
    metrics.profitFactor,
    metrics.exposure,
  ]) {
    if (ratio !== null) expect(isExactlyAt(ratio, 6)).toBe(true);
  }
  for (const money of [metrics.spread, metrics.slippage, metrics.swap]) {
    expect(isMinorUnits(money.minorUnits)).toBe(true);
  }
}

function checkRun(result: ForexBacktestRun): void {
  result.operations.forEach(checkOperation);
  for (const point of result.equityCurve) {
    expect(isMinorUnits(point.equity.minorUnits) && isMinorUnits(point.cash.minorUnits)).toBe(true);
    expect(isExactlyAt(point.drawdown, 6)).toBe(true);
  }
  checkMetrics(result.metrics);
  for (const window of result.walkForward ?? []) checkMetrics(window.metrics);
  const signal = result.signalAtEnd;
  if (signal) {
    for (const level of [signal.stop, signal.target]) {
      if (level) {
        const value = level.kind === "distance" ? level.distance : level.price;
        expect(isExactlyAt(value, PIPETTE_SCALE)).toBe(true);
      }
    }
    for (const reading of signal.indicators) {
      if (reading.value !== null) expect(isExactlyAt(reading.value, PIPETTE_SCALE)).toBe(true);
    }
  }
}

describe("I5 numeric discipline for runForexBacktest (ADR-0088 section 3, ADR-0089)", () => {
  it(
    "integer minor units and units, prices at the pipette scale or finer, lots at 2, ratios at 6, JSON identity",
    () => {
      fc.assert(
        fc.property(scenarioArbitrary, (scenario) => {
          const result = run(inputOf(scenario, LAST_SESSION.date, viewOf(scenario.bars)));
          if (!result.ok) return;
          checkRun(result.value);
          expect(JSON.parse(JSON.stringify(result.value))).toEqual(result.value);
        }),
        { numRuns: 60 },
      );
    },
    TIMEOUT,
  );
});

const MARKET_EXITS = new Set<ForexCloseReason>(["condition", "opposite_signal", "time"]);

// A market exit queued at the last bar's close fills at the next bar's open, which a forex session
// shares with the previous close; an exit inside a bar closes at that bar's close.
const settledBy = (op: ForexSimulatedOperation, lastClose: Instant): boolean =>
  MARKET_EXITS.has(op.closeReason)
    ? instantMs(op.closedAt) < instantMs(lastClose)
    : instantMs(op.closedAt) <= instantMs(lastClose);

function openSide(op: ForexSimulatedOperation) {
  return {
    id: op.id,
    side: op.side,
    units: op.units,
    lots: op.lots,
    signalAt: op.signalAt,
    openedAt: op.openedAt,
    entryReference: op.entryReference,
    entry: op.entry,
    stop: op.stop,
    target: op.target,
    risk: op.risk,
    limitedBy: op.limitedBy,
  };
}

describe("I7 prefix consistency for runForexBacktest (ADR-0013, ADR-0089)", () => {
  it(
    "a run to D and a run past D agree on the curve through D, every fill and every operation settled by D; the shorter one values what is still held with period_end",
    () => {
      fc.assert(
        fc.property(scenarioArbitrary, (scenario) => {
          const d = sessionAt(scenario.toIndex);
          const view = viewOf(scenario.bars);
          const longer = run(inputOf(scenario, LAST_SESSION.date, view));
          if (!longer.ok) return;
          const shorter = run(inputOf(scenario, d.date, view));
          if (!shorter.ok) throw new Error(`I7: the shorter run failed: ${shorter.error.code}`);
          const lastClose = assertDefined(
            scenario.bars.filter((bar) => instantMs(bar.asOf) <= instantMs(d.close)).at(-1),
            "I7: a bar through D",
          ).asOf;

          expect(shorter.value.equityCurve).toEqual(
            longer.value.equityCurve.filter((point) => point.session <= d.date),
          );
          expect(shorter.value.missedEntries).toEqual(
            longer.value.missedEntries.filter(
              (missed) => instantMs(missed.signalAt) < instantMs(lastClose),
            ),
          );

          const opened = longer.value.operations.filter(
            (op) => instantMs(op.signalAt) < instantMs(lastClose),
          );
          expect(shorter.value.operations.map((op) => op.id)).toEqual(opened.map((op) => op.id));
          for (const [index, op] of shorter.value.operations.entries()) {
            const counterpart = assertDefined(opened[index], "I7: the longer run's operation");
            if (settledBy(counterpart, lastClose)) {
              expect(op).toEqual(counterpart);
            } else {
              expect(op.closeReason).toBe("period_end");
              expect(op.closedAt).toBe(lastClose);
              expect(openSide(op)).toEqual(openSide(counterpart));
            }
          }
        }),
        { numRuns: 60 },
      );
    },
    TIMEOUT,
  );

  it("the scenarios reach operations held across D and settled before it, so the check above is not vacuous", () => {
    const samples = fc.sample(scenarioArbitrary, { numRuns: 60, seed: 414 });
    let heldAcross = 0;
    let settledBefore = 0;
    for (const scenario of samples) {
      const d = sessionAt(scenario.toIndex);
      const shorter = run(inputOf(scenario, d.date, viewOf(scenario.bars)));
      if (!shorter.ok) continue;
      heldAcross += shorter.value.operations.some((op) => op.closeReason === "period_end") ? 1 : 0;
      settledBefore += shorter.value.operations.some((op) => op.closeReason !== "period_end")
        ? 1
        : 0;
    }
    expect(heldAcross).toBeGreaterThan(5);
    expect(settledBefore).toBeGreaterThan(5);
  });
});
