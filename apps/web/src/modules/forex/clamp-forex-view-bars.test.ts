import { describe, expect, it } from "vitest";
import type { Candle, MarketView } from "@fetha/engine";
import type { DecimalString } from "@fetha/contracts";

import { clampForexViewBars } from "./clamp-forex-view-bars";

const decimal = (value: string): DecimalString => value as DecimalString;

const EMPTY_VIEW: Omit<MarketView, "candles"> = {
  calendar: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

function candle(ticker: string, index: number): Candle {
  return {
    ticker,
    timeframe: "D1",
    session: `2026-01-${String(index + 1).padStart(2, "0")}`,
    asOf: `2026-01-${String(index + 1).padStart(2, "0")}T22:00:00.000Z`,
    open: decimal("1"),
    high: decimal("1"),
    low: decimal("1"),
    close: decimal("1"),
    tradedQuantity: 0,
  };
}

describe("clampForexViewBars", () => {
  it("keeps the view unchanged when the pair's own series is within the cap", () => {
    const view: MarketView = {
      ...EMPTY_VIEW,
      candles: [candle("EURUSD", 0), candle("EURUSD", 1)],
    };
    expect(clampForexViewBars(view, "EURUSD", "D1", 5)).toEqual(view);
  });

  it("keeps only the newest bars of the pair's own series past the cap", () => {
    const view: MarketView = {
      ...EMPTY_VIEW,
      candles: [candle("EURUSD", 0), candle("EURUSD", 1), candle("EURUSD", 2)],
    };
    const clamped = clampForexViewBars(view, "EURUSD", "D1", 2);
    expect(clamped.candles.map((c) => c.asOf)).toEqual([
      "2026-01-02T22:00:00.000Z",
      "2026-01-03T22:00:00.000Z",
    ]);
  });

  it("never clamps a conversion candidate's own series", () => {
    const view: MarketView = {
      ...EMPTY_VIEW,
      candles: [candle("EURUSD", 0), candle("EURUSD", 1), candle("USDJPY", 0), candle("USDJPY", 1)],
    };
    const clamped = clampForexViewBars(view, "EURUSD", "D1", 1);
    expect(clamped.candles.filter((c) => c.ticker === "USDJPY")).toHaveLength(2);
    expect(clamped.candles.filter((c) => c.ticker === "EURUSD")).toHaveLength(1);
  });
});
