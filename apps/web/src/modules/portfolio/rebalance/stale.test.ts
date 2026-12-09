import { describe, expect, it } from "vitest";
import { decimalStringSchema } from "@fetha/contracts";

import { outrunsLedger } from "./stale";

function trade(ticker: string, side: "buy" | "sell", quantity: number, price: string, costs = 0) {
  return {
    ticker,
    side,
    quantity,
    price: decimalStringSchema.parse(price),
    costsCentavos: costs,
  };
}

describe("outrunsLedger", () => {
  it("accepts trades the free shares and the cash still cover", () => {
    expect(
      outrunsLedger({
        fills: [trade("ITUB4", "sell", 100, "30.00", 50), trade("WEGE3", "buy", 50, "40.00", 50)],
        free: new Map([["ITUB4", 100]]),
        cash: 0,
      }),
    ).toBe(false);
  });

  it("refuses a sell beyond the free shares, summed per ticker across round lot and fractional", () => {
    expect(
      outrunsLedger({
        fills: [trade("ITUB4", "sell", 100, "30.00"), trade("ITUB4", "sell", 7, "30.00")],
        free: new Map([["ITUB4", 106]]),
        cash: 1_000_000,
      }),
    ).toBe(true);
    expect(
      outrunsLedger({
        fills: [trade("ITUB4", "sell", 1, "30.00")],
        free: new Map(),
        cash: 1_000_000,
      }),
    ).toBe(true);
  });

  it("refuses buys and their costs beyond the cash plus the sells' net proceeds", () => {
    const fills = [
      trade("ITUB4", "sell", 100, "30.00", 50),
      trade("WEGE3", "buy", 100, "40.00", 50),
    ];
    const free = new Map([["ITUB4", 100]]);
    expect(outrunsLedger({ fills, free, cash: 100_100 })).toBe(false);
    expect(outrunsLedger({ fills, free, cash: 100_099 })).toBe(true);
  });

  it("reads negative ledger cash as zero, as the proposal did", () => {
    expect(
      outrunsLedger({
        fills: [trade("ITUB4", "sell", 100, "30.00", 50)],
        free: new Map([["ITUB4", 100]]),
        cash: -500_000,
      }),
    ).toBe(false);
  });
});
