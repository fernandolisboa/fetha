import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parsePtBrInteger, quantityInputSchema } from "./parse-integer";
import { formatQuantity } from "./quantity";

describe("parsePtBrInteger", () => {
  it.each([
    ["1000", 1000],
    ["1.000", 1000],
    [" 1.000 ", 1000],
    ["1.234.567", 1_234_567],
    ["100", 100],
    ["0", 0],
  ])("reads %j as %i", (raw, expected) => {
    expect(parsePtBrInteger(raw)).toBe(expected);
  });

  it.each([
    "1,5",
    "1.00",
    "1.0000",
    "0.100",
    "1,000",
    "",
    "   ",
    "-1",
    "+1",
    "1e3",
    " 1 000",
    "1000.000",
    "1.",
    ".100",
    "9007199254740993",
  ])("refuses %j", (raw) => {
    expect(parsePtBrInteger(raw)).toBeNull();
  });

  it("reads back both the plain and the grouped writing of any whole number", () => {
    fc.assert(
      fc.property(fc.nat({ max: Number.MAX_SAFE_INTEGER }), (value) => {
        expect(parsePtBrInteger(String(value))).toBe(value);
        expect(parsePtBrInteger(formatQuantity(value))).toBe(value);
      }),
    );
  });

  it("refuses anything with a comma", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (before, after) => {
        expect(parsePtBrInteger(`${before},${after}`)).toBeNull();
      }),
    );
  });
});

describe("quantityInputSchema", () => {
  it("reads a thousand written with its dot", () => {
    expect(quantityInputSchema.parse("1.000")).toBe(1000);
  });

  it.each(["0", "1,5", "1.000.001"])("refuses %j as a quantity", (raw) => {
    expect(quantityInputSchema.safeParse(raw).success).toBe(false);
  });

  it("refuses a number that did not come from a text field", () => {
    expect(quantityInputSchema.safeParse(100).success).toBe(false);
  });
});
