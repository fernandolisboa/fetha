import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { accountMoneyOf, roundToMinorUnits, toMajorUnits } from "./money";

describe("account money (ADR-0088 sections 2 and 3)", () => {
  it("rounds once to the minor unit, half away from zero on both sides", () => {
    expect(roundToMinorUnits(new Decimal("10.005"), "USD")).toEqual(new Decimal(1001));
    expect(roundToMinorUnits(new Decimal("-10.005"), "USD")).toEqual(new Decimal(-1001));
    expect(roundToMinorUnits(new Decimal("10.0049"), "USD")).toEqual(new Decimal(1000));
  });

  it("counts yen in whole units", () => {
    expect(roundToMinorUnits(new Decimal("649.5"), "JPY")).toEqual(new Decimal(650));
    expect(toMajorUnits(650, "JPY")).toEqual(new Decimal(650));
    expect(toMajorUnits(1001, "USD")).toEqual(new Decimal("10.01"));
  });

  it("tags an integer amount with its currency", () => {
    expect(accountMoneyOf(new Decimal(-2233), "CAD", "size", "risk")).toEqual({
      ok: true,
      value: { currency: "CAD", minorUnits: -2233 },
    });
  });

  it("canonicalizes a rounded negative zero to zero", () => {
    const result = accountMoneyOf(
      roundToMinorUnits(new Decimal("-0.001"), "USD"),
      "USD",
      "size",
      "risk",
    );
    expect(result.ok && Object.is(result.value.minorUnits, 0)).toBe(true);
  });

  // ADR-0013's #344 addendum: an amount past a safe integer is returned, never thrown.
  it("returns invalid_input at the given path, naming the figure, for an amount beyond a safe integer", () => {
    expect(accountMoneyOf(new Decimal(2).pow(53), "USD", "operations[0]", "notional")).toEqual({
      ok: false,
      error: {
        code: "invalid_input",
        path: "operations[0]",
        message: "notional exceeds a safe integer of minor units",
      },
    });
  });
});
