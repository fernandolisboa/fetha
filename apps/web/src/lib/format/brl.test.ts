import { centavosSchema, decimalStringSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";
import {
  formatBRL,
  formatCompactBRL,
  formatExchangeRateBRL,
  formatPriceBRL,
  parseBRLToCentavos,
  formatSignedBRL,
} from "./brl";

describe("formatBRL", () => {
  it("formats a positive amount with thousands separators", () => {
    expect(formatBRL(centavosSchema.parse(123456))).toBe("R$ 1.234,56");
  });

  it("formats a value under a thousand", () => {
    expect(formatBRL(centavosSchema.parse(4256))).toBe("R$ 42,56");
  });

  it("formats zero", () => {
    expect(formatBRL(centavosSchema.parse(0))).toBe("R$ 0,00");
  });

  it("formats negative zero without a minus sign", () => {
    expect(formatBRL(centavosSchema.parse(-0))).toBe("R$ 0,00");
  });

  it("formats a negative amount with the true minus sign (U+2212)", () => {
    expect(formatBRL(centavosSchema.parse(-123456))).toBe("−R$ 1.234,56");
  });

  it("pads single-digit centavos", () => {
    expect(formatBRL(centavosSchema.parse(105))).toBe("R$ 1,05");
  });
});

describe("formatPriceBRL", () => {
  it("formats a six-decimal candle price rounded to centavos", () => {
    expect(formatPriceBRL(decimalStringSchema.parse("10.750000"))).toBe("R$ 10,75");
  });

  it("rounds half up at the third decimal", () => {
    expect(formatPriceBRL(decimalStringSchema.parse("10.755"))).toBe("R$ 10,76");
  });

  it("formats a price with thousands separators", () => {
    expect(formatPriceBRL(decimalStringSchema.parse("1234.5"))).toBe("R$ 1.234,50");
  });
});

describe("formatExchangeRateBRL", () => {
  it("formats a PTAX rate with four decimals and the R$ prefix", () => {
    expect(formatExchangeRateBRL(decimalStringSchema.parse("4.98920000"))).toBe("R$ 4,9892");
  });

  it("groups thousands", () => {
    expect(formatExchangeRateBRL(decimalStringSchema.parse("1234.5"))).toBe("R$ 1.234,5000");
  });

  it("pads to four decimals", () => {
    expect(formatExchangeRateBRL(decimalStringSchema.parse("5.6"))).toBe("R$ 5,6000");
  });

  it("rounds half up at the fifth decimal", () => {
    expect(formatExchangeRateBRL(decimalStringSchema.parse("4.98925"))).toBe("R$ 4,9893");
    expect(formatExchangeRateBRL(decimalStringSchema.parse("4.98924"))).toBe("R$ 4,9892");
  });
});

describe("parseBRLToCentavos", () => {
  it("parses a thousands-separated amount", () => {
    expect(parseBRLToCentavos("1.234,56")).toBe(123456);
  });

  it("parses an amount without thousands separators", () => {
    expect(parseBRLToCentavos("50000,00")).toBe(5000000);
  });

  it("parses a whole amount without cents", () => {
    expect(parseBRLToCentavos("1234")).toBe(123400);
  });

  it("rejects zero", () => {
    expect(parseBRLToCentavos("0")).toBeNull();
  });

  it("rejects a negative amount", () => {
    expect(parseBRLToCentavos("-10,00")).toBeNull();
  });

  it("rejects an empty or non-numeric input", () => {
    expect(parseBRLToCentavos("")).toBeNull();
    expect(parseBRLToCentavos("abc")).toBeNull();
  });
});

describe("formatCompactBRL", () => {
  const compact = (centavos: number) => formatCompactBRL(centavosSchema.parse(centavos));

  it("writes billions with one decimal below a hundred", () => {
    expect(compact(12_340_000_000_00)).toBe("R$ 12,3 bi");
    expect(compact(1_234_000_000_000_00)).toBe("R$ 1.234 bi");
  });

  it("writes millions without decimals from a hundred on", () => {
    expect(compact(850_000_000_00)).toBe("R$ 850 mi");
    expect(compact(1_250_000_00)).toBe("R$ 1,3 mi");
    expect(compact(99_960_000_00)).toBe("R$ 100 mi");
  });

  it("writes thousands as mil and smaller amounts in whole reais", () => {
    expect(compact(45_600_00)).toBe("R$ 45,6 mil");
    expect(compact(850_49)).toBe("R$ 850");
    expect(compact(0)).toBe("R$ 0");
  });

  it("moves up a unit when rounding reaches the next one", () => {
    expect(compact(999_960_000_00)).toBe("R$ 1,0 bi");
    expect(compact(999_99)).toBe("R$ 1,0 mil");
  });

  it("puts the true minus sign before a negative amount", () => {
    expect(compact(-2_500_000_000_00)).toBe("−R$ 2,5 bi");
    expect(compact(-4_00)).toBe("−R$ 4");
  });

  it("picks the unit from the unrounded magnitude, not the rounded one", () => {
    expect(compact(950_000_00)).toBe("R$ 950 mil");
    expect(compact(999_400_000_00)).toBe("R$ 999 mi");
    expect(compact(99_950_000_00)).toBe("R$ 100 mi");
  });

  it("moves up a unit only when the rounded value reaches 1.000 of the current one", () => {
    expect(compact(999_500_000_00)).toBe("R$ 1,0 bi");
    expect(compact(999_99)).toBe("R$ 1,0 mil");
    expect(compact(999_00)).toBe("R$ 999");
  });

  it("keeps the sign across a unit promotion", () => {
    expect(compact(-950_000_00)).toBe("−R$ 950 mil");
    expect(compact(-999_99)).toBe("−R$ 1,0 mil");
    expect(compact(-999_00)).toBe("−R$ 999");
  });
});

describe("formatSignedBRL", () => {
  it.each([
    [123456, "+ R$ 1.234,56"],
    [-123456, "−R$ 1.234,56"],
    [0, "R$ 0,00"],
  ])("formats %s centavos as %s", (centavos, expected) => {
    expect(formatSignedBRL(centavos as never)).toBe(expected);
  });
});
