import { describe, expect, it } from "vitest";
import { rebalanceTargetSchema, weightMillionths } from "@fetha/contracts";

import { equalWeightTarget } from "./equal-weights";

describe("equalWeightTarget", () => {
  it("splits 1 in equal six-place weights and leaves the remainder in cash", () => {
    const target = equalWeightTarget(["ITUB4", "PETR4", "WEGE3"]);
    expect(target.assets.map((asset) => asset.weight)).toEqual([
      "0.333333",
      "0.333333",
      "0.333333",
    ]);
    expect(target.cashWeight).toBe("0.000001");
    expect(target.policy).toEqual({
      calendar: "annual",
      band: null,
      minimumTrade: 0,
      mode: "sell_and_buy",
      lots: "round_lot_and_fractional",
    });
  });

  it.each([1, 7, 20, 50])("always sums to exactly 1 for %i tickers", (count) => {
    const tickers = Array.from({ length: count }, (_, index) => `ABCD${String(index + 10)}`);
    const target = equalWeightTarget(tickers);
    expect(rebalanceTargetSchema.safeParse(target).success).toBe(true);
    const sum =
      target.assets.reduce((total, asset) => total + weightMillionths(asset.weight), 0) +
      weightMillionths(target.cashWeight);
    expect(sum).toBe(1_000_000);
  });
});
