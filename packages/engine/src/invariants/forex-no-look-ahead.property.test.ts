import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  Condition,
  ForexExitRule,
  ForexLevel,
  ForexSideRules,
  ForexStrategyDefinition,
  Instant,
} from "@fetha/contracts";
import type { Candle, TradingSession } from "../api";
import { forexSessionsInRange } from "../internal/forex/calendar";
import type {
  ForexBacktestConfig,
  ForexCloseReason,
  ForexSimulatedOperation,
} from "../internal/forex/forex-backtest-types";
import { priceForexOperation } from "../internal/forex/price-forex-operation";
import { runForexBacktest, type ForexBarLoop } from "../internal/forex/run-forex-backtest";
import { instantMs } from "../internal/instant";
import { assertDefined } from "../internal/invariant";
import { FOREX_PROVENANCE_BASE, forexView, minorUnits } from "../test/forex-support";
import { decimalString } from "../test/support";

const PAIR = "EURUSD";
const SESSIONS: readonly TradingSession[] = forexSessionsInRange("2024-07-01", "2024-09-30");
const MAX_BARS = 45;

type Step = { gap: number; move: number; up: number; down: number };

const stepArbitrary: fc.Arbitrary<Step> = fc.record({
  gap: fc.integer({ min: -10, max: 10 }),
  move: fc.integer({ min: -40, max: 40 }),
  up: fc.integer({ min: 0, max: 20 }),
  down: fc.integer({ min: 0, max: 20 }),
});

const ticks = (value: number): string => (value / 10_000).toFixed(4);

// D1 bars in price ticks of 0.0001 from 1.1000: each opens a small gap from the previous close.
function candlesOf(sessions: readonly TradingSession[], steps: readonly Step[], from = 11_000) {
  let previousClose = from;
  return sessions.map((session, index): Candle => {
    const step = assertDefined(steps[index], "forex no-look-ahead: a step per session");
    const open = previousClose + step.gap;
    const close = open + step.move;
    previousClose = close;
    return {
      ticker: PAIR,
      timeframe: "D1",
      session: session.date,
      asOf: session.close,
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
const definitionArbitrary: fc.Arbitrary<ForexStrategyDefinition> = fc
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
        timeframe: "D1",
        ...(sides === "short" ? {} : { long }),
        ...(sides === "long" ? {} : { short }),
        sizing: { kind: "fixed_risk", fraction: decimalString(fraction) },
      })),
  );

type Costs = { spreadPips: string; slippagePips: string; stopOutLevel: string | null };

type Scenario = {
  definition: ForexStrategyDefinition;
  costs: Costs;
  sessions: TradingSession[];
  steps: Step[];
  replacementSteps: Step[];
  replacementPresent: boolean[];
  cut: number;
};

const scenarioArbitrary: fc.Arbitrary<Scenario> = fc
  .integer({ min: 8, max: MAX_BARS })
  .chain((count) =>
    fc.record({
      definition: definitionArbitrary,
      costs: fc.record({
        spreadPips: fc.constantFrom("0", "1", "2.5"),
        slippagePips: fc.constantFrom("0", "0.5"),
        stopOutLevel: fc.constantFrom(null, "1"),
      }),
      sessions: fc
        .array(fc.boolean(), { minLength: count, maxLength: count })
        .map((present) =>
          SESSIONS.slice(0, count).filter(
            (_, index) => index < 2 || index === count - 1 || present[index] !== false,
          ),
        ),
      steps: fc.array(stepArbitrary, { minLength: count, maxLength: count }),
      replacementSteps: fc.array(stepArbitrary, { minLength: count, maxLength: count }),
      replacementPresent: fc.array(fc.boolean(), { minLength: count, maxLength: count }),
      cut: fc.nat(),
    }),
  );

// Bar `k` is a bar both series share; every bar after it is replaced. The next bar present keeps
// its slot (the order queued at `c_k` fills there in both runs) with new prices; later slots get
// new prices and may lose their bar.
function replacedAfter(scenario: Scenario, original: readonly Candle[], k: number): Candle[] {
  const kept = original.slice(0, k + 1);
  const lastKept = assertDefined(kept.at(-1), "forex no-look-ahead: bar k");
  const replaced = candlesOf(
    scenario.sessions.slice(k + 1),
    scenario.replacementSteps,
    Math.round(new Decimal(lastKept.close).times(10_000).toNumber()),
  ).filter((_, index) => index === 0 || scenario.replacementPresent[index] !== false);
  return [...kept, ...replaced];
}

