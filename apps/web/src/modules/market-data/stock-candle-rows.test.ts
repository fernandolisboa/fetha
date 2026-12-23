import { describe, expect, it } from "vitest";

import { cotahistRowSchema, type CotahistRow } from "./adapters/cotahist/schema";
import { stockCandleRows } from "./stock-candle-rows";

const PRICES = { open: "10.000000", high: "11.000000", low: "9.000000", close: "10.500000" };

function stock(ticker: string, prices: Partial<typeof PRICES> = {}): CotahistRow {
  return cotahistRowSchema.parse({
    kind: "stock",
    session: "2024-01-02",
    ticker,
    ...PRICES,
    ...prices,
    average: "10.000000",
    trades: 1,
    tradedQuantity: 100,
  });
}

const option = cotahistRowSchema.parse({
  kind: "option",
  session: "2024-01-02",
  ticker: "PETRA100",
  right: "call",
  strike: "10.000000",
  expiry: "2024-01-19",
  factor: "1",
  ...PRICES,
  average: "10.000000",
  trades: 1,
  tradedQuantity: 100,
});

function tickers(rows: CotahistRow[]): string[] {
  return stockCandleRows(rows).map((row) => row.ticker);
}

describe("stockCandleRows", () => {
  it("keeps the stock rows and drops the options", () => {
    expect(tickers([stock("PETR4"), option, stock("BOVA11")])).toEqual(["PETR4", "BOVA11"]);
  });

  it("drops a market index and the Small Cap index's exercise rows", () => {
    expect(tickers([stock("IBOV11"), stock("SMLL11"), stock("SMAL11")])).toEqual(["SMAL11"]);
  });

  it.each(["open", "high", "low", "close"] as const)(
    "drops a row whose %s is stored as zero",
    (field) => {
      expect(tickers([stock("AZUL14", { [field]: "0.000000" }), stock("PETR4")])).toEqual([
        "PETR4",
      ]);
    },
  );

  it("keeps a row at the smallest price six decimals can store", () => {
    expect(tickers([stock("AZUL14", { low: "0.000001" })])).toEqual(["AZUL14"]);
  });
});
