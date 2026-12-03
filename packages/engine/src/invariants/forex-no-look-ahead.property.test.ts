import Decimal from "decimal.js";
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
  Instant,
} from "@fetha/contracts";
import type {
  Candle,
  ForexBacktestConfig,
  ForexCandleSlot,
  ForexCloseReason,
  ForexSimulatedOperation,
  Side,
} from "../api";
import { forexCandleSlotsInRange, forexSessionsInRange } from "../internal/forex/calendar";
import { priceForexOperation } from "../internal/forex/price-forex-operation";
import { walkForexBars, type ForexBarLoop } from "../internal/forex/run-forex-backtest";
import { instantMs } from "../internal/instant";
import { assertDefined } from "../internal/invariant";
import { FOREX_PROVENANCE_BASE, forexView, minorUnits } from "../test/forex-support";
import { decimalString } from "../test/support";

type Timeframe = Extract<ForexTimeframe, "D1" | "240m">;
type Pair = "EURUSD" | "EURGBP";

const SESSIONS = forexSessionsInRange("2024-07-01", "2024-09-30");
const LAST_SESSION = assertDefined(SESSIONS.at(-1), "forex no-look-ahead: a last session").date;
const SLOTS: Record<Timeframe, readonly ForexCandleSlot[]> = {
  D1: forexCandleSlotsInRange(SESSIONS, "D1"),
  "240m": forexCandleSlotsInRange(SESSIONS, "240m"),
};
const MAX_BARS = 45;
// EURGBP in a USD account converts through GBPUSD, read at `o_t` for fills and closes inside a
// bar and at `c_t` for marks.
const CONVERSION_PAIR = "GBPUSD";
const START_TICKS: Record<Pair | typeof CONVERSION_PAIR, number> = {
  EURUSD: 11_000,
  EURGBP: 8_500,
  GBPUSD: 12_700,
};

type Step = { gap: number; move: number; up: number; down: number };

const stepArbitrary: fc.Arbitrary<Step> = fc.record({
  gap: fc.integer({ min: -10, max: 10 }),
  move: fc.integer({ min: -40, max: 40 }),
  up: fc.integer({ min: 0, max: 20 }),
  down: fc.integer({ min: 0, max: 20 }),
});

const ticks = (value: number): string => (value / 10_000).toFixed(4);

// Bars in price ticks of 0.0001: each opens a small gap from the previous close.
function candlesOf(
  ticker: string,
  timeframe: Timeframe,
  slots: readonly ForexCandleSlot[],
  steps: readonly Step[],
  from: number,
) {
  let previousClose = from;
  return slots.map((slot, index): Candle => {
    const step = assertDefined(steps[index], "forex no-look-ahead: a step per slot");
    const open = previousClose + step.gap;
    const close = open + step.move;
    previousClose = close;
    return {
      ticker,
      timeframe,
      session: slot.session,
      asOf: slot.close,
      open: decimalString(ticks(open)),
      high: decimalString(ticks(Math.max(open, close) + step.up)),
      low: decimalString(ticks(Math.min(open, close) - step.down)),
      close: decimalString(ticks(close)),
      tradedQuantity: 0,
    };
  });
}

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
    .integer({ min: 5, max: 200 })
    .map((pips): ForexLevel => ({ kind: "pips", pips: decimalString(String(pips)) })),
  fc
    .record({ length: fc.integer({ min: 1, max: 2 }), multiple: fc.integer({ min: 1, max: 3 }) })
    .map(({ length, multiple }): ForexLevel => ({
      kind: "atr",
      length,
      multiple: decimalString(String(multiple)),
    })),
  fc
    .integer({ min: 2, max: 3 })
    .map((length): ForexLevel => ({ kind: "indicator", indicator: { kind: "sma", length } })),
);

type MarketExitKind = "opposite_signal" | "time" | "condition";

