import { describe, expect, it } from "vitest";

import { parseCentavosInput } from "./parse-money";

describe("parseCentavosInput", () => {
  it("parses a pt-BR thousands-grouped amount as ten thousand reais, not ten", () => {
    expect(parseCentavosInput("10.000")).toBe(10_000_00);
  });

  it("parses a grouped amount with cents", () => {
    expect(parseCentavosInput("10.000,50")).toBe(10_000_50);
  });

  it("parses an ungrouped amount", () => {
    expect(parseCentavosInput("10000")).toBe(10_000_00);
  });

  it("parses a single cents digit", () => {
    expect(parseCentavosInput("100,5")).toBe(10_050);
  });

  it.each(["50.000", "50.000,00", "50000,00", "R$ 50.000,00", "R$\u00a050.000,00", "R$50000"])(
    "reads %j as fifty thousand reais",
    (raw) => {
      expect(parseCentavosInput(raw)).toBe(50_000_00);
    },
  );

  it.each(["50000.00", "R$ 50000.00", "R$", "50.000 R$", "R$ R$ 10", "-R$ 10", "US$ 10"])(
    "rejects %j",
    (raw) => {
      expect(parseCentavosInput(raw)).toBeNull();
    },
  );

  it("rejects a stray decimal point (ambiguous with a thousands separator)", () => {
    expect(parseCentavosInput("10.5")).toBeNull();
  });

  it("rejects more than two decimal digits", () => {
    expect(parseCentavosInput("100,999")).toBeNull();
  });

  it("rejects empty input", () => {
    expect(parseCentavosInput("")).toBeNull();
  });

  it("rejects non-numeric input", () => {
    expect(parseCentavosInput("abc")).toBeNull();
  });

  it("refuses more centavos than an integer holds exactly", () => {
    expect(parseCentavosInput("90.071.992.547.409,91")).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseCentavosInput("90.071.992.547.409,92")).toBeNull();
  });
});
