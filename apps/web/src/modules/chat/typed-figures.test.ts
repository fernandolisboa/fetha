import { decimalStringSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { writtenFigures } from "./typed-figures";

const price = (value: string) => decimalStringSchema.parse(value);

describe("writtenFigures", () => {
  it.each([
    ["PETR4 está a 38,20", "38.2"],
    ["PETR4 está a R$38,20.", "38.2"],
    ["está 38.2 agora", "38.2"],
    ["a opção a 1,15 e a ação a 38,20", "1.15"],
    ["a ação está a 1.234,5", "1234.5"],
    ["subiu para 40", "40"],
    ["1,15/1,20", "1.2"],
  ])("finds the value of a price written as %s", (question, value) => {
    expect(writtenFigures([question])(price(value))).toBe(true);
  });

  it.each([
    ["a figure nobody wrote", "Vale a pena sair?", "38.2"],
    ["another value", "PETR4 a 38,20", "38.21"],
    ["the figures inside a date", "comprei em 17/10/2026", "17"],
    ["the digits of a ticker", "e a PETRA40?", "40"],
  ])("refuses %s", (_name, question, value) => {
    expect(writtenFigures([question])(price(value))).toBe(false);
  });

  it.each([
    ["135.000", "135000", true],
    ["135.000", "135", false],
    ["38,20", "38.2", true],
    ["38.20", "38.2", true],
    ["1.234,56", "1234.56", true],
    ["1.234", "1.234", false],
  ])("reads %s as %s: %s", (written, value, expected) => {
    expect(writtenFigures([`a ação está a ${written}`])(price(value))).toBe(expected);
  });

  it("looks in every question it is given, and in nothing else", () => {
    const wrote = writtenFigures(["PETR4 a 38,20", "a opção a 1,15"]);
    expect([wrote(price("38.2")), wrote(price("1.15")), wrote(price("2"))]).toEqual([
      true,
      true,
      false,
    ]);
    expect(writtenFigures([])(price("38.2"))).toBe(false);
  });
});