function sideRulesArbitrary(
  entryComparator: ">" | "<",
  exitComparator: ">" | "<",
  bothSides: boolean,
): fc.Arbitrary<ForexSideRules> {
  const marketKinds: MarketExitKind[] = bothSides
    ? ["opposite_signal", "time", "condition"]
    : ["time", "condition"];
  return fc
    .record({
      entryLength: fc.integer({ min: 2, max: 4 }),
      exitLength: fc.integer({ min: 2, max: 4 }),
      stop: levelArbitrary,
      target: fc.option(levelArbitrary, { nil: null }),
      timeBars: fc.integer({ min: 1, max: 4 }),
      marketExits: fc.shuffledSubarray(marketKinds),
    })
    .map(({ entryLength, exitLength, stop, target, timeBars, marketExits }) => {
      const market = marketExits.map((kind): ForexExitRule => {
        switch (kind) {
          case "opposite_signal":
            return { kind: "opposite_signal" };
          case "time":
            return { kind: "time", bars: timeBars };
          case "condition":
            return { kind: "condition", condition: closeVersusSma(exitComparator, exitLength) };
        }
      });
      const resting: ForexExitRule[] = [
        { kind: "stop", level: stop },
        ...(target ? [{ kind: "target", level: target } as const] : []),
      ];
      return { entry: closeVersusSma(entryComparator, entryLength), exit: [...market, ...resting] };
    });
}

// The short's entry comparator is drawn too, so both entries can be true on one bar and a run
// meets conflicting_sides as well as reversals. A fraction of 1 sizes up to the margin bound, so
// with a stop-out level of 1 a bar's extreme often stops the account out.
const definitionArbitrary = (timeframe: Timeframe): fc.Arbitrary<ForexStrategyDefinition> =>
  fc
    .record({
      sides: fc.constantFrom("both", "long", "short"),
      shortEntry: fc.constantFrom(">" as const, "<" as const),
      fraction: fc.constantFrom("0.02", "1"),
    })
    .chain(({ sides, shortEntry, fraction }) =>
      fc
        .record({
          long: sideRulesArbitrary(">", "<", sides === "both"),
          short: sideRulesArbitrary(shortEntry, ">", sides === "both"),
        })
        .map(({ long, short }): ForexStrategyDefinition => ({
          instrument: "fx_pair",
          name: "no look-ahead",
          timeframe,
          ...(sides === "short" ? {} : { long }),
          ...(sides === "long" ? {} : { short }),
          sizing: { kind: "fixed_risk", fraction: decimalString(fraction) },
        })),
    );

type Costs = { spreadPips: string; slippagePips: string; stopOutLevel: string | null };

type Scenario = {
  timeframe: Timeframe;
  pair: Pair;
  definition: ForexStrategyDefinition;
  costs: Costs;
  slots: ForexCandleSlot[];
  steps: Step[];
  replacementSteps: Step[];
  replacementPresent: boolean[];
  conversionSteps: Step[];
  replacementConversionSteps: Step[];
  cut: number;
};

const stepsArbitrary = (count: number) =>
  fc.array(stepArbitrary, { minLength: count, maxLength: count });

const scenarioArbitrary: fc.Arbitrary<Scenario> = fc
  .record({
    count: fc.integer({ min: 8, max: MAX_BARS }),
    timeframe: fc.constantFrom<Timeframe>("D1", "240m"),
    pair: fc.constantFrom<Pair>("EURUSD", "EURGBP"),
  })
  .chain(({ count, timeframe, pair }) =>
    fc.record({
      timeframe: fc.constant(timeframe),
      pair: fc.constant(pair),
      definition: definitionArbitrary(timeframe),
      costs: fc.record({
        spreadPips: fc.constantFrom("0", "1", "2.5"),
        slippagePips: fc.constantFrom("0", "0.5"),
        stopOutLevel: fc.constantFrom(null, "1"),
      }),
      slots: fc
        .array(fc.boolean(), { minLength: count, maxLength: count })
        .map((present) =>
          SLOTS[timeframe]
            .slice(0, count)
            .filter((_, index) => index < 2 || index === count - 1 || present[index] !== false),
        ),
      steps: stepsArbitrary(count),
      replacementSteps: stepsArbitrary(count),
      replacementPresent: fc.array(fc.boolean(), { minLength: count, maxLength: count }),
      conversionSteps: stepsArbitrary(count),
      replacementConversionSteps: stepsArbitrary(count),
      cut: fc.nat(),
    }),
  );

// The pair's bars, and the conversion pair's on the same slots when the account needs one.
type Series = { candles: Candle[]; conversion: Candle[] };

const ticksOf = (candle: Candle): number =>
  Math.round(new Decimal(candle.close).times(10_000).toNumber());

