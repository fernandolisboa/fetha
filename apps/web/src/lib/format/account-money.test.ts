import { describe, expect, it } from "vitest";
import { minorUnitsSchema } from "@fetha/contracts";
import type { AccountMoney } from "@fetha/engine";
import { formatAccountMoneyUSD } from "./account-money";

const usd = (minorUnits: number): AccountMoney => ({
  currency: "USD",
  minorUnits: minorUnitsSchema.parse(minorUnits),
});

describe("formatAccountMoneyUSD", () => {
  it("formats a positive amount with thousands separators", () => {
    expect(formatAccountMoneyUSD(usd(123456))).toBe("US$ 1.234,56");
  });

  it("formats a value under a thousand", () => {
    expect(formatAccountMoneyUSD(usd(4256))).toBe("US$ 42,56");
  });

  it("formats zero", () => {
    expect(formatAccountMoneyUSD(usd(0))).toBe("US$ 0,00");
  });

  it("formats a negative amount with the true minus sign (U+2212)", () => {
    expect(formatAccountMoneyUSD(usd(-81000))).toBe("−US$ 810,00");
  });

  it("throws for a non-USD currency", () => {
    expect(() =>
      formatAccountMoneyUSD({ currency: "GBP", minorUnits: minorUnitsSchema.parse(100) }),
    ).toThrow();
  });
});
