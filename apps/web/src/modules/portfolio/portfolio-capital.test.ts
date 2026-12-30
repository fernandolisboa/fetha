import { describe, expect, it } from "vitest";
import { centavosSchema, type RiskProfile } from "@fetha/contracts";

import { formatBRL } from "@/lib/format/brl";

import { DEFAULT_RISK_PROFILE } from "./default-risk-profile";
import {
  MAX_STARTING_CASH_CENTAVOS,
  parseDeclaredCapital,
  parseStartingCash,
  riskProfileFor,
  startingCashFor,
} from "./portfolio-capital";

const profile: RiskProfile = {
  ...DEFAULT_RISK_PROFILE,
  declaredCapital: centavosSchema.parse(10_000_000),
};

describe("a portfolio's starting cash and risk profile (docs/adr/0085 'Risk limits' and 'Starting cash')", () => {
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

describe('parseStartingCash (docs/adr/0085 "Starting cash")', () => {
  it("reads pt-BR reais as centavos up to R$ 1 bilhão", () => {
    expect(parseStartingCash("50.000,00")).toBe(5_000_000);
    expect(parseStartingCash("1.000.000.000,00")).toBe(MAX_STARTING_CASH_CENTAVOS);
    expect(formatBRL(centavosSchema.parse(MAX_STARTING_CASH_CENTAVOS))).toBe("R$ 1.000.000.000,00");
  });

  it("refuses zero, negatives, junk, a centavo above the cap and anything past a safe integer", () => {
    for (const raw of [
      "0",
      "0,00",
      "-1",
      "abc",
      "",
      "1.000.000.000,01",
      "90071992547409,93",
      "123456789012345678901",
      "999999999999999999999,99",
    ]) {
      expect(parseStartingCash(raw), raw).toBeNull();
    }
  });
});

describe("parseDeclaredCapital", () => {
  it("reads pt-BR reais, with or without the R$ the app prints", () => {
    expect(parseDeclaredCapital("50.000,00")).toBe(5_000_000);
    expect(parseDeclaredCapital("R$ 50.000,00")).toBe(5_000_000);
  });

  it("has no paper-portfolio cap", () => {
    expect(parseDeclaredCapital("2.000.000.000,00")).toBe(200_000_000_000);
  });

  it("refuses a decimal point, zero, negatives, junk and anything past a safe integer", () => {
    for (const raw of [
      "50000.00",
      "0",
      "0,00",
      "R$ 0,00",
      "-1",
      "abc",
      "",
      "90071992547409,93",
      "999999999999999999999,99",
    ]) {
      expect(parseDeclaredCapital(raw), raw).toBeNull();
    }
  });
});
