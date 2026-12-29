import { describe, expect, it } from "vitest";

import { formatDecimalInput, parseDecimalInput, usesDotAsDecimal } from "./decimal-input";

describe("parseDecimalInput", () => {
  it.each([
    ["0,2", "0.2"],
    ["0,50", "0.50"],
    ["0,0", "0.0"],
    ["12", "12"],
    ["1.234,5", "1234.5"],
    ["1.000", "1000"],
    ["-0,05", "-0.05"],
    ["−0,05", "-0.05"],
    [" 3,5 ", "3.5"],
  ])("reads %j as %j", (raw, value) => {
    expect(parseDecimalInput(raw)).toBe(value);
  });

  it.each(["", "-", "0,", ",5", "0.2", "0.200", "1,2,3", "1.00", "1e3", "a"])(
    "refuses %j",
    (raw) => {
      expect(parseDecimalInput(raw)).toBeNull();
    },
  );

  it("refuses more than 32 characters", () => {
    expect(parseDecimalInput(`0,${"1".repeat(30)}`)).toBe(`0.${"1".repeat(30)}`);
    expect(parseDecimalInput(`0,${"1".repeat(31)}`)).toBeNull();
  });
});

describe("formatDecimalInput", () => {
  it.each([
    ["0.5", "0,5"],
    ["-0.05", "-0,05"],
    ["14", "14"],
  ])("shows %j as %j", (value, text) => {
    expect(formatDecimalInput(value)).toBe(text);
    expect(parseDecimalInput(text)).toBe(value);
  });
});

describe("usesDotAsDecimal", () => {
  it("spots a dot typed where the comma goes", () => {
    expect(usesDotAsDecimal("0.2")).toBe(true);
    expect(usesDotAsDecimal("-0.05")).toBe(true);
    expect(usesDotAsDecimal("0,2")).toBe(false);
    expect(usesDotAsDecimal("1.000")).toBe(false);
    expect(usesDotAsDecimal("x")).toBe(false);
  });
});