function seriesOf(scenario: Scenario): Series {
  const { timeframe, slots } = scenario;
  return {
    candles: candlesOf(scenario.pair, timeframe, slots, scenario.steps, START_TICKS[scenario.pair]),
    conversion:
      scenario.pair === "EURUSD"
        ? []
        : candlesOf(
            CONVERSION_PAIR,
            timeframe,
            slots,
            scenario.conversionSteps,
            START_TICKS[CONVERSION_PAIR],
          ),
  };
}

// Bar `k` is a bar both series share; every bar after it is replaced, the conversion pair's too.
// The next bar present keeps its slot (the order queued at `c_k` fills there in both runs) with
// new prices; later slots get new prices and may lose their bar.
function replacedAfter(scenario: Scenario, original: Series, k: number): Series {
  const later = scenario.slots.slice(k + 1);
  const kept = original.candles.slice(0, k + 1);
  const lastKept = assertDefined(kept.at(-1), "forex no-look-ahead: bar k");
  const replaced = candlesOf(
    scenario.pair,
    scenario.timeframe,
    later,
    scenario.replacementSteps,
    ticksOf(lastKept),
  ).filter((_, index) => index === 0 || scenario.replacementPresent[index] !== false);
  const keptConversion = original.conversion.slice(0, k + 1);
  const lastConversion = keptConversion.at(-1);
  return {
    candles: [...kept, ...replaced],
    conversion: lastConversion
      ? [
          ...keptConversion,
          ...candlesOf(
            CONVERSION_PAIR,
            scenario.timeframe,
            later,
            scenario.replacementConversionSteps,
            ticksOf(lastConversion),
          ),
        ]
      : [],
  };
}

const viewOf = (series: Series) =>
  forexView({ candles: [...series.candles, ...series.conversion] });

function config(scenario: Scenario, candles: readonly Candle[]): ForexBacktestConfig {
  const first = assertDefined(candles[0], "forex no-look-ahead: a first bar");
  const { costs } = scenario;
  return {
    strategy: { id: "no-look-ahead", definition: scenario.definition },
    instrument: { pair: scenario.pair, spreadPips: decimalString(costs.spreadPips) },
    account: {
      currency: "USD",
      ...(costs.stopOutLevel ? { stopOutLevel: decimalString(costs.stopOutLevel) } : {}),
    },
    period: { from: first.session, to: LAST_SESSION },
    initialCapital: minorUnits(1_000_000),
    slippagePips: decimalString(costs.slippagePips),
    walkForward: null,
  };
}

function runOver(scenario: Scenario, series: Series): ForexBarLoop {
  const result = walkForexBars({
    view: viewOf(series),
    config: config(scenario, series.candles),
  });
  if (!result.ok) throw new Error(`forex no-look-ahead: ${JSON.stringify(result.error)}`);
  return result.value;
}

const marketReasons = new Set<ForexCloseReason>(["condition", "opposite_signal", "time"]);

const slotOpens = new Map(
  Object.entries(SLOTS).flatMap(([timeframe, slots]) =>
    slots.map((slot) => [`${timeframe}|${slot.close}`, slot.open] as const),
  ),
);

const slotOpenOf = (candle: Candle): Instant =>
  assertDefined(
    slotOpens.get(`${candle.timeframe}|${candle.asOf}`),
    "forex no-look-ahead: the bar's slot",
  );

// A market exit fills at a bar's open; every other close happens at a bar's close (step 2's
// intrabar exits, step 6's period_end). So an operation is settled by `c_k` when its market exit
// filled at or before `o_k`, or its other close at or before `c_k`.
function closedBy(op: ForexSimulatedOperation, ok: Instant, ck: Instant): boolean {
  return marketReasons.has(op.closeReason)
    ? instantMs(op.closedAt) <= instantMs(ok)
    : instantMs(op.closedAt) <= instantMs(ck);
}

const intrabarReasons = new Set<ForexCloseReason>(["stop", "target", "stop_out"]);

// The bars at whose close the whole run decided something: an entry, a missed entry, a market
// exit, or an exit inside the bar itself. Cutting at one of them makes the property often check an order in flight and an intrabar exit read from its own bar alone.
function decisionBars(run: ForexBarLoop, candles: readonly Candle[]): number[] {
  const signals = new Set([
    ...run.operations.map((op) => op.signalAt),
    ...run.missedEntries.map((missed) => missed.signalAt),
  ]);
  const exits = new Set(
    run.operations.filter((op) => marketReasons.has(op.closeReason)).map((op) => op.closedAt),
  );
  const intrabarExits = new Set(
    run.operations.filter((op) => intrabarReasons.has(op.closeReason)).map((op) => op.closedAt),
  );
  return candles.flatMap((candle, index) => {
    const next = candles[index + 1];
    const decided =
      signals.has(candle.asOf) ||
      intrabarExits.has(candle.asOf) ||
      (next !== undefined && exits.has(slotOpenOf(next)));
    return next && decided ? [index] : [];
  });
}

