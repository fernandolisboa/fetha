import { describe, expect, it } from "vitest";
import {
  decimalStringSchema,
  instantSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";
import { engine, type MarketView } from "@fetha/engine";

import { emptyMarketView } from "./market-view";
import { seriesFactsOf } from "./series-facts";

const underlying = tickerSchema.parse("PETR4");
const ticker = tickerSchema.parse("PETRA432");
const at = instantSchema.parse("2026-10-20T21:00:00.000Z");
const session = sessionDateSchema.parse("2026-10-20");

function series(strike: string, asOf: string) {
  return {
    ticker,
    underlying,
    right: "call" as const,
    strike: decimalStringSchema.parse(strike),
    expiry: sessionDateSchema.parse("2027-01-15"),
    style: "american" as const,
    asOf: instantSchema.parse(asOf),
  };
}

const listed = series("43.44", "2026-09-01T21:00:00.000Z");
const lowered = series("41.19", "2026-10-01T21:00:00.000Z");
const later = series("39.00", "2026-11-01T21:00:00.000Z");
const legs = [{ leg: { role: "call", ticker } }];

function view(): MarketView {
  const price = decimalStringSchema.parse("40");
  return {
    ...emptyMarketView(),
    calendar: [
      {
        date: session,
        open: instantSchema.parse("2026-10-20T13:00:00.000Z"),
        close: at,
      },
      {
        date: sessionDateSchema.parse("2027-01-15"),
        open: instantSchema.parse("2027-01-15T13:00:00.000Z"),
        close: instantSchema.parse("2027-01-15T21:00:00.000Z"),
      },
    ],
    candles: [
      {
        ticker: underlying,
        timeframe: "D1",
        session,
        open: price,
        high: price,
        low: price,
        close: price,
        tradedQuantity: 1000,
        asOf: at,
      },
    ],
    optionSeries: [later, lowered, listed],
  };
}

describe("seriesFactsOf", () => {
  it("takes the latest row at the instant, ignoring rows after it", () => {
    expect(seriesFactsOf(legs, [later, lowered, listed], at).get(ticker)?.strike).toBe("41.19");
  });

  it("breaks a tie on the same instant by the lower strike, in any row order", () => {
    const twin = series("42.00", "2026-10-01T21:00:00.000Z");
    for (const rows of [
      [lowered, twin],
      [twin, lowered],
    ]) {
      expect(seriesFactsOf(legs, rows, at).get(ticker)?.strike).toBe("41.19");
    }
  });

  it("skips stock legs and tickers the view does not list", () => {
    expect(seriesFactsOf([{ leg: { role: "stock", ticker: underlying } }], [listed], at).size).toBe(
      0,
    );
    expect(seriesFactsOf(legs, [], at).size).toBe(0);
  });

  it.each([
    ["on different instants", [later, lowered, listed], 41.19],
    ["on the same instant", [series("42.00", lowered.asOf), lowered, listed], 41.19],
    ["on the same instant, the lower row first", [lowered, series("42.00", lowered.asOf)], 41.19],
  ])("names the strike at which the engine's payoff bends, rows %s", async (_, rows, expected) => {
    const market = { ...view(), optionSeries: rows };
    const priced = await engine.priceOperation({
      view: market,
      at,
      legs: [
        {
          role: "call",
          side: "buy",
          ticker,
          quantity: quantitySchema.parse(100),
          price: decimalStringSchema.parse("2.00"),
        },
      ],
    });
    if (!priced.ok) throw new Error(JSON.stringify(priced.error));
    const floor = Math.min(...priced.value.payoff.map((point) => point.pnl));
    const bend = priced.value.payoff.filter((point) => point.pnl === floor).at(-1);

    const strike = seriesFactsOf(legs, market.optionSeries, at).get(ticker)?.strike;
    expect(Number(bend?.underlying)).toBe(Number(strike));
    expect(Number(strike)).toBe(expected);
  });
});
