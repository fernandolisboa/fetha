import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { mean, MIN_ANNUALIZED_SESSIONS, sampleStdev } from "./return-stats";

const decimals = (...values: string[]): Decimal[] => values.map((value) => new Decimal(value));

describe("return-stats (ADR-0041, shared by the B3 and forex metrics)", () => {
  it("annualises from 126 sessions, half a B3 year", () => {
    expect(MIN_ANNUALIZED_SESSIONS).toBe(126);
  });

  it("takes the arithmetic mean", () => {
    expect(mean(decimals("0.01", "-0.02", "0.04")).toString()).toBe("0.01");
  });

  it("takes the sample deviation, dividing by n - 1", () => {
    // Mean 5; squared deviations 9, 1, 1, 9 sum to 20; 20 / 3, square root.
    expect(sampleStdev(decimals("2", "4", "6", "8"))?.toString()).toBe(
      new Decimal(20).div(3).sqrt().toString(),
    );
  });

  it("has no sample deviation with fewer than two returns", () => {
    expect(sampleStdev(decimals("0.01"))).toBeNull();
    expect(sampleStdev([])).toBeNull();
  });

  it("gives a zero deviation for equal returns", () => {
    expect(sampleStdev(decimals("0", "0", "0"))?.isZero()).toBe(true);
  });
});
