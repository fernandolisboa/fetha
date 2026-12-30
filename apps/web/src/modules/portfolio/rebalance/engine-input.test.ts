import { describe, expect, it } from "vitest";
import { decimalStringSchema, rebalanceTargetSchema } from "@fetha/contracts";

import { buildProposeRebalanceInput, centavoPrice, freeShares, roundLotOf } from "./engine-input";

const target = rebalanceTargetSchema.parse({
  assets: [
    { ticker: "ITUB4", weight: "0.5" },
    { ticker: "BOVA11", weight: "0.45" },
  ],
  cashWeight: "0.05",
  policy: {
    calendar: "annual",
    band: null,
    minimumTrade: 0,
    mode: "sell_and_buy",
    lots: "round_lot_and_fractional",
  },
});

const held = (
  ticker: string,
  quantity: number,
  extra: { assetClass?: "stock" | "option"; skipped?: boolean } = {},
) => ({
  ticker,
  assetClass: extra.assetClass ?? ("stock" as const),
  quantity,
  corporateActionNormalizationSkipped: extra.skipped ?? false,
});

const covering = (underlying: string, coveringShares: number | "unknown") => ({
  underlying,
  coveringShares,
});

describe("freeShares", () => {
  it("leaves out the shares a covered call locks, and every option", () => {
    const free = freeShares(
      [
        held("PETR4", 300),
        held("ITUB4", 200),
        held("PETRL400", -1, { assetClass: "option" }),
        held("VALE3", -100),
      ],
      [covering("PETR4", 100), covering("ITUB4", 0)],
    );
    expect([...free.entries()]).toEqual([
      ["PETR4", 200],
      ["ITUB4", 200],
    ]);
  });

  it("frees nothing when the locked stock covers the whole position", () => {
    expect(freeShares([held("PETR4", 100)], [covering("PETR4", 100)]).size).toBe(0);
  });

  it("frees nothing of a ticker with an operation whose cover is unknown", () => {
    const free = freeShares(
      [held("PETR4", 1000), held("ITUB4", 200)],
      [covering("PETR4", 0), covering("PETR4", "unknown")],
    );
    expect([...free.entries()]).toEqual([["ITUB4", 200]]);
  });

  it("frees nothing of a covered ticker whose position was not normalized", () => {
    const positions = [held("PETR4", 1000, { skipped: true })];
    expect(freeShares(positions, [covering("PETR4", 110)]).size).toBe(0);
    expect([...freeShares(positions, [covering("PETR4", 0)])]).toEqual([["PETR4", 1000]]);
  });
});

describe("roundLotOf", () => {
  it("gives a listed share 100 and anything else 1", () => {
    const shares = new Set(["ITUB4"]);
    expect(roundLotOf("ITUB4", shares)).toBe(100);
    expect(roundLotOf("BOVA11", shares)).toBe(1);
  });
});

describe("centavoPrice", () => {
  it("rounds half-up to the centavo", () => {
    expect(centavoPrice(decimalStringSchema.parse("1.234567"))).toBe("1.23");
    expect(centavoPrice(decimalStringSchema.parse("1.235"))).toBe("1.24");
    expect(centavoPrice(decimalStringSchema.parse("38.000000"))).toBe("38.00");
  });
});

describe("buildProposeRebalanceInput", () => {
  const prices = new Map([
    ["ITUB4", decimalStringSchema.parse("32.500000")],
    ["BOVA11", decimalStringSchema.parse("120.10")],
    ["WEGE3", decimalStringSchema.parse("41.20")],
  ]);

  it("passes every target ticker and every free holding, a holding outside the target at weight 0", () => {
    const built = buildProposeRebalanceInput({
      target,
      held: new Map([["WEGE3", 10]]),
      prices,
      shareTickers: new Set(["ITUB4", "WEGE3"]),
      cash: -500,
      band: "0",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.input.cash).toBe(0);
    expect(built.input.assets).toEqual([
      { ticker: "BOVA11", held: 0, price: "120.10", roundLot: 1, targetWeight: "0.45" },
      { ticker: "ITUB4", held: 0, price: "32.50", roundLot: 100, targetWeight: "0.5" },
      { ticker: "WEGE3", held: 10, price: "41.20", roundLot: 100, targetWeight: "0" },
    ]);
    expect(built.input.policy.band).toBe("0");
  });

  it("refuses a ticker without a price instead of guessing one", () => {
    const built = buildProposeRebalanceInput({
      target,
      held: new Map(),
      prices: new Map([["ITUB4", decimalStringSchema.parse("32.50")]]),
      shareTickers: new Set(),
      cash: 100,
      band: "0",
    });
    expect(built).toEqual({ ok: false, reason: "unpriced", ticker: "BOVA11" });
  });
});
