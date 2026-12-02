import { describe, expect, it } from "vitest";
import { centavosSchema, type RiskProfile } from "@fetha/contracts";

import { DEFAULT_RISK_PROFILE } from "./default-risk-profile";
import { riskProfileFor, startingCashFor } from "./portfolio-capital";

const profile: RiskProfile = {
  ...DEFAULT_RISK_PROFILE,
  declaredCapital: centavosSchema.parse(10_000_000),
};

describe("a portfolio's starting cash and risk profile (docs/adr/0083 items 4 and 5)", () => {
  it("reads the real portfolio's starting cash off the declared capital, zero without a profile", () => {
    expect(startingCashFor({ kind: "real", startingCashCentavos: null }, profile)).toBe(10_000_000);
    expect(startingCashFor({ kind: "real", startingCashCentavos: null }, null)).toBe(0);
  });

  it("reads a paper portfolio's starting cash off the portfolio itself, whatever the profile says", () => {
    const paper = { kind: "paper", startingCashCentavos: 5_000_000 } as const;
    expect(startingCashFor(paper, profile)).toBe(5_000_000);
    expect(startingCashFor(paper, null)).toBe(5_000_000);
  });

  it("keeps the real portfolio's risk profile as declared", () => {
    expect(riskProfileFor({ kind: "real", startingCashCentavos: null }, profile)).toBe(profile);
    expect(riskProfileFor({ kind: "real", startingCashCentavos: null }, null)).toBeNull();
  });

  it("reads the profile's limits as fractions of a paper portfolio's own starting cash", () => {
    const paper = { kind: "paper", startingCashCentavos: 5_000_000 } as const;
    expect(riskProfileFor(paper, profile)).toEqual({
      ...profile,
      declaredCapital: 5_000_000,
    });
    expect(riskProfileFor(paper, null)).toBeNull();
  });
});
