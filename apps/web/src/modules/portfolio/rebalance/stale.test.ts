import { describe, expect, it } from "vitest";
import { centavosSchema, quantitySchema, tickerSchema } from "@fetha/contracts";

import { outrunsLedger } from "./stale";

function trade(ticker: string, side: "buy" | "sell", quantity: number, value: number, costs = 0) {
  return {
    ticker: tickerSchema.parse(ticker),
    side,
    quantity: quantitySchema.parse(quantity),
    value: centavosSchema.parse(value),
    costs: centavosSchema.parse(costs),
  };
}

describe("outrunsLedger", () => {
  it("accepts trades the free shares and the cash still cover", () => {
    expect(
      outrunsLedger({
        trades: [trade("ITUB4", "sell", 100, 300_000, 50), trade("WEGE3", "buy", 50, 200_000, 50)],
        free: new Map([["ITUB4", 100]]),
        cash: 0,
      }),
    ).toBe(false);
  });

  it("refuses a sell beyond the free shares, summed per ticker across round lot and fractional", () => {
    expect(
      outrunsLedger({
        trades: [trade("ITUB4", "sell", 100, 300_000), trade("ITUB4", "sell", 7, 21_000)],
        free: new Map([["ITUB4", 106]]),
        cash: 1_000_000,
      }),
    ).toBe(true);
    expect(
      outrunsLedger({
        trades: [trade("ITUB4", "sell", 1, 3_000)],
        free: new Map(),
        cash: 1_000_000,
      }),
    ).toBe(true);
  });

  it("refuses buys and their costs beyond the cash plus the sells' net proceeds, at the proposal's own values", () => {
    const trades = [
      trade("ITUB4", "sell", 100, 300_000, 50),
      trade("WEGE3", "buy", 100, 400_000, 50),
    ];
    const free = new Map([["ITUB4", 100]]);
    expect(outrunsLedger({ trades, free, cash: 100_100 })).toBe(false);
    expect(outrunsLedger({ trades, free, cash: 100_099 })).toBe(true);
  });

  it("reads negative ledger cash as zero, as the proposal did", () => {
    expect(
      outrunsLedger({
        trades: [trade("ITUB4", "sell", 100, 300_000, 50)],
        free: new Map([["ITUB4", 100]]),
        cash: -500_000,
      }),
    ).toBe(false);
  });
});
