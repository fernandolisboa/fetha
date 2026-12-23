import { describe, expect, it } from "vitest";
import {
  expectedRangeThresholds,
  type Candle,
  type ExchangeRateObservation,
  type ExpectedRange,
  type ExpectedRangeInput,
  type MarketView,
} from "../../api";
import { candle, chartView, sessionAt, weekdayCalendar } from "../../test/chart-fixture";
import { decimalString } from "../../test/support";
import { computeExpectedRange } from "./expected-range";

const provenanceBase = {
  engineVersion: "test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};
const ticker = "PETR4";
const calendar = weekdayCalendar(320);
// Every return between these two prices has the same absolute size.
const step = Math.log(1.01);

const flat = (price: number, index: number): Candle =>
  candle(ticker, sessionAt(calendar, index), {
    open: price,
    high: price,
    low: price,
    close: price,
  });

const alternatingPrices = (count: number, scale = 1): number[] =>
  Array.from({ length: count }, (_, i) => scale * (i % 2 === 0 ? 100 : 101));

const viewOf = (prices: readonly (number | null)[], patch: Partial<MarketView> = {}) => ({
  ...chartView(
    calendar,
    prices.flatMap((price, i) => (price === null ? [] : [flat(price, i)])),
  ),
  ...patch,
});

function read(input: ExpectedRangeInput): ExpectedRange {
  const result = computeExpectedRange(input, provenanceBase);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function readAsset(view: MarketView, index = view.candles.length - 1): ExpectedRange {
  return read({ source: "asset", view, ticker, at: sessionAt(calendar, index).close });
}

function failure(input: ExpectedRangeInput) {
  const result = computeExpectedRange(input, provenanceBase);
  return result.ok ? null : result.error;
}

const annual = (daily: number): string => (daily * Math.sqrt(252)).toFixed(6);

describe("computeExpectedRange on an asset", () => {
  it("is an empty reading without candles", () => {
    const reading = read({
      source: "asset",
      view: viewOf([]),
      ticker,
      at: sessionAt(calendar, 0).close,
    });
    expect(reading).toMatchObject({
      session: null,
      price: null,
      volatility: null,
      horizons: [],
      implied: null,
      thresholds: expectedRangeThresholds,
      notes: [],
    });
  });

  it("reads the last close, the annualized volatility and two bands a horizon", () => {
    const reading = readAsset(viewOf(alternatingPrices(101)));
    expect(reading).toMatchObject({
      session: sessionAt(calendar, 100).date,
      price: "100.00",
      volatility: annual(step),
      implied: null,
    });
    expect(reading.horizons.map((h) => h.horizon)).toEqual([5, 10, 20]);
    for (const { horizon, bands } of reading.horizons) {
      expect(bands).toEqual(
        [1, 2].map((deviations) => ({
          deviations,
          low: (100 * Math.exp(-deviations * step * Math.sqrt(horizon))).toFixed(2),
          high: (100 * Math.exp(deviations * step * Math.sqrt(horizon))).toFixed(2),
        })),
      );
    }
  });

  it("has a close and no range with 79 returns, and a range with 80", () => {
    expect(readAsset(viewOf(alternatingPrices(80)))).toMatchObject({
      price: "101.00",
      volatility: null,
      horizons: [],
    });
    expect(readAsset(viewOf(alternatingPrices(81))).volatility).toBe(annual(step));
  });

  it("has no range when the price never moved", () => {
    expect(readAsset(viewOf(Array<number>(150).fill(10)))).toMatchObject({
      price: "10.00",
      volatility: null,
      horizons: [],
    });
  });

  it("has a record of 20 sessions from 10 separate windows on", () => {
    const recordAt20 = (count: number) =>
      readAsset(viewOf(alternatingPrices(count))).horizons.find((h) => h.horizon === 20)?.record;
    // Ranges from session 80 on: at 280 sessions the last one tested is 259, floor(199 / 20) = 9.
    expect(recordAt20(280)).toBeNull();
    expect(recordAt20(281)).toEqual({
      from: sessionAt(calendar, 80).date,
      to: sessionAt(calendar, 260).date,
      sessions: 181,
      windows: 10,
      inside: [
        { deviations: 1, rate: "1.0000" },
        { deviations: 2, rate: "1.0000" },
      ],
    });
  });

  it("counts no window across sessions without a candle", () => {
    const long = weekdayCalendar(382);
    const prices = alternatingPrices(101);
    const gapped = [...prices, ...Array<null>(180).fill(null), ...prices];
    const view = {
      ...chartView(
        long,
        gapped.flatMap((price, i) =>
          price === null
            ? []
            : [
                candle(ticker, sessionAt(long, i), {
                  open: price,
                  high: price,
                  low: price,
                  close: price,
                }),
              ],
        ),
      ),
    };
    const reading = read({ source: "asset", view, ticker, at: sessionAt(long, -1).close });
    expect(reading.horizons.find((h) => h.horizon === 20)?.record).toBeNull();
  });

  it("counts no window across a price jump that interrupts", () => {
    const prices = [...alternatingPrices(150), ...alternatingPrices(152, 0.5)];
    const reading = readAsset(viewOf(prices));
    expect(reading.volatility).not.toBeNull();
    expect(reading.horizons.find((h) => h.horizon === 20)?.record).toBeNull();
  });

  it("has no range when a rounded split factor is all that moved the price", () => {
    const split = 100;
    const view = viewOf(
      Array.from({ length: 150 }, (_, i) => (i < split ? 30 : 10)),
      {
        corporateActions: [
          {
            ticker,
            exDate: sessionAt(calendar, split).date,
            asOf: sessionAt(calendar, split).open,
            factor: decimalString("0.333333"),
          },
        ],
      },
    );
    expect(readAsset(view)).toMatchObject({ price: "10.00", volatility: null, horizons: [] });
  });

  it("has no range when the widest one does not show at the price's precision", () => {
    const view = viewOf(Array.from({ length: 150 }, (_, i) => (i < 50 ? 10 : 10.01)));
    expect(readAsset(view)).toMatchObject({ price: "10.01", volatility: null, horizons: [] });
  });

  it("reads nothing across a missing split, and the typed factor restores the range", () => {
    const split = 150;
    const prices = alternatingPrices(170).map((p, i) => (i >= split ? p / 2 : p));
    expect(readAsset(viewOf(prices))).toMatchObject({ volatility: null, horizons: [] });

    const exDate = sessionAt(calendar, split).date;
    const adjusted = readAsset(
      viewOf(prices, {
        corporateActions: [
          {
            ticker,
            exDate,
            asOf: sessionAt(calendar, split).open,
            factor: decimalString("0.5"),
          },
        ],
      }),
    );
    expect(adjusted).toEqual(readAsset(viewOf(alternatingPrices(170, 0.5))));
  });

  it("reads at the last candle visible at the instant, and reports what it dropped", () => {
    const view = viewOf(alternatingPrices(150));
    const reading = readAsset(view, 100);
    expect(reading.session).toBe(sessionAt(calendar, 100).date);
    expect(reading.provenance).toEqual({
      ...provenanceBase,
      truncated: [{ collection: "candles", ticker, dropped: 49, reason: "after_at" }],
    });
  });

  it.each<[string, Partial<MarketView>, string]>([
    ["a repeated calendar date", { calendar: [...calendar, sessionAt(calendar, 0)] }, "calendar"],
    ["a repeated candle", { candles: [flat(10, 0), flat(11, 0)] }, "candles"],
    ["a price of zero", { candles: [flat(0, 0)] }, "candles[0].open"],
  ])("refuses %s", (_, patch, path) => {
    const error = failure({
      source: "asset",
      view: viewOf([10], patch),
      ticker,
      at: sessionAt(calendar, 5).close,
    });
    expect(error).toMatchObject({ code: "invalid_input", path: `view.${path}` });
  });
});

describe("computeExpectedRange and the options' side", () => {
  const last = 150;
  const recent = step * Math.sqrt(252);
  const point = (index: number, impliedVolatility: string, asOfIndex = index) => ({
    underlying: ticker,
    session: sessionAt(calendar, index).date,
    asOf: sessionAt(calendar, asOfIndex).close,
    impliedVolatility: decimalString(impliedVolatility),
  });
  const impliedOf = (points: MarketView["impliedVolatilityIndex"]) =>
    readAsset(viewOf(alternatingPrices(last + 1), { impliedVolatilityIndex: points }), last)
      .implied;

  it("carries the index, the recent volatility, their ratio and the 20-session range", () => {
    const spread = 0.32 * Math.sqrt(20 / 252);
    expect(impliedOf([point(last, "0.32")])).toEqual({
      session: sessionAt(calendar, last).date,
      impliedVolatility: "0.320000",
      recentVolatility: recent.toFixed(6),
      ratio: (0.32 / recent).toFixed(6),
      comparison: "higher",
      horizon: 20,
      bands: [1, 2].map((deviations) => ({
        deviations,
        low: (100 * Math.exp(-deviations * spread)).toFixed(2),
        high: (100 * Math.exp(deviations * spread)).toFixed(2),
      })),
    });
  });

  it.each([
    ["higher", 1.1],
    ["similar", 1],
    ["lower", 0.9],
  ])("labels it %s at a ratio of %d", (comparison, ratio) => {
    const implied = impliedOf([point(last, (ratio * recent).toFixed(12))]);
    expect(implied).toMatchObject({ comparison, ratio: ratio.toFixed(6) });
  });

  it("takes the newest point, up to 5 sessions older than the last close", () => {
    expect(impliedOf([point(last - 6, "0.3"), point(last - 5, "0.2")])?.impliedVolatility).toBe(
      "0.200000",
    );
    expect(impliedOf([point(last - 6, "0.3")])).toBeNull();
  });

  it("reads no point after the reading's session", () => {
    const view = viewOf(alternatingPrices(last + 1), {
      impliedVolatilityIndex: [point(last + 1, "0.3", last), point(last, "0.2")],
    });
    expect(readAsset(view, last).implied?.impliedVolatility).toBe("0.200000");
  });

  it("reads no point not yet published, and reports it", () => {
    const view = viewOf(alternatingPrices(last + 1), {
      impliedVolatilityIndex: [point(last, "0.4", last + 1), point(last - 1, "0.2")],
    });
    const reading = readAsset(view, last);
    expect(reading.implied?.impliedVolatility).toBe("0.200000");
    expect(reading.provenance.truncated).toEqual([
      { collection: "impliedVolatilityIndex", ticker, dropped: 1, reason: "after_at" },
    ]);
  });

  it("has none when the last close has no recent volatility", () => {
    // 80 returns end inside the 101 sessions up to session 150, and 79 up to session 155.
    const prices: (number | null)[] = alternatingPrices(156);
    for (let i = 60; i < 80; i += 1) prices[i] = null;
    prices[151] = null;
    const view = viewOf(prices, { impliedVolatilityIndex: [point(150, "0.3")] });
    const at = (index: number) =>
      read({ source: "asset", view, ticker, at: sessionAt(calendar, index).close });
    expect(at(150).implied).not.toBeNull();
    expect(at(155)).toMatchObject({ volatility: null, horizons: [], implied: null });
  });

  it("has none from a session whose volatility does not show in the price", () => {
    const prices = [...Array<number>(50).fill(10), ...Array<number>(100).fill(10.01), 10.5];
    const view = viewOf(prices, { impliedVolatilityIndex: [point(149, "0.3")] });
    const reading = readAsset(view);
    expect(reading.volatility).not.toBeNull();
    expect(reading.implied).toBeNull();
  });

  it("has none when the session of the point has no recent volatility", () => {
    const prices: (number | null)[] = alternatingPrices(last + 1);
    prices[last - 2] = null;
    const view = viewOf(prices, { impliedVolatilityIndex: [point(last - 2, "0.3")] });
    expect(readAsset(view).implied).toBeNull();
  });

  it("has none from a session outside the calendar, or with too little history", () => {
    const unlisted = { ...point(last, "0.3"), session: "2030-01-02" };
    expect(impliedOf([unlisted])).toBeNull();
    const short = viewOf(alternatingPrices(60), { impliedVolatilityIndex: [point(59, "0.3")] });
    expect(readAsset(short).implied).toBeNull();
  });

  it("has none when the point is on the other side of a price jump", () => {
    const prices = alternatingPrices(last + 1).map((p, i) => (i >= last - 2 ? p / 2 : p));
    const view = viewOf(prices, { impliedVolatilityIndex: [point(last - 3, "0.3")] });
    expect(readAsset(view).implied).toBeNull();
  });

  it.each([
    ["a repeated point", [point(last, "0.3"), point(last, "0.4")]],
    ["a volatility of zero", [point(last, "0")]],
  ])("refuses %s", (_, points) => {
    const error = failure({
      source: "asset",
      view: viewOf(alternatingPrices(last + 1), { impliedVolatilityIndex: points }),
      ticker,
      at: sessionAt(calendar, last).close,
    });
    expect(error).toMatchObject({ code: "invalid_input", path: "view.impliedVolatilityIndex" });
  });
});

describe("computeExpectedRange on exchange rates", () => {
  const rates = (count: number): ExchangeRateObservation[] =>
    Array.from({ length: count }, (_, i) => ({
      date: sessionAt(calendar, i).date,
      asOf: sessionAt(calendar, i).close,
      rate: decimalString(i % 2 === 0 ? "5.0000" : "5.0500"),
    }));
  const readRates = (rows: ExchangeRateObservation[], index = rows.length - 1) =>
    read({ source: "exchange_rate", rates: rows, at: sessionAt(calendar, index).close });

  it("is an empty reading without rates", () => {
    expect(readRates([], 0)).toMatchObject({ session: null, price: null, horizons: [] });
  });

  it("reports rates at four places, with no options' side", () => {
    const reading = readRates(rates(101));
    expect(reading).toMatchObject({
      session: sessionAt(calendar, 100).date,
      price: "5.0000",
      volatility: annual(step),
      implied: null,
      provenance: { ...provenanceBase, truncated: [] },
    });
    expect(reading.horizons[0]?.bands[0]).toEqual({
      deviations: 1,
      low: (5 * Math.exp(-step * Math.sqrt(5))).toFixed(4),
      high: (5 * Math.exp(step * Math.sqrt(5))).toFixed(4),
    });
  });

  it("leaves out rows published after the instant and sorts the rest by date", () => {
    const rows = rates(150);
    expect(readRates([...rows].reverse(), 100)).toEqual(readRates(rows.slice(0, 101)));
  });

  const bad = (rate: string): ExchangeRateObservation => ({
    date: sessionAt(calendar, 1).date,
    asOf: sessionAt(calendar, 1).close,
    rate: decimalString(rate),
  });

  it.each([
    ["two visible rows on one date", [...rates(2), bad("5.1")], "rates[2].date"],
    ["a rate of zero", [...rates(1), bad("0")], "rates[1].rate"],
    ["a negative rate", [bad("-5")], "rates[0].rate"],
  ])("refuses %s", (_, rows, path) => {
    const error = failure({
      source: "exchange_rate",
      rates: rows,
      at: sessionAt(calendar, 5).close,
    });
    expect(error).toMatchObject({ code: "invalid_input", path });
  });
});