function config(
  definition: ForexStrategyDefinition,
  costs: Costs,
  candles: readonly Candle[],
): ForexBacktestConfig {
  const first = assertDefined(candles[0], "forex no-look-ahead: a first bar");
  return {
    strategy: { id: "no-look-ahead", definition },
    instrument: { pair: PAIR, spreadPips: decimalString(costs.spreadPips) },
    account: {
      currency: "USD",
      ...(costs.stopOutLevel ? { stopOutLevel: decimalString(costs.stopOutLevel) } : {}),
    },
    period: { from: first.session, to: assertDefined(SESSIONS.at(-1), "a last session").date },
    initialCapital: minorUnits(1_000_000),
    slippagePips: decimalString(costs.slippagePips),
    walkForward: null,
  };
}

function runOver(scenario: Scenario, candles: Candle[]): ForexBarLoop {
  const result = runForexBacktest({
    view: forexView({ candles }),
    config: config(scenario.definition, scenario.costs, candles),
  });
  if (!result.ok) throw new Error(`forex no-look-ahead: ${JSON.stringify(result.error)}`);
  return result.value;
}

const marketReasons = new Set<ForexCloseReason>(["condition", "opposite_signal", "time"]);

const sessionOpenOf = (candle: Candle): Instant =>
  assertDefined(
    SESSIONS.find((session) => session.date === candle.session),
    "forex no-look-ahead: the bar's session",
  ).open;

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
// exit, or an exit inside the bar itself. Half the scenarios cut at one of them, so the property
// often checks an order in flight and an intrabar exit read from its own bar alone.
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
      (next !== undefined && exits.has(sessionOpenOf(next)));
    return next && decided ? [index] : [];
  });
}

function cutAt(scenario: Scenario, run: ForexBarLoop, original: readonly Candle[]): number {
  const decided = decisionBars(run, original);
  const preferred = decided[Math.floor(scenario.cut / 2) % Math.max(decided.length, 1)];
  return scenario.cut % 2 === 0 && preferred !== undefined
    ? preferred
    : scenario.cut % (original.length - 1);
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
  candles: Candle[],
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
      view: forexView({ candles }),
      at: op.openedAt,
      account: { currency: "USD" },
      instrument: { pair: PAIR, spreadPips: decimalString(roundTrip.toString()) },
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

describe("forex no look-ahead (ADR-0089 section 5)", () => {
  it("leaves the run's state at c_k unchanged when every bar after k is replaced, fills the order queued at c_k at the next bar's open, and never opens before the signal", () => {
    fc.assert(
      fc.property(scenarioArbitrary, (scenario) => {
        const original = candlesOf(scenario.sessions, scenario.steps);
        const wholeRun = runOver(scenario, original);
        const k = cutAt(scenario, wholeRun, original);
        const replaced = replacedAfter(scenario, original, k);
        const barK = assertDefined(original[k], "forex no-look-ahead: bar k");
        const ck = barK.asOf;
        const ok = sessionOpenOf(barK);
        const runs = [
          { run: wholeRun, next: assertDefined(original[k + 1], "k + 1") },
          { run: runOver(scenario, replaced), next: assertDefined(replaced[k + 1], "k + 1") },
        ];
        const [whole, cut] = runs.map(({ run, next }) => {
          const nextOpen = sessionOpenOf(next);
          return {
            marks: run.marks.filter((mark) => instantMs(mark.at) <= instantMs(ck)),
            operations: stateAtCk(run, ok, ck, nextOpen),
            missedEntries: decidedMissedEntries(run, ck),
            queuedEntry: entryQueuedAt(run, ck),
          };
        });
        expect(cut).toEqual(whole);

        for (const { run, next } of runs) {
          for (const op of run.operations.filter((candidate) => candidate.signalAt === ck)) {
            expect(op.openedAt).toBe(sessionOpenOf(next));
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