// The bars an operation of the whole run was signalled at, whose levels and units the property
// compares across the two runs.
function signalBars(run: ForexBarLoop, candles: readonly Candle[]): number[] {
  const signals = new Set(run.operations.map((op) => op.signalAt));
  return candles.flatMap((candle, index) => (signals.has(candle.asOf) ? [index] : []));
}

// A third of the scenarios cut at a bar an operation was signalled at, a third at any decision
// bar, a third anywhere.
function cutAt(scenario: Scenario, run: ForexBarLoop, original: readonly Candle[]): number {
  const pick = (bars: number[]) => bars[Math.floor(scenario.cut / 3) % Math.max(bars.length, 1)];
  const preferred = [signalBars(run, original), decisionBars(run, original)][scenario.cut % 3];
  const index = preferred ? pick(preferred) : undefined;
  return index ?? scenario.cut % (original.length - 1);
}

// An operation as it stood at `c_k`: settled ones whole; held ones by what was known at their
// fill, plus the market exit queued at `c_k` (it fills at `o_(k+1)`), whose fill price is bar
// `k + 1`'s and so is left out.
function stateAtCk(run: ForexBarLoop, ok: Instant, ck: Instant, nextOpen: Instant) {
  return run.operations
    .filter((op) => instantMs(op.openedAt) <= instantMs(ok))
    .map((op) => {
      if (closedBy(op, ok, ck)) return op;
      const queuedExit =
        marketReasons.has(op.closeReason) && op.closedAt === nextOpen ? op.closeReason : null;
      return {
        id: op.id,
        side: op.side,
        units: op.units,
        signalAt: op.signalAt,
        openedAt: op.openedAt,
        entryReference: op.entryReference,
        entry: op.entry,
        stop: op.stop,
        target: op.target,
        risk: op.risk,
        queuedExit,
      };
    });
}

// The entry queued at `c_k`: an operation signalled there, or one a later slice misses at its
// fill (a crossed level, no size), which is still an order queued at `c_k`.
function entryQueuedAt(run: ForexBarLoop, ck: Instant) {
  return [
    ...run.operations.filter((op) => op.signalAt === ck).map((op) => op.side),
    ...run.missedEntries
      .filter((missed) => missed.signalAt === ck && missed.reason !== "conflicting_sides")
      .map((missed) => missed.side),
  ];
}

function decidedMissedEntries(run: ForexBarLoop, ck: Instant) {
  return run.missedEntries.filter(
    (missed) =>
      instantMs(missed.signalAt) < instantMs(ck) ||
      (missed.signalAt === ck && missed.reason === "conflicting_sides"),
  );
}

// ADR-0089 section 6: an operation is sized by `priceForexOperation`'s own rule on the equity
// marked at its signal bar's close, never on a later equity, with the round trip s + 2g in the
// place of the spread.
function sizedAsPriced(
  scenario: Scenario,
  series: Series,
  run: ForexBarLoop,
  op: ForexSimulatedOperation,
) {
  const signalMark = assertDefined(
    run.marks.find((mark) => mark.at === op.signalAt),
    "forex no-look-ahead: the signal bar's mark",
  );
  const roundTrip = new Decimal(scenario.costs.spreadPips).add(
    new Decimal(scenario.costs.slippagePips).times(2),
  );
  const pricing = priceForexOperation(
    {
      view: viewOf(series),
      at: op.openedAt,
      account: { currency: "USD" },
      instrument: { pair: scenario.pair, spreadPips: decimalString(roundTrip.toString()) },
      side: op.side,
      size: {
        kind: "fixed_risk",
        fraction: scenario.definition.sizing.fraction,
        capital: signalMark.equity.minorUnits,
      },
      entry: op.entryReference,
      stop: op.stop,
    },
    FOREX_PROVENANCE_BASE,
  );
  if (!pricing.ok) throw new Error(`forex no-look-ahead: ${JSON.stringify(pricing.error)}`);
  return {
    units: pricing.value.units,
    risk: pricing.value.risk,
    limitedBy: pricing.value.sizing?.limitedBy,
  };
}

