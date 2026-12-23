import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CorporateActionFactor, MarketView, OptionSeries, TradingSession } from "../api";
import { bsmPriceRaw } from "./black-scholes";
import { decimalString } from "../test/support";
import { assertDefined } from "./invariant";
import { computeImpliedVolatilityIndex } from "./implied-volatility-index";
import {
  IV_INDEX_STALE_ACROSS_CORPORATE_ACTION_NOTE,
  OPTION_STRIKE_DERIVED_NOTE,
  OPTION_STRIKE_UNCONFIRMED_NOTE,
} from "./notes";

function dailyCalendar(fromIso: string, count: number): TradingSession[] {
  const sessions: TradingSession[] = [];
  const cursor = new Date(`${fromIso}T00:00:00.000Z`);
  for (let i = 0; i < count; i += 1) {
    const date = cursor.toISOString().slice(0, 10);
    sessions.push({
      date,
      open: `${date}T13:00:00.000Z`,
      close: `${date}T21:00:00.000Z`,
    });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return sessions;
}

const calendar = dailyCalendar("2024-01-01", 300);
function sessionAt(index: number): TradingSession {
  return assertDefined(calendar[index], "calendar index out of bounds");
}
const at = sessionAt(0).close;

function callSeries(ticker: string, strike: string, expiry: string): OptionSeries {
  return {
    ticker,
    underlying: "PETR4",
    right: "call",
    strike: decimalString(strike),
    expiry,
    style: "european",
    asOf: at,
  };
}

const testProvenanceBase = {
  engineVersion: "0.1.0",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

const baseView: MarketView = {
  calendar,
  candles: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("50.00"), bid: null, ask: null }],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

describe("computeImpliedVolatilityIndex", () => {
  it("returns missing_instrument when the underlying has no visible spot", () => {
    const view: MarketView = { ...baseView, quotes: [] };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result).toEqual({ ok: false, error: { code: "missing_instrument", ticker: "PETR4" } });
  });

  it("derives spot from a bid/ask mid quote when no last is visible", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [
        {
          ticker: "PETR4",
          asOf: at,
          last: null,
          bid: decimalString("49.50"),
          ask: decimalString("50.50"),
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
  });

  it("falls back to the latest visible D1 candle close for spot when no quote is visible", () => {
    const view: MarketView = {
      ...baseView,
      quotes: [],
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: sessionAt(0).date,
          asOf: "2023-12-31T21:00:00.000Z",
          open: decimalString("48.00"),
          high: decimalString("49.00"),
          low: decimalString("47.50"),
          close: decimalString("48.50"),
          tradedQuantity: 500,
        },
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: sessionAt(0).date,
          asOf: at,
          open: decimalString("49.00"),
          high: decimalString("51.00"),
          low: decimalString("48.50"),
          close: decimalString("50.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
  });

  it("rejects a calendar that lists a session twice as invalid_input (#40)", () => {
    const view: MarketView = { ...baseView, calendar: [...calendar, sessionAt(3)] };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result).toEqual({
      ok: false,
      error: {
        code: "invalid_input",
        path: "view.calendar",
        message: `duplicate calendar date ${sessionAt(3).date}`,
      },
    });
  });

  it("returns insufficient_data when the calendar has no session open at or before at", () => {
    const view: MarketView = { ...baseView, calendar: [] };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("insufficient_data");
  });

  it("reports iv_index_not_bracketed with a null impliedVolatility when no series are listed", () => {
    const result = computeImpliedVolatilityIndex(baseView, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).toBeNull();
    expect(result.value.notes).toContainEqual(
      expect.objectContaining({ code: "iv_index_not_bracketed" }),
    );
  });

  // Review round 1, item 5: a flat `toBeCloseTo(trueSigma, 1)` (0.05 tolerance) across this
  // file's `trueSigma` fixtures accepted far more drift than the solver actually has — every
  // fixture's `price` is rounded to PRICE_SCALE (cents) before the solve, which alone bounds
  // the achievable precision to ~5.5e-4 here; 2 digits (0.005) leaves headroom above that
  // without being able to hide a real regression the way 0.05 could.
  it("solves the index alone from a single listed expiry that lands exactly at 30 calendar days", () => {
    const expiry = sessionAt(30).date;
    const trueSigma = 0.3;
    const price = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 30 / 252,
      r: 0,
      q: 0,
      sigma: trueSigma,
      right: "call",
    });
    const view: MarketView = {
      ...baseView,
      optionSeries: [callSeries("PETR4C50", "50.00", expiry)],
      optionPrices: [
        {
          ticker: "PETR4C50",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(price.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).not.toBeNull();
    expect(Number(result.value.impliedVolatility)).toBeCloseTo(trueSigma, 2);
    expect(result.value.method).toBe("atm_30d_variance_interpolated");
    expect(result.value.seriesUsed).toEqual(["PETR4C50"]);
  });

  it("brackets the same listed expiry the same way whether evaluated at the session's open or its close", () => {
    const expiry = sessionAt(30).date;
    const trueSigma = 0.3;
    const atOpen = sessionAt(0).open;
    const price = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 31 / 252,
      r: 0,
      q: 0,
      sigma: trueSigma,
      right: "call",
    });
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: atOpen, last: decimalString("50.00"), bid: null, ask: null },
      ],
      optionSeries: [{ ...callSeries("PETR4C50", "50.00", expiry), asOf: atOpen }],
      optionPrices: [
        {
          ticker: "PETR4C50",
          session: sessionAt(0).date,
          asOf: atOpen,
          average: null,
          close: decimalString(price.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", atOpen, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notes).toEqual([]);
    expect(result.value.impliedVolatility).not.toBeNull();
    expect(Number(result.value.impliedVolatility)).toBeCloseTo(trueSigma, 2);
  });

  it("interpolates linearly in total variance between two bracketing expiries", () => {
    const expiryLower = sessionAt(20).date;
    const expiryUpper = sessionAt(40).date;
    const sigmaLower = 0.2;
    const sigmaUpper = 0.4;
    const priceLower = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 20 / 252,
      r: 0,
      q: 0,
      sigma: sigmaLower,
      right: "call",
    });
    const priceUpper = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 40 / 252,
      r: 0,
      q: 0,
      sigma: sigmaUpper,
      right: "call",
    });
    const view: MarketView = {
      ...baseView,
      optionSeries: [
        callSeries("PETR4CL", "50.00", expiryLower),
        callSeries("PETR4CU", "50.00", expiryUpper),
      ],
      optionPrices: [
        {
          ticker: "PETR4CL",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(priceLower.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
        {
          ticker: "PETR4CU",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(priceUpper.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).not.toBeNull();
    const index = Number(result.value.impliedVolatility);
    // T1=20/252, T2=40/252, T30=30/252, so w=(T2-T30)/(T2-T1)=0.5: the closed-form
    // variance-linear index is sqrt((w * sigmaLower^2 * T1 + (1-w) * sigmaUpper^2 * T2) / T30),
    // which the 252-session basis reduces to sqrt((0.04*20 + 0.16*40) / (2*30)) = sqrt(0.12),
    // to the precision the two-cent-rounded fixture prices solve back to.
    expect(index).toBeCloseTo(Math.sqrt(0.12), 3);
    expect(index).toBeGreaterThan(sigmaLower);
    expect(index).toBeLessThan(sigmaUpper);
    expect(result.value.seriesUsed.sort()).toEqual(["PETR4CL", "PETR4CU"]);
  });

  it("reports iv_index_not_bracketed when the exact-30-day expiry has no visible price", () => {
    const expiry = sessionAt(30).date;
    const view: MarketView = {
      ...baseView,
      optionSeries: [callSeries("PETR4C50", "50.00", expiry)],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).toBeNull();
  });

  it("reports iv_index_not_bracketed when every listed expiry is on the same side of 30 days", () => {
    const view: MarketView = {
      ...baseView,
      optionSeries: [callSeries("PETR4C50", "50.00", sessionAt(10).date)],
      optionPrices: [
        {
          ticker: "PETR4C50",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString("1.00"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).toBeNull();
  });

  it("reports iv_index_not_bracketed when one bracketing expiry has no visible price", () => {
    const expiryLower = sessionAt(20).date;
    const expiryUpper = sessionAt(40).date;
    const priceLower = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 20 / 252,
      r: 0,
      q: 0,
      sigma: 0.2,
      right: "call",
    });
    const view: MarketView = {
      ...baseView,
      optionSeries: [
        callSeries("PETR4CL", "50.00", expiryLower),
        callSeries("PETR4CU", "50.00", expiryUpper),
      ],
      optionPrices: [
        {
          ticker: "PETR4CL",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(priceLower.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).toBeNull();
  });

  it("breaks a nearest-strike ATM tie by the lower strike", () => {
    const expiry = sessionAt(30).date;
    const price = bsmPriceRaw({
      s: 50,
      k: 48,
      t: 30 / 252,
      r: 0,
      q: 0,
      sigma: 0.25,
      right: "call",
    });
    const view: MarketView = {
      ...baseView,
      optionSeries: [
        callSeries("PETR4C52", "52.00", expiry),
        callSeries("PETR4C48", "48.00", expiry),
      ],
      optionPrices: [
        {
          ticker: "PETR4C52",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(price.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
        {
          ticker: "PETR4C48",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(price.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.seriesUsed).toEqual(["PETR4C48"]);
  });

  it("ignores a superseded strike row and matches the fresh-only view", () => {
    const expiryLower = sessionAt(20).date;
    const expiryUpper = sessionAt(40).date;
    const sigmaLower = 0.2;
    const sigmaUpper = 0.4;
    const priceLower = bsmPriceRaw({
      s: 45,
      k: 50,
      t: 20 / 252,
      r: 0,
      q: 0,
      sigma: sigmaLower,
      right: "call",
    });
    const priceUpper = bsmPriceRaw({
      s: 45,
      k: 50,
      t: 40 / 252,
      r: 0,
      q: 0,
      sigma: sigmaUpper,
      right: "call",
    });
    const staleAsOf = `${sessionAt(0).date}T12:00:00.000Z`;
    const optionPrices = [
      {
        ticker: "PETR4CL",
        session: sessionAt(0).date,
        asOf: at,
        average: null,
        close: decimalString(priceLower.toFixed(2)),
        trades: 1,
        tradedQuantity: 1,
      },
      {
        ticker: "PETR4CU",
        session: sessionAt(0).date,
        asOf: at,
        average: null,
        close: decimalString(priceUpper.toFixed(2)),
        trades: 1,
        tradedQuantity: 1,
      },
    ];
    const spotQuote = [
      { ticker: "PETR4", asOf: at, last: decimalString("45.00"), bid: null, ask: null },
    ];
    const freshOnlyView: MarketView = {
      ...baseView,
      quotes: spotQuote,
      optionSeries: [
        callSeries("PETR4CL", "50.00", expiryLower),
        callSeries("PETR4CU", "50.00", expiryUpper),
      ],
      optionPrices,
    };
    const supersededView: MarketView = {
      ...baseView,
      quotes: spotQuote,
      optionSeries: [
        { ...callSeries("PETR4CL", "45.00", expiryLower), asOf: staleAsOf },
        callSeries("PETR4CL", "50.00", expiryLower),
        callSeries("PETR4CU", "50.00", expiryUpper),
      ],
      optionPrices,
    };
    const reversedSupersededView: MarketView = {
      ...supersededView,
      optionSeries: [...supersededView.optionSeries].reverse(),
    };
    const freshResult = computeImpliedVolatilityIndex(
      freshOnlyView,
      "PETR4",
      at,
      testProvenanceBase,
    );
    const supersededResult = computeImpliedVolatilityIndex(
      supersededView,
      "PETR4",
      at,
      testProvenanceBase,
    );
    const reversedSupersededResult = computeImpliedVolatilityIndex(
      reversedSupersededView,
      "PETR4",
      at,
      testProvenanceBase,
    );
    expect(freshResult).toEqual(supersededResult);
    expect(freshResult).toEqual(reversedSupersededResult);
    expect(supersededResult.ok).toBe(true);
    if (!supersededResult.ok) return;
    expect(new Set(supersededResult.value.seriesUsed).size).toBe(
      supersededResult.value.seriesUsed.length,
    );
  });

  it("ignores a superseded expiry row so one ticker never backs both brackets", () => {
    const expiryLower = sessionAt(20).date;
    const staleExpiry = sessionAt(25).date;
    const expiryUpper = sessionAt(40).date;
    const sigmaLower = 0.2;
    const sigmaUpper = 0.4;
    const priceLower = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 20 / 252,
      r: 0,
      q: 0,
      sigma: sigmaLower,
      right: "call",
    });
    const priceUpper = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 40 / 252,
      r: 0,
      q: 0,
      sigma: sigmaUpper,
      right: "call",
    });
    const staleAsOf = `${sessionAt(0).date}T12:00:00.000Z`;
    const optionPrices = [
      {
        ticker: "PETR4CL",
        session: sessionAt(0).date,
        asOf: at,
        average: null,
        close: decimalString(priceLower.toFixed(2)),
        trades: 1,
        tradedQuantity: 1,
      },
      {
        ticker: "PETR4CU",
        session: sessionAt(0).date,
        asOf: at,
        average: null,
        close: decimalString(priceUpper.toFixed(2)),
        trades: 1,
        tradedQuantity: 1,
      },
    ];
    const freshOnlyView: MarketView = {
      ...baseView,
      optionSeries: [
        callSeries("PETR4CL", "50.00", expiryLower),
        callSeries("PETR4CU", "50.00", expiryUpper),
      ],
      optionPrices,
    };
    const supersededView: MarketView = {
      ...baseView,
      optionSeries: [
        callSeries("PETR4CL", "50.00", expiryLower),
        { ...callSeries("PETR4CU", "50.00", staleExpiry), asOf: staleAsOf },
        callSeries("PETR4CU", "50.00", expiryUpper),
      ],
      optionPrices,
    };
    const reversedSupersededView: MarketView = {
      ...supersededView,
      optionSeries: [...supersededView.optionSeries].reverse(),
    };
    const freshResult = computeImpliedVolatilityIndex(
      freshOnlyView,
      "PETR4",
      at,
      testProvenanceBase,
    );
    const supersededResult = computeImpliedVolatilityIndex(
      supersededView,
      "PETR4",
      at,
      testProvenanceBase,
    );
    const reversedSupersededResult = computeImpliedVolatilityIndex(
      reversedSupersededView,
      "PETR4",
      at,
      testProvenanceBase,
    );
    expect(freshResult).toEqual(supersededResult);
    expect(freshResult).toEqual(reversedSupersededResult);
    expect(supersededResult.ok).toBe(true);
    if (!supersededResult.ok) return;
    expect(new Set(supersededResult.value.seriesUsed).size).toBe(
      supersededResult.value.seriesUsed.length,
    );
  });

  it("breaks a nearest-strike ATM tie by the numeric strike, not a lexicographic string compare", () => {
    const expiry = sessionAt(30).date;
    const price = bsmPriceRaw({
      s: 10,
      k: 9,
      t: 30 / 252,
      r: 0,
      q: 0,
      sigma: 0.25,
      right: "call",
    });
    const view: MarketView = {
      ...baseView,
      quotes: [{ ticker: "PETR4", asOf: at, last: decimalString("10.00"), bid: null, ask: null }],
      optionSeries: [
        callSeries("PETR4C11", "11.00", expiry),
        callSeries("PETR4C9", "9.00", expiry),
      ],
      optionPrices: [
        {
          ticker: "PETR4C11",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(price.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
        {
          ticker: "PETR4C9",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(price.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.seriesUsed).toEqual(["PETR4C9"]);
  });

  it("breaks a two-ticker tie at one ATM strike by the lexicographically earlier ticker, regardless of array order", () => {
    const expiry = sessionAt(30).date;
    const price = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 30 / 252,
      r: 0,
      q: 0,
      sigma: 0.25,
      right: "call",
    });
    const optionPrices = [
      {
        ticker: "PETR4CA",
        session: sessionAt(0).date,
        asOf: at,
        average: null,
        close: decimalString(price.toFixed(2)),
        trades: 1,
        tradedQuantity: 1,
      },
      {
        ticker: "PETR4CB",
        session: sessionAt(0).date,
        asOf: at,
        average: null,
        close: decimalString(price.toFixed(2)),
        trades: 1,
        tradedQuantity: 1,
      },
    ];
    const orderedView: MarketView = {
      ...baseView,
      optionSeries: [
        callSeries("PETR4CA", "50.00", expiry),
        callSeries("PETR4CB", "50.00", expiry),
      ],
      optionPrices,
    };
    const reversedView: MarketView = {
      ...baseView,
      optionSeries: [
        callSeries("PETR4CB", "50.00", expiry),
        callSeries("PETR4CA", "50.00", expiry),
      ],
      optionPrices,
    };
    const orderedResult = computeImpliedVolatilityIndex(
      orderedView,
      "PETR4",
      at,
      testProvenanceBase,
    );
    const reversedResult = computeImpliedVolatilityIndex(
      reversedView,
      "PETR4",
      at,
      testProvenanceBase,
    );
    expect(orderedResult).toEqual(reversedResult);
    expect(orderedResult.ok).toBe(true);
    if (!orderedResult.ok) return;
    expect(orderedResult.value.seriesUsed).toEqual(["PETR4CA"]);
  });

  it("#270: solves ATM vol from the corporate-action-adjusted strike, not the raw listed one", () => {
    // `PETR4C100` is listed before the split at a raw strike of 100.00. A 2-for-1 split
    // (factor 0.5) is ex-dated exactly on the evaluation session itself, with no epoch of the
    // ticker reflecting it yet (`resolveOptionStrike`'s "derived" case): the series' own strike
    // the moment it trades is 50.00, not 100.00. The quoted price below is the ATM-50 price; fed
    // the raw 100.00 strike instead, the solver either fails to converge or recovers a wildly
    // different sigma.
    const evalAt = sessionAt(5).close;
    const expiry = sessionAt(35).date;
    const trueSigma = 0.3;
    const price = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 30 / 252,
      r: 0,
      q: 0,
      sigma: trueSigma,
      right: "call",
    });
    const splitFactor: CorporateActionFactor = {
      ticker: "PETR4",
      exDate: sessionAt(5).date,
      asOf: sessionAt(5).open,
      factor: decimalString("0.5"),
    };
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: evalAt, last: decimalString("50.00"), bid: null, ask: null },
      ],
      optionSeries: [{ ...callSeries("PETR4C100", "100.00", expiry), asOf: sessionAt(0).close }],
      corporateActions: [splitFactor],
      optionPrices: [
        {
          ticker: "PETR4C100",
          session: sessionAt(5).date,
          asOf: evalAt,
          average: null,
          close: decimalString(price.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", evalAt, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).not.toBeNull();
    expect(Number(result.value.impliedVolatility)).toBeCloseTo(trueSigma, 2);
    expect(result.value.seriesUsed).toEqual(["PETR4C100"]);
    expect(result.value.notes).toContainEqual(OPTION_STRIKE_DERIVED_NOTE);
  });

  it("#270: propagates an invalid corporate-action factor from the strike resolver (exact bracket)", () => {
    const expiry = sessionAt(30).date;
    const view: MarketView = {
      ...baseView,
      optionSeries: [callSeries("PETR4C50", "50.00", expiry)],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(0).date,
          asOf: sessionAt(0).open,
          factor: decimalString("-1"),
        },
      ],
      optionPrices: [
        {
          ticker: "PETR4C50",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString("1.00"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result).toEqual({
      ok: false,
      error: {
        code: "invalid_input",
        path: "corporateActions[].factor",
        message: "a corporate-action factor must be positive",
      },
    });
  });

  it("#270: propagates an invalid corporate-action factor from the strike resolver (interpolated brackets)", () => {
    const expiryLower = sessionAt(20).date;
    const expiryUpper = sessionAt(40).date;
    const view: MarketView = {
      ...baseView,
      optionSeries: [
        callSeries("PETR4CL", "50.00", expiryLower),
        callSeries("PETR4CU", "50.00", expiryUpper),
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(0).date,
          asOf: sessionAt(0).open,
          factor: decimalString("-1"),
        },
      ],
      optionPrices: [
        {
          ticker: "PETR4CL",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString("1.00"),
          trades: 1,
          tradedQuantity: 1,
        },
        {
          ticker: "PETR4CU",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString("1.00"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
    expect(result).toEqual({
      ok: false,
      error: {
        code: "invalid_input",
        path: "corporateActions[].factor",
        message: "a corporate-action factor must be positive",
      },
    });
  });

  it("#270: nearestByStrike picks the ATM series by the derived strike, reversing the raw-strike ranking", () => {
    // 0.5 factor ex-dated exactly on the evaluation session, no epoch of either ticker
    // reflecting it yet: PETR4CA (raw 90.00 -> derived 45.00) and PETR4CB (raw 46.00 -> derived
    // 23.00). Against a forward of 50.00, the derived strikes rank A nearest (distance 5 vs 27);
    // the raw strikes alone rank B nearest instead (distance 4 vs 40) - the exact reversal a
    // raw-strike read would get wrong.
    const evalAt = sessionAt(5).close;
    const expiry = sessionAt(35).date;
    const splitFactor: CorporateActionFactor = {
      ticker: "PETR4",
      exDate: sessionAt(5).date,
      asOf: sessionAt(5).open,
      factor: decimalString("0.5"),
    };
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: evalAt, last: decimalString("50.00"), bid: null, ask: null },
      ],
      optionSeries: [
        { ...callSeries("PETR4CA", "90.00", expiry), asOf: sessionAt(0).close },
        { ...callSeries("PETR4CB", "46.00", expiry), asOf: sessionAt(0).close },
      ],
      corporateActions: [splitFactor],
      optionPrices: [
        {
          ticker: "PETR4CA",
          session: sessionAt(5).date,
          asOf: evalAt,
          average: null,
          close: decimalString(
            bsmPriceRaw({
              s: 50,
              k: 45,
              t: 30 / 252,
              r: 0,
              q: 0,
              sigma: 0.3,
              right: "call",
            }).toFixed(2),
          ),
          trades: 1,
          tradedQuantity: 1,
        },
        {
          ticker: "PETR4CB",
          session: sessionAt(5).date,
          asOf: evalAt,
          average: null,
          close: decimalString(
            bsmPriceRaw({
              s: 50,
              k: 23,
              t: 30 / 252,
              r: 0,
              q: 0,
              sigma: 0.3,
              right: "call",
            }).toFixed(2),
          ),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", evalAt, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.seriesUsed).toEqual(["PETR4CA"]);
  });

  it("#270: flags OPTION_STRIKE_UNCONFIRMED_NOTE when a stale, earlier-ex-dated factor has no epoch confirming it", () => {
    // Factor ex-dated three sessions before the evaluation session, still with no epoch of
    // PETR4C50 reflecting it: resolveOptionStrike's "unconfirmed" case keeps the strike as
    // listed and flags it, rather than guessing whether it has already been correctly
    // backfilled (ADR-0056 step 2) or is a genuine ingestion gap.
    const evalAt = sessionAt(5).close;
    const expiry = sessionAt(35).date;
    const staleFactor: CorporateActionFactor = {
      ticker: "PETR4",
      exDate: sessionAt(2).date,
      asOf: sessionAt(2).open,
      factor: decimalString("0.5"),
    };
    const trueSigma = 0.3;
    const price = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 30 / 252,
      r: 0,
      q: 0,
      sigma: trueSigma,
      right: "call",
    });
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "PETR4", asOf: evalAt, last: decimalString("50.00"), bid: null, ask: null },
      ],
      optionSeries: [{ ...callSeries("PETR4C50", "50.00", expiry), asOf: sessionAt(0).close }],
      corporateActions: [staleFactor],
      optionPrices: [
        {
          ticker: "PETR4C50",
          session: sessionAt(5).date,
          asOf: evalAt,
          average: null,
          close: decimalString(price.toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", evalAt, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).not.toBeNull();
    expect(Number(result.value.impliedVolatility)).toBeCloseTo(trueSigma, 2);
    expect(result.value.seriesUsed).toEqual(["PETR4C50"]);
    expect(result.value.notes).toContainEqual(OPTION_STRIKE_UNCONFIRMED_NOTE);
  });
});

// ADR-0063 / #307: an index option's stored (reais) premium must be scaled up to the index's
// own quotation unit (points) before the ATM solve, the same seam every other IV solve uses.
describe("computeImpliedVolatilityIndex with an index option's priceFactor (#307)", () => {
  function ibovaSeries(ticker: string, strike: string, expiry: string): OptionSeries {
    return {
      ticker,
      underlying: "IBOV",
      right: "call",
      strike: decimalString(strike),
      expiry,
      style: "european",
      asOf: at,
      priceFactor: decimalString("100"),
    };
  }

  it("solves a plausible ATM volatility from a stored reais premium against an index spot in points", () => {
    const expiry = sessionAt(30).date;
    const trueSigma = 0.3;
    const factor = 100;
    const pointsPrice = bsmPriceRaw({
      s: 180000,
      k: 180000,
      t: 30 / 252,
      r: 0,
      q: 0,
      sigma: trueSigma,
      right: "call",
    });
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "IBOV", asOf: at, last: decimalString("180000.00"), bid: null, ask: null },
      ],
      optionSeries: [ibovaSeries("IBOVA18", "180000", expiry)],
      optionPrices: [
        {
          ticker: "IBOVA18",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString((pointsPrice / factor).toFixed(2)),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "IBOV", at, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).not.toBeNull();
    expect(Number(result.value.impliedVolatility)).toBeCloseTo(trueSigma, 2);
  });

  it("rejects a non-positive series priceFactor as invalid_input", () => {
    const expiry = sessionAt(30).date;
    const view: MarketView = {
      ...baseView,
      quotes: [
        { ticker: "IBOV", asOf: at, last: decimalString("180000.00"), bid: null, ask: null },
      ],
      optionSeries: [
        { ...ibovaSeries("IBOVA18", "180000", expiry), priceFactor: decimalString("0") },
      ],
      optionPrices: [
        {
          ticker: "IBOVA18",
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString("1000.00"),
          trades: 1,
          tradedQuantity: 1,
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "IBOV", at, testProvenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error).toMatchObject({ message: "a series price factor must be positive" });
  });
});

describe("computeImpliedVolatilityIndex across a split ex-dated on the evaluation session (#343)", () => {
  const evalAt = sessionAt(5).close;
  const expiry = sessionAt(35).date;
  const atmPrice = bsmPriceRaw({
    s: 50,
    k: 50,
    t: 30 / 252,
    r: 0,
    q: 0,
    sigma: 0.3,
    right: "call",
  });
  const optionPrice = (session: TradingSession, close: number) => ({
    ticker: "PETR4C100",
    session: session.date,
    asOf: session.close,
    average: null,
    close: decimalString(close.toFixed(2)),
    trades: 1,
    tradedQuantity: 1,
  });
  const splitView: MarketView = {
    ...baseView,
    quotes: [{ ticker: "PETR4", asOf: evalAt, last: decimalString("50.00"), bid: null, ask: null }],
    optionSeries: [{ ...callSeries("PETR4C100", "100.00", expiry), asOf: sessionAt(0).close }],
    corporateActions: [
      {
        ticker: "PETR4",
        exDate: sessionAt(5).date,
        asOf: sessionAt(5).open,
        factor: decimalString("0.5"),
      },
    ],
    optionPrices: [optionPrice(sessionAt(5), atmPrice)],
  };
  const fresh = computeImpliedVolatilityIndex(splitView, "PETR4", evalAt, testProvenanceBase);
  const withStaleNote = (result: typeof fresh) =>
    result.ok
      ? {
          ...result,
          value: {
            ...result.value,
            notes: [...result.value.notes, IV_INDEX_STALE_ACROSS_CORPORATE_ACTION_NOTE],
          },
        }
      : result;

  it("solves against a pre-split candle spot rescaled onto the derived strike", () => {
    const view: MarketView = {
      ...splitView,
      quotes: [],
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: sessionAt(4).date,
          asOf: sessionAt(4).close,
          open: decimalString("100.00"),
          high: decimalString("100.00"),
          low: decimalString("100.00"),
          close: decimalString("100.00"),
          tradedQuantity: 1000,
        },
      ],
    };
    expect(fresh.ok && fresh.value.impliedVolatility).toBeTruthy();
    expect(computeImpliedVolatilityIndex(view, "PETR4", evalAt, testProvenanceBase)).toEqual(
      withStaleNote(fresh),
    );
  });

  it("solves against a day-old pre-split spot quote rescaled onto the derived strike", () => {
    const view: MarketView = {
      ...splitView,
      quotes: [
        {
          ticker: "PETR4",
          asOf: sessionAt(4).close,
          last: decimalString("100.00"),
          bid: null,
          ask: null,
        },
      ],
    };
    expect(computeImpliedVolatilityIndex(view, "PETR4", evalAt, testProvenanceBase)).toEqual(
      withStaleNote(fresh),
    );
  });

  it("propagates the spot rescale's refusal of a non-positive factor", () => {
    const view: MarketView = {
      ...splitView,
      quotes: [
        {
          ticker: "PETR4",
          asOf: sessionAt(4).close,
          last: decimalString("100.00"),
          bid: null,
          ask: null,
        },
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(5).date,
          asOf: sessionAt(5).open,
          factor: decimalString("-1"),
        },
      ],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", evalAt, testProvenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({
      code: "invalid_input",
      path: "corporateActions[].factor",
    });
  });

  it("leaves out a premium last traded before the ex-date and solves from the other right", () => {
    const putSeries: OptionSeries = {
      ...callSeries("PETR4P100", "100.00", expiry),
      right: "put",
      asOf: sessionAt(0).close,
    };
    const putPrice = bsmPriceRaw({
      s: 50,
      k: 50,
      t: 30 / 252,
      r: 0,
      q: 0,
      sigma: 0.3,
      right: "put",
    });
    const freshPut = { ...optionPrice(sessionAt(5), putPrice), ticker: "PETR4P100" };
    const putOnly = computeImpliedVolatilityIndex(
      { ...splitView, optionSeries: [putSeries], optionPrices: [freshPut] },
      "PETR4",
      evalAt,
      testProvenanceBase,
    );
    const view: MarketView = {
      ...splitView,
      optionSeries: [...splitView.optionSeries, putSeries],
      optionPrices: [optionPrice(sessionAt(4), atmPrice * 2), freshPut],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", evalAt, testProvenanceBase);
    expect(putOnly.ok && putOnly.value.seriesUsed).toEqual(["PETR4P100"]);
    expect(result).toEqual(withStaleNote(putOnly));
  });

  it("returns no index when the only premium was last traded before the ex-date", () => {
    const view: MarketView = {
      ...splitView,
      optionPrices: [optionPrice(sessionAt(4), atmPrice * 2)],
    };
    const result = computeImpliedVolatilityIndex(view, "PETR4", evalAt, testProvenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.impliedVolatility).toBeNull();
    expect(result.value.seriesUsed).toEqual([]);
  });
});

type Leg = {
  index: number;
  sigma: number;
  premium?: string | null;
  strike?: string;
  right?: "call" | "put";
};

function legTicker({ index, strike = "50.00", right = "call" }: Leg): string {
  const side = right === "call" ? "C" : "P";
  return `PETR4${side}${String(index)}${strike === "50.00" ? "" : `K${strike}`}`;
}

function atmCalls(chain: readonly Leg[]): MarketView {
  return {
    ...baseView,
    optionSeries: chain.map((leg) => ({
      ...callSeries(legTicker(leg), leg.strike ?? "50.00", sessionAt(leg.index).date),
      right: leg.right ?? "call",
    })),
    optionPrices: chain.flatMap((leg) => {
      const { index, sigma, premium, strike = "50.00", right = "call" } = leg;
      if (premium === null) return [];
      const price = bsmPriceRaw({
        s: 50,
        k: Number(strike),
        t: index / 252,
        r: 0,
        q: 0,
        sigma,
        right,
      });
      return [
        {
          ticker: legTicker(leg),
          session: sessionAt(0).date,
          asOf: at,
          average: null,
          close: decimalString(premium ?? price.toFixed(6)),
          trades: 1,
          tradedQuantity: 1,
        },
      ];
    }),
  };
}

function indexOf(view: MarketView) {
  const result = computeImpliedVolatilityIndex(view, "PETR4", at, testProvenanceBase);
  assertDefined(result.ok ? true : undefined, "expected an ok result");
  return result;
}

function seriesUsedBy(view: MarketView): string[] {
  const result = indexOf(view);
  return result.ok ? [...result.value.seriesUsed] : [];
}

describe("computeImpliedVolatilityIndex, expiries that cannot be solved (#484)", () => {
  const near = { index: 25, sigma: 0.5, premium: null };
  const lower = { index: 20, sigma: 0.2 };
  const upper = { index: 40, sigma: 0.4 };
  const next = { index: 35, sigma: 0.5, premium: null };

  it.each([
    { side: "below", chain: [lower, near, upper] },
    { side: "above", chain: [lower, next, upper] },
    { side: "on both sides", chain: [lower, near, next, upper] },
  ])("skips an unsolved nearer expiry $side of 30 days", ({ chain }) => {
    expect(seriesUsedBy(atmCalls(chain))).toEqual(["PETR4C20", "PETR4C40"]);
    expect(indexOf(atmCalls(chain))).toEqual(indexOf(atmCalls([lower, upper])));
  });

  it("skips an expiry whose premium admits no volatility, not only an unpriced one", () => {
    const impossible = { index: 25, sigma: 0.5, premium: "60.00" };
    expect(indexOf(atmCalls([lower, impossible, upper]))).toEqual(
      indexOf(atmCalls([lower, upper])),
    );
  });

  it("falls through to the bracket when the exact-30-day expiry cannot be solved", () => {
    const exact = { index: 30, sigma: 0.5, premium: null };
    expect(seriesUsedBy(atmCalls([lower, exact, upper]))).toEqual(["PETR4C20", "PETR4C40"]);
  });

  it("uses a solvable exact-30-day expiry alone even between solvable neighbours", () => {
    const exact = { index: 30, sigma: 0.3 };
    expect(seriesUsedBy(atmCalls([lower, exact, upper]))).toEqual(["PETR4C30"]);
  });

  it.each([
    { side: "lower", chain: [near, upper, { index: 50, sigma: 0.3 }] },
    { side: "upper", chain: [{ index: 10, sigma: 0.3 }, lower, next] },
  ])("is null when the $side side has no solvable expiry", ({ chain }) => {
    const result = indexOf(atmCalls(chain));
    expect(result.ok && result.value.impliedVolatility).toBeNull();
    expect(result.ok && result.value.notes).toContainEqual(
      expect.objectContaining({ code: "iv_index_not_bracketed" }),
    );
  });

  it("does not go past the nearest solvable expiry on either side", () => {
    const view = atmCalls([{ index: 10, sigma: 0.6 }, lower, upper, { index: 50, sigma: 0.7 }]);
    const broken: MarketView = {
      ...view,
      optionSeries: view.optionSeries.map((series) =>
        series.ticker === "PETR4C10" || series.ticker === "PETR4C50"
          ? { ...series, priceFactor: decimalString("-1") }
          : series,
      ),
    };
    expect(seriesUsedBy(broken)).toEqual(["PETR4C20", "PETR4C40"]);
  });

  it("skips an expiry struck far from the money for a farther one near it", () => {
    const offMoney = { index: 40, sigma: 0.8, strike: "90.00" };
    const farther = { index: 50, sigma: 0.4 };
    expect(seriesUsedBy(atmCalls([lower, offMoney, farther]))).toEqual(["PETR4C20", "PETR4C50"]);
  });

  it("is null when the only upper expiry is struck far from the money", () => {
    const offMoney = { index: 40, sigma: 0.8, strike: "90.00" };
    const result = indexOf(atmCalls([lower, offMoney]));
    expect(result.ok && result.value.impliedVolatility).toBeNull();
  });

  it("applies the same bound to the exact-30-day expiry", () => {
    const exact = { index: 30, sigma: 0.8, strike: "90.00" };
    expect(seriesUsedBy(atmCalls([lower, exact, upper]))).toEqual(["PETR4C20", "PETR4C40"]);
  });

  it.each([
    { dropped: "call", kept: "PETR4P40" },
    { dropped: "put", kept: "PETR4C40" },
  ] as const)("keeps the other side when the $dropped is struck far from the money", (side) => {
    const legs = (["call", "put"] as const).map((right) => ({
      index: 40,
      sigma: 0.8,
      right,
      ...(right === side.dropped ? { strike: "90.00" } : {}),
    }));
    expect(seriesUsedBy(atmCalls([lower, ...legs]))).toEqual(["PETR4C20", side.kept]);
  });

  it.each([
    { strike: "60.00", counted: true },
    { strike: "40.00", counted: true },
    { strike: "60.01", counted: false },
    { strike: "39.99", counted: false },
  ])("counts a strike of $strike against a forward of 50: $counted", ({ strike, counted }) => {
    const edge = { index: 40, sigma: 0.8, strike };
    expect(seriesUsedBy(atmCalls([lower, edge])).length > 0).toBe(counted);
  });

  it("measures the distance from the expiry's forward, not from the spot", () => {
    const view: MarketView = {
      ...atmCalls([lower, { index: 252, sigma: 0.4, strike: "65.00" }]),
      macro: [{ series: "cdi", date: "2023-12-29", asOf: at, annualRate: decimalString("0.15") }],
    };
    expect(seriesUsedBy(view)).toEqual(["PETR4C20", "PETR4C252K65.00"]);
  });

  it("does not bound how far in days a near-the-money expiry may be", () => {
    const farAway = { index: 270, sigma: 0.4 };
    expect(seriesUsedBy(atmCalls([lower, farAway]))).toEqual(["PETR4C20", "PETR4C270"]);
  });

  it("equals the index over the solvable expiries alone, and exists iff they cover 30 days", () => {
    const chains = fc.uniqueArray(
      fc.record({
        index: fc.integer({ min: 10, max: 59 }),
        sigma: fc.double({ min: 0.4, max: 0.8, noNaN: true }),
        priced: fc.boolean(),
        strikeCents: fc.oneof(
          fc.integer({ min: 4000, max: 6000 }),
          fc.integer({ min: 2500, max: 10000 }),
        ),
      }),
      { selector: (expiry) => expiry.index, maxLength: 8 },
    );
    fc.assert(
      fc.property(chains, (chain) => {
        const legOf = ({ index, sigma, priced, strikeCents }: (typeof chain)[number]): Leg => ({
          index,
          sigma,
          strike: (strikeCents / 100).toFixed(2),
          ...(priced ? {} : { premium: null }),
        });
        const solvable = chain.filter(
          (e) => e.priced && e.strikeCents >= 4000 && e.strikeCents <= 6000,
        );
        const result = indexOf(atmCalls(chain.map(legOf)));
        expect(result).toEqual(indexOf(atmCalls(solvable.map(legOf))));
        const covered =
          solvable.some((e) => e.index === 30) ||
          (solvable.some((e) => e.index < 30) && solvable.some((e) => e.index > 30));
        expect(result.ok && result.value.impliedVolatility !== null).toBe(covered);
      }),
      { numRuns: 500 },
    );
  });
});
