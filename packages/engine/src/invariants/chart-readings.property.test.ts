import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  chartReadingThresholds,
  type ChartReadingOutcomes,
  type ChartReadings,
  type MarketView,
} from "../api";
import { computeChartReadingOutcomes } from "../internal/chart/chart-reading-outcomes";
import { computeChartReadings } from "../internal/chart/chart-readings";
import { scanChart, type ChartScan } from "../internal/chart/chart-scan";
import type { ChartBar } from "../internal/chart/chart-series";
import { randomWalkMarket, sessionAt } from "../test/chart-fixture";
import { decimalString } from "../test/support";

const provenanceBase = {
  engineVersion: "0.0.0-test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [] as string[],
};
const TICKER = "TSTAA3";
const SESSIONS = 260;
const { requiredSessions } = chartReadingThresholds;

const seedArbitrary = fc.integer({ min: 1, max: 1_000_000 });
const indexArbitrary = fc.integer({ min: requiredSessions - 1, max: SESSIONS - 1 });
const market = (seed: number): MarketView =>
  randomWalkMarket({ seed, tickers: 1, sessions: SESSIONS, dailyVolatility: 0.025 }).view;

function readingAt(view: MarketView, index: number): ChartReadings {
  const at = sessionAt(view.calendar, index).close;
  const result = computeChartReadings({ view, ticker: TICKER, at }, provenanceBase);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function outcomesAt(view: MarketView, tickers: string[], index = -1): ChartReadingOutcomes {
  const at = sessionAt(view.calendar, index).close;
  const result = computeChartReadingOutcomes({ view, tickers, at }, provenanceBase);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const withoutProvenance = <T extends { provenance: unknown }>(artifact: T) => ({
  ...artifact,
  provenance: null,
});

function withSplit(view: MarketView, index: number): MarketView {
  const ex = sessionAt(view.calendar, index);
  return {
    ...view,
    candles: view.candles.map((c) =>
      c.session < ex.date
        ? c
        : {
            ...c,
            ...Object.fromEntries(
              (["open", "high", "low", "close"] as const).map((field) => [
                field,
                decimalString(new Decimal(c[field]).div(2).toString()),
              ]),
            ),
            tradedQuantity: c.tradedQuantity * 2,
          },
    ),
    corporateActions: [
      { ticker: TICKER, exDate: ex.date, asOf: ex.open, factor: decimalString("0.5") },
    ],
  };
}

function barsOf(view: MarketView): ChartBar[] {
  return view.candles.map((c) => ({
    open: new Decimal(c.open),
    high: new Decimal(c.high),
    low: new Decimal(c.low),
    close: new Decimal(c.close),
    quantity: new Decimal(c.tradedQuantity),
  }));
}

function halved(bar: ChartBar): ChartBar {
  return {
    ...bar,
    open: bar.open.div(2),
    high: bar.high.div(2),
    low: bar.low.div(2),
    close: bar.close.div(2),
  };
}

// A scan's state but for the two fields that hold the future on purpose: when a swing is exceeded
// and when a figure stops holding. Both are only compared with the session being read.
function knownOf(scan: ChartScan, index: number): string {
  const holdsTheFuture = (key: string): boolean => key === "exceededAt" || key === "until";
  return JSON.stringify(
    { ...scan.stateAt(index), started: scan.startedAt(index) },
    (key, value: unknown) => (holdsTheFuture(key) ? undefined : value),
  );
}

describe("chart readings: invariants", { timeout: 30_000 }, () => {
  it("adding later candles never changes a reading at an earlier instant", () => {
    fc.assert(
      fc.property(seedArbitrary, seedArbitrary, indexArbitrary, (seed, other, index) => {
        const view = market(seed);
        const cut = sessionAt(view.calendar, index).date;
        const earlier = view.candles.filter((c) => c.session <= cut);
        const later = market(other).candles.filter((c) => c.session > cut);
        const reading = withoutProvenance(readingAt({ ...view, candles: earlier }, index));
        expect(
          withoutProvenance(readingAt({ ...view, candles: [...earlier, ...later] }, index)),
        ).toEqual(reading);
      }),
      { numRuns: 40 },
    );
  });

  it("the state at a session is the same whether or not the scan holds later bars", () => {
    fc.assert(
      fc.property(
        seedArbitrary,
        fc.integer({ min: 20, max: SESSIONS - 1 }),
        fc.uniqueArray(fc.integer({ min: 0, max: SESSIONS - 1 }), { maxLength: 6 }),
        (seed, jump, missing) => {
          const bars = barsOf(market(seed)).map((bar, i) => {
            if (missing.includes(i)) return undefined;
            return i < jump ? bar : halved(bar);
          });
          const whole = scanChart(bars);
          for (let index = 0; index < SESSIONS; index += 7) {
            const upToHere = scanChart(bars.slice(0, index + 1));
            expect(knownOf(whole, index)).toEqual(knownOf(upToHere, index));
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it("every occurrence in the history is the reading given at that session, and none is missing", () => {
    fc.assert(
      fc.property(
        seedArbitrary,
        fc.integer({ min: 20, max: SESSIONS - 1 }),
        fc.array(indexArbitrary, { minLength: 8, maxLength: 8 }),
        (seed, splitIndex, indexes) => {
          const view = withSplit(market(seed), splitIndex);
          const { occurrences } = outcomesAt(view, [TICKER]);
          for (const index of indexes) {
            const { date } = sessionAt(view.calendar, index);
            const started = occurrences.filter((o) => o.session === date).map((o) => o.kind);
            expect(readingAt(view, index).started).toEqual(started);
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it("a longer history only adds occurrences, and only fills returns that were not known", () => {
    fc.assert(
      fc.property(seedArbitrary, indexArbitrary, (seed, index) => {
        const view = market(seed);
        const until = sessionAt(view.calendar, index).date;
        const short = outcomesAt(view, [TICKER], index).occurrences;
        const long = outcomesAt(view, [TICKER]).occurrences.filter((o) => o.session <= until);
        expect(long).toHaveLength(short.length);
        for (const [i, occurrence] of short.entries()) {
          expect(long[i]).toMatchObject({ kind: occurrence.kind, session: occurrence.session });
          for (const [h, known] of occurrence.returns.entries()) {
            if (known.value !== null) expect(long[i]?.returns[h]).toEqual(known);
          }
        }
      }),
      { numRuns: 25 },
    );
  });

  it("a view of exactly requiredSessions reads the same as one that starts earlier", () => {
    fc.assert(
      fc.property(seedArbitrary, indexArbitrary, (seed, index) => {
        const view = market(seed);
        const from = sessionAt(view.calendar, index - requiredSessions + 1).date;
        const cut = {
          ...view,
          calendar: view.calendar.filter((s) => s.date >= from),
          candles: view.candles.filter((c) => c.session >= from),
        };
        expect(withoutProvenance(readingAt(cut, requiredSessions - 1))).toEqual(
          withoutProvenance(readingAt(view, index)),
        );
      }),
      { numRuns: 60 },
    );
  });

  it("multiplying every price by a constant changes no detection", () => {
    fc.assert(
      fc.property(
        seedArbitrary,
        indexArbitrary,
        fc.constantFrom("0.1", "3", "7.31", "1000"),
        (seed, index, factor) => {
          const view = market(seed);
          const scaled = {
            ...view,
            candles: view.candles.map((c) => ({
              ...c,
              ...Object.fromEntries(
                (["open", "high", "low", "close"] as const).map((field) => [
                  field,
                  decimalString(new Decimal(c[field]).mul(factor).toString()),
                ]),
              ),
            })),
          };
          expect(shapeOf(readingAt(scaled, index))).toEqual(shapeOf(readingAt(view, index)));
        },
      ),
      { numRuns: 60 },
    );
  });

  it("does not depend on the order rows come in", () => {
    fc.assert(
      fc.property(seedArbitrary, fc.infiniteStream(fc.double({ noNaN: true })), (seed, keys) => {
        const { view, tickers } = randomWalkMarket({ seed, tickers: 2, sessions: 200 });
        const shuffled = <T>(rows: readonly T[]): T[] =>
          rows
            .map((row) => ({ row, key: keys.next().value as number }))
            .sort((a, b) => a.key - b.key)
            .map(({ row }) => row);
        const mixed = {
          ...view,
          calendar: shuffled(view.calendar),
          candles: shuffled(view.candles),
        };
        const at = sessionAt(view.calendar, -1).close;
        const read = (v: MarketView, order: string[]) => [
          computeChartReadings({ view: v, ticker: TICKER, at }, provenanceBase),
          computeChartReadingOutcomes({ view: v, tickers: order, at }, provenanceBase),
        ];
        expect(read(mixed, [...tickers].reverse())).toEqual(read(view, tickers));
      }),
      { numRuns: 15 },
    );
  });
});

// Everything a reading says but its prices.
function shapeOf(reading: ChartReadings): unknown {
  return {
    swings: reading.swings.map((s) => [s.kind, s.session]),
    levels: reading.levels.map((l) => [l.role, l.turns, l.firstTurn, l.lastTurn, l.test]),
    breakout: reading.breakout && [reading.breakout.direction, reading.breakout.volumeRatio],
    retracement: reading.retracement && [
      reading.retracement.direction,
      reading.retracement.start.session,
      reading.retracement.end.session,
      reading.retracement.retraced,
    ],
    figures: reading.figures.map((f) => [f.kind, f.confirmedAt, f.points.map((p) => p.session)]),
    holding: reading.holding,
    started: reading.started,
  };
}

// ADR-0094 records the calibration over 1,200 simulated markets; these seeds keep it from drifting.
describe("chart reading outcomes: against chance", { timeout: 30_000 }, () => {
  it.each([1, 2, 3])("finds no edge in random walks that move together (seed %i)", (seed) => {
    const { view, tickers } = randomWalkMarket({ seed, tickers: 12, sessions: 600, drift: 0.0003 });
    const { outcomes } = outcomesAt(view, tickers);
    const judged = outcomes.filter((o) => o.verdict !== "insufficient_sample");
    expect(judged.length).toBeGreaterThanOrEqual(15);
    expect(judged.filter((o) => o.verdict !== "no_difference")).toEqual([]);
  });

  it("finds the edge of a market whose breakouts do carry on", () => {
    const { view, tickers } = randomWalkMarket({
      seed: 4,
      tickers: 12,
      sessions: 600,
      followThrough: 0.01,
    });
    const { outcomes } = outcomesAt(view, tickers);
    const breakouts = outcomes.filter((o) => o.kind === "breakout_up" && o.horizon <= 10);
    expect(breakouts.map((o) => o.verdict)).toEqual([
      "better_than_ordinary",
      "better_than_ordinary",
    ]);
  });
});
