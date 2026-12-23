import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Candle, CorporateActionFactor, MarketView, RelativeStrength } from "../api";
import { computeRelativeStrength } from "../internal/relative-strength/relative-strength";
import { candle, chartView, sessionAt, weekdayCalendar } from "../test/chart-fixture";

const provenanceBase = {
  engineVersion: "test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};
const calendar = weekdayCalendar(280);
const s = 262;

// One price for each stretch of 20 sessions, some stretches without a candle.
const stretches = fc.array(
  fc.option(fc.integer({ min: 800, max: 1_300 }), { nil: null, freq: 12 }),
  { minLength: 14, maxLength: 14 },
);
const market = fc.array(stretches, { minLength: 1, maxLength: 5 });
const tickerAt = (i: number): string => `TST${String(i)}3`;

// Announced only after the reading, though its ex-date may fall inside the window.
const laterFactor = fc.record({
  exDate: fc.integer({ min: 1, max: calendar.length - 1 }),
  announced: fc.integer({ min: s + 1, max: calendar.length - 1 }),
  factor: fc.constantFrom("0.1", "0.5", "2", "10"),
});

const factorOf = (
  ticker: string,
  later: { exDate: number; announced: number; factor: string },
): CorporateActionFactor => ({
  ticker,
  exDate: sessionAt(calendar, later.exDate).date,
  asOf: sessionAt(calendar, later.announced).open,
  factor: later.factor as CorporateActionFactor["factor"],
});

const candlesOf = (ticker: string, prices: readonly (number | null)[], scale = 1): Candle[] =>
  calendar.flatMap((session, i) => {
    const cents = prices[Math.floor(i / 20)];
    if (cents === null || cents === undefined) return [];
    const price = (scale * cents) / 100;
    return [candle(ticker, session, { open: price, high: price, low: price, close: price })];
  });

const viewOf = (prices: readonly (readonly (number | null)[])[]): MarketView =>
  chartView(
    calendar,
    prices.flatMap((own, i) => candlesOf(tickerAt(i), own)),
  );

function read(view: MarketView, tickers: string[]): RelativeStrength {
  const at = sessionAt(calendar, s).close;
  const result = computeRelativeStrength({ view, tickers, at }, provenanceBase);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

const ignoringDrops = (reading: RelativeStrength) => ({ ...reading, provenance: null });
const momentums = (reading: RelativeStrength) =>
  new Map(reading.ranked.map((r) => [r.ticker, r.momentum]));

describe("relativeStrength invariants", () => {
  it("never looks ahead", () => {
    fc.assert(
      fc.property(market, laterFactor, (prices, later) => {
        const tickers = prices.map((_, i) => tickerAt(i));
        const view = viewOf(prices);
        const past = {
          ...view,
          candles: view.candles.filter((c) => c.asOf <= sessionAt(calendar, s).close),
        };
        const future = { ...view, corporateActions: [factorOf(tickerAt(0), later)] };
        expect(ignoringDrops(read(future, tickers))).toEqual(ignoringDrops(read(past, tickers)));
      }),
      { numRuns: 30 },
    );
  });

  it("does not depend on the order of its inputs", () => {
    fc.assert(
      fc.property(market, (prices) => {
        const tickers = prices.map((_, i) => tickerAt(i));
        const view = viewOf(prices);
        const reversed = {
          ...view,
          candles: [...view.candles].reverse(),
          calendar: [...view.calendar].reverse(),
        };
        expect(read(reversed, [...tickers].reverse())).toEqual(read(view, tickers));
      }),
      { numRuns: 30 },
    );
  });

  it("is unchanged by the unit one ticker is priced in", () => {
    fc.assert(
      fc.property(market, fc.integer({ min: 2, max: 50 }), (prices, k) => {
        const tickers = prices.map((_, i) => tickerAt(i));
        const [first = [], ...rest] = prices;
        const view = viewOf(prices);
        const scaled = {
          ...view,
          candles: [
            ...candlesOf(tickerAt(0), first, k),
            ...rest.flatMap((own, i) => candlesOf(tickerAt(i + 1), own)),
          ],
        };
        expect(read(scaled, tickers)).toEqual(read(view, tickers));
      }),
      { numRuns: 30 },
    );
  });

  it("never changes a ticker's momentum when another is added", () => {
    fc.assert(
      fc.property(market, stretches, (prices, added) => {
        const tickers = prices.map((_, i) => tickerAt(i));
        const extra = tickerAt(prices.length);
        const view = viewOf([...prices, added]);
        const before = momentums(read(view, tickers));
        const after = momentums(read(view, [...tickers, extra]));
        after.delete(extra);
        expect(after).toEqual(before);
      }),
      { numRuns: 30 },
    );
  });
});
