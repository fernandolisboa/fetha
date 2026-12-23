import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ExchangeRateObservation, ExpectedRange, MarketView } from "../api";
import {
  rangeTests,
  recentVolatilities,
  recordOf,
  isInside,
} from "../internal/expected-range/range-series";
import { computeExpectedRange } from "../internal/expected-range/expected-range";
import { candle, chartView, sessionAt, weekdayCalendar } from "../test/chart-fixture";
import { decimalString } from "../test/support";

const provenanceBase = {
  engineVersion: "test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};
const ticker = "PETR4";
const calendar = weekdayCalendar(200);
const at = (index: number) => sessionAt(calendar, index).close;

// Prices in cents, each within 5% of the one before.
const pathArbitrary = fc
  .array(fc.integer({ min: -500, max: 500 }), { minLength: 101, maxLength: 170 })
  .map((moves) => {
    let price = 5_000;
    return moves.map((move) => {
      price = Math.max(100, Math.round(price * (1 + move / 10_000)));
      return price / 100;
    });
  });

function viewOf(prices: readonly number[]): MarketView {
  const view = chartView(
    calendar,
    prices.map((price, i) =>
      candle(ticker, sessionAt(calendar, i), {
        open: price,
        high: price,
        low: price,
        close: price,
      }),
    ),
  );
  view.impliedVolatilityIndex = view.candles.map(({ session, asOf }) => ({
    underlying: ticker,
    session,
    asOf,
    impliedVolatility: decimalString("0.3"),
  }));
  return view;
}

const ratesOf = (prices: readonly number[]): ExchangeRateObservation[] =>
  prices.map((price, i) => ({
    date: sessionAt(calendar, i).date,
    asOf: at(i),
    rate: decimalString(price.toFixed(4)),
  }));

type Source = "asset" | "exchange_rate";

function read(source: Source, prices: readonly number[], index = prices.length - 1): ExpectedRange {
  const result = computeExpectedRange(
    source === "asset"
      ? { source, view: viewOf(prices), ticker, at: at(index) }
      : { source, rates: ratesOf(prices), at: at(index) },
    provenanceBase,
  );
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const widthsOf = (reading: ExpectedRange): number[][] =>
  reading.horizons.map((h) => h.bands.map((b) => Number(b.high) - Number(b.low)));

describe.each<Source>(["asset", "exchange_rate"])("expectedRange on %s prices", (source) => {
  it("changes nothing when later rows are added", () => {
    fc.assert(
      fc.property(pathArbitrary, fc.integer({ min: 0, max: 40 }), (prices, later) => {
        const index = prices.length - 1 - later;
        const { provenance } = read(source, prices, index);
        const cut = read(source, prices.slice(0, index + 1));
        expect(read(source, prices, index)).toEqual({ ...cut, provenance });
      }),
      { numRuns: 30 },
    );
  });

  it("changes nothing but the record when the history is longer", () => {
    fc.assert(
      fc.property(pathArbitrary, fc.integer({ min: 1, max: 30 }), (prices, extra) => {
        const older = [...prices.slice(-extra), ...prices];
        const short = read(source, prices);
        const long = computeExpectedRange(
          source === "asset"
            ? { source, view: viewOf(older), ticker, at: at(older.length - 1) }
            : { source, rates: ratesOf(older), at: at(older.length - 1) },
          provenanceBase,
        );
        if (!long.ok) throw new Error(long.error.code);
        // The older prices move every date, so only the figures compare.
        const figures = (r: ExpectedRange) => ({
          price: r.price,
          volatility: r.volatility,
          bands: r.horizons.map((h) => h.bands),
        });
        expect(figures(long.value)).toEqual(figures(short));
      }),
      { numRuns: 30 },
    );
  });

  it("keeps the volatility and scales the bands when every price is scaled", () => {
    fc.assert(
      fc.property(pathArbitrary, fc.constantFrom(2, 3, 10), (prices, k) => {
        const base = read(source, prices);
        // A scaled price has finer precision, so a move too small to show could appear.
        fc.pre(base.volatility !== null);
        const scaled = read(
          source,
          prices.map((p) => (Math.round(p * 100) * k) / 100),
        );
        expect(Number(scaled.volatility)).toBeCloseTo(Number(base.volatility), 5);
        const unit = source === "asset" ? 0.01 : 0.0001;
        for (const [i, { bands }] of scaled.horizons.entries()) {
          for (const [j, band] of bands.entries()) {
            const original = base.horizons[i]?.bands[j];
            for (const side of ["low", "high"] as const) {
              expect(
                Math.abs(Number(band[side]) - k * Number(original?.[side])),
              ).toBeLessThanOrEqual((unit * (k + 1)) / 2 + 1e-9);
            }
          }
        }
      }),
      { numRuns: 30 },
    );
  });

  it("nests 1 deviation inside 2, and widens with the horizon", () => {
    fc.assert(
      fc.property(pathArbitrary, (prices) => {
        const reading = read(source, prices);
        for (const { bands } of reading.horizons) {
          const [one, two] = bands;
          expect(Number(two?.low)).toBeLessThanOrEqual(Number(one?.low));
          expect(Number(two?.high)).toBeGreaterThanOrEqual(Number(one?.high));
        }
        const widths = widthsOf(reading);
        for (let i = 1; i < widths.length; i += 1) {
          for (const [j, width] of (widths[i] ?? []).entries()) {
            expect(width).toBeGreaterThanOrEqual(widths[i - 1]?.[j] ?? Number.NaN);
          }
        }
      }),
      { numRuns: 30 },
    );
  });
});

describe("expectedRange and the order of the rows", () => {
  it("does not depend on it", () => {
    fc.assert(
      fc.property(pathArbitrary, (prices) => {
        const view = viewOf(prices);
        const last = at(prices.length - 1);
        const reversed = computeExpectedRange(
          {
            source: "asset",
            view: {
              ...view,
              calendar: [...view.calendar].reverse(),
              candles: [...view.candles].reverse(),
            },
            ticker,
            at: last,
          },
          provenanceBase,
        );
        expect(reversed).toEqual({ ok: true, value: read("asset", prices) });
        const rates = computeExpectedRange(
          { source: "exchange_rate", rates: ratesOf(prices).reverse(), at: last },
          provenanceBase,
        );
        expect(rates).toEqual({ ok: true, value: read("exchange_rate", prices) });
      }),
      { numRuns: 20 },
    );
  });
});

describe("an expected range's record", () => {
  it("never counts more windows than sessions", () => {
    const gappedArbitrary = fc.array(
      fc.option(fc.integer({ min: -500, max: 500 }), { nil: undefined, freq: 3 }),
      { minLength: 200, maxLength: 600 },
    );
    fc.assert(
      fc.property(gappedArbitrary, fc.constantFrom(5, 10, 20), (moves, horizon) => {
        let level = 0;
        const segment = moves.map((move) =>
          move === undefined ? undefined : 50 * Math.exp((level += move / 10_000)),
        );
        const tests = rangeTests([segment], recentVolatilities([segment]), horizon);
        const record = recordOf(tests, horizon);
        if (record === null) return;
        expect(record.windows).toBeLessThanOrEqual(record.sessions);
        expect(record.windows).toBeLessThanOrEqual(Math.ceil(moves.length / horizon));
      }),
      { numRuns: 100 },
    );
  });
});

describe("expectedRange on a normal random walk", () => {
  it("holds 68.3% inside 1 deviation and 95.4% inside 2 at every horizon", () => {
    let state = 7;
    const uniform = (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const normal = () =>
      Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
    const prices = [100];
    for (let i = 1; i < 20_000; i += 1) {
      prices.push((prices[i - 1] ?? 0) * Math.exp(0.01 * normal()));
    }
    const volatilities = recentVolatilities([prices]);
    for (const horizon of [5, 10, 20]) {
      const tests = rangeTests([prices], volatilities, horizon);
      const share = (k: 1 | 2) =>
        tests.filter((t) => isInside(t, k, horizon)).length / tests.length;
      expect(Math.abs(share(1) - 0.683)).toBeLessThan(0.015);
      expect(Math.abs(share(2) - 0.954)).toBeLessThan(0.015);
    }
  });
});