function levelOf(
  definition: ForexStrategyDefinition,
  side: Side,
  kind: "stop" | "target",
): ForexLevel | null {
  const rules = side === "buy" ? definition.long : definition.short;
  const rule = rules?.exit.find(
    (exit): exit is Extract<ForexExitRule, { kind: "stop" | "target" }> => exit.kind === kind,
  );
  return rule?.level ?? null;
}

// What step 5 resolves at `c_k` from readings at `k` alone: an `atr` or `pips` level as its
// distance from the fill's `entryReference`, an `indicator` level as its price.
function levelAsSignalled(
  op: ForexSimulatedOperation,
  level: ForexLevel | null,
  price: DecimalString | null,
): string | null {
  if (level === null || price === null) return price;
  return level.kind === "indicator"
    ? new Decimal(price).toString()
    : new Decimal(price).sub(op.entryReference).abs().toString();
}

// The operation signalled at `c_k` in both runs keeps its levels as signalled. Its units are
// known at `c_k` too when the stop is a distance and the risk, not the margin, bounds them: the
// margin bound and an `indicator` stop's distance read the fill bar's open (ADR-0089 section 6),
// which the cut run replaces.
function expectSameSignalledOperation(
  definition: ForexStrategyDefinition,
  whole: ForexBarLoop,
  cut: ForexBarLoop,
  ck: Instant,
) {
  for (const op of whole.operations.filter((candidate) => candidate.signalAt === ck)) {
    const twin = cut.operations.find(
      (candidate) => candidate.signalAt === ck && candidate.side === op.side,
    );
    if (!twin) continue;
    const stop = levelOf(definition, op.side, "stop");
    const target = levelOf(definition, op.side, "target");
    const levels = (operation: ForexSimulatedOperation) => ({
      stop: levelAsSignalled(operation, stop, operation.stop),
      target: levelAsSignalled(operation, target, operation.target),
    });
    expect(levels(twin)).toEqual(levels(op));
    if (stop?.kind !== "indicator" && op.limitedBy === "risk" && twin.limitedBy === "risk") {
      expect(twin.units).toBe(op.units);
    }
  }
}

describe("forex no look-ahead (ADR-0089 section 5)", () => {
  it("leaves the run's state at c_k unchanged when every bar after k is replaced, fills the order queued at c_k at the next bar's open, and never opens before the signal", () => {
    fc.assert(
      fc.property(scenarioArbitrary, (scenario) => {
        const original = seriesOf(scenario);
        const wholeRun = runOver(scenario, original);
        const k = cutAt(scenario, wholeRun, original.candles);
        const replaced = replacedAfter(scenario, original, k);
        const barK = assertDefined(original.candles[k], "forex no-look-ahead: bar k");
        const ck = barK.asOf;
        const ok = slotOpenOf(barK);
        const cutRun = runOver(scenario, replaced);
        const runs = [
          { run: wholeRun, next: assertDefined(original.candles[k + 1], "k + 1") },
          { run: cutRun, next: assertDefined(replaced.candles[k + 1], "k + 1") },
        ];
        const [whole, cut] = runs.map(({ run, next }) => {
          const nextOpen = slotOpenOf(next);
          return {
            marks: run.marks.filter((mark) => instantMs(mark.at) <= instantMs(ck)),
            operations: stateAtCk(run, ok, ck, nextOpen),
            missedEntries: decidedMissedEntries(run, ck),
            queuedEntry: entryQueuedAt(run, ck),
          };
        });
        expect(cut).toEqual(whole);
        expectSameSignalledOperation(scenario.definition, wholeRun, cutRun, ck);

        for (const { run, next } of runs) {
          for (const op of run.operations.filter((candidate) => candidate.signalAt === ck)) {
            expect(op.openedAt).toBe(slotOpenOf(next));
            expect(new Decimal(op.entryReference).eq(next.open)).toBe(true);
          }
          for (const op of run.operations) {
            expect(instantMs(op.openedAt)).toBeGreaterThanOrEqual(instantMs(op.signalAt));
          }
        }

        for (const op of wholeRun.operations) {
          expect(sizedAsPriced(scenario, original, wholeRun, op)).toEqual({
            units: op.units,
            risk: op.risk,
            limitedBy: op.limitedBy,
          });
        }
      }),
      { numRuns: 150 },
    );
  });
});
