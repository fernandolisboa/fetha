import { describe, expect, it } from "vitest";

import {
  MAX_TARGET_ASSETS,
  rebalanceTargetSchema,
  rebalanceWeightSchema,
  storedRebalanceProposalSchema,
  weightFromMillionths,
  weightMillionths,
} from "./rebalance";

const policy = {
  calendar: "quarterly",
  band: null,
  minimumTrade: 10_000,
  mode: "sell_and_buy",
  lots: "round_lot_and_fractional",
} as const;

function target(overrides: Record<string, unknown> = {}) {
  return {
    assets: [
      { ticker: "ITUB4", weight: "0.3" },
      { ticker: "PETR4", weight: "0.35" },
      { ticker: "WEGE3", weight: "0.3" },
    ],
    cashWeight: "0.05",
    policy,
    ...overrides,
  };
}

describe("rebalanceWeightSchema", () => {
  it.each(["0", "1", "0.5", "0.123456", "1.000000", "0.000001"])("accepts %s", (weight) => {
    expect(rebalanceWeightSchema.safeParse(weight).success).toBe(true);
  });

  it.each(["1.000001", "0.1234567", "-0.1", "2", ".5", "0,5", "1e-6", " 0.5", ""])(
    "refuses %s",
    (weight) => {
      expect(rebalanceWeightSchema.safeParse(weight).success).toBe(false);
    },
  );
});

describe("weight millionths", () => {
  it("round-trips six-place weights exactly", () => {
    for (let millionths = 0; millionths <= 1_000_000; millionths += 997) {
      expect(weightMillionths(weightFromMillionths(millionths))).toBe(millionths);
    }
    expect(weightMillionths(weightFromMillionths(1_000_000))).toBe(1_000_000);
  });

  it("reads a short fraction as millionths", () => {
    expect(weightMillionths("0.05")).toBe(50_000);
    expect(weightMillionths("1")).toBe(1_000_000);
  });
});

describe("rebalanceTargetSchema", () => {
  it("accepts weights that sum to exactly 1", () => {
    expect(rebalanceTargetSchema.safeParse(target()).success).toBe(true);
  });

  it("refuses weights one millionth off", () => {
    expect(rebalanceTargetSchema.safeParse(target({ cashWeight: "0.050001" })).success).toBe(false);
    expect(rebalanceTargetSchema.safeParse(target({ cashWeight: "0.049999" })).success).toBe(false);
  });

  it("caps the number of assets", () => {
    const assets = Array.from({ length: MAX_TARGET_ASSETS + 1 }, (_, index) => ({
      ticker: `ABCD${String(index + 10)}`,
      weight: index === 0 ? "1" : "0",
    }));
    expect(rebalanceTargetSchema.safeParse(target({ assets, cashWeight: "0" })).success).toBe(
      false,
    );
    expect(
      rebalanceTargetSchema.safeParse(
        target({ assets: assets.slice(0, MAX_TARGET_ASSETS), cashWeight: "0" }),
      ).success,
    ).toBe(true);
  });

  it("refuses a repeated ticker, an overlong ticker and an empty asset list", () => {
    expect(
      rebalanceTargetSchema.safeParse(
        target({
          assets: [
            { ticker: "ITUB4", weight: "0.5" },
            { ticker: "ITUB4", weight: "0.45" },
          ],
        }),
      ).success,
    ).toBe(false);
    expect(
      rebalanceTargetSchema.safeParse(
        target({ assets: [{ ticker: "ABCDEFGHIJKLM", weight: "0.95" }] }),
      ).success,
    ).toBe(false);
    expect(rebalanceTargetSchema.safeParse(target({ assets: [], cashWeight: "1" })).success).toBe(
      false,
    );
  });

  it("needs a calendar or a positive band", () => {
    expect(
      rebalanceTargetSchema.safeParse(target({ policy: { ...policy, calendar: null } })).success,
    ).toBe(false);
    expect(
      rebalanceTargetSchema.safeParse(target({ policy: { ...policy, calendar: null, band: "0" } }))
        .success,
    ).toBe(false);
    expect(
      rebalanceTargetSchema.safeParse(
        target({ policy: { ...policy, calendar: null, band: "0.05" } }),
      ).success,
    ).toBe(true);
  });

  it("refuses a negative or fractional minimum trade", () => {
    expect(
      rebalanceTargetSchema.safeParse(target({ policy: { ...policy, minimumTrade: -1 } })).success,
    ).toBe(false);
    expect(
      rebalanceTargetSchema.safeParse(target({ policy: { ...policy, minimumTrade: 1.5 } })).success,
    ).toBe(false);
  });
});

describe("storedRebalanceProposalSchema", () => {
  it("keeps reading a stored proposal that gained a field", () => {
    const drift = {
      targetWeight: "0.5",
      weightBefore: "0.5",
      weightAfter: "0.5",
      driftBefore: "0",
      driftAfter: "0",
      outsideBand: false,
    };
    const parsed = storedRebalanceProposalSchema.safeParse({
      outsideBand: true,
      trades: [
        {
          ticker: "PETR4",
          side: "sell",
          market: "fractional",
          quantity: 43,
          price: "38.00",
          value: 163_400,
          costs: 299,
        },
      ],
      assets: [{ ...drift, ticker: "PETR4", heldBefore: 500, heldAfter: 457 }],
      cash: { ...drift, before: 100, after: 200 },
      valueBefore: 1,
      valueAfter: 1,
      costs: 299,
      provenance: { engineVersion: "0.21.0", pricingModel: "bsm_continuous_yield" },
      futureField: 1,
    });
    expect(parsed.success).toBe(true);
  });
});
