import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import {
  formatForexMoney,
  formatForexPrice,
  formatPips,
  minorUnitsToInput,
  parseForexMoneyInput,
  parsePercentInput,
  parsePipsInput,
} from "./format";

const d = (value: string) => value as DecimalString;

describe("formatForexMoney", () => {
  it("formats an account's money in its own currency, from integer minor units", () => {
    expect(formatForexMoney(123456, "USD")).toBe("US$ 1.234,56");
    expect(formatForexMoney(-5000, "USD")).toBe("−US$ 50,00");
    expect(formatForexMoney(123456, "EUR")).toBe("€ 1.234,56");
    expect(formatForexMoney(1235, "JPY")).toBe("JP¥ 1.235");
    expect(formatForexMoney(27150, "BRL")).toBe("R$ 271,50");
  });

  it("keeps every digit of an amount past 2^53 / 100 without a float division", () => {
    expect(formatForexMoney(9007199254740991, "USD")).toBe("US$ 90.071.992.547.409,91");
  });
});

describe("formatForexPrice", () => {
  it("shows a price at the pipette scale with a decimal comma", () => {
    expect(formatForexPrice(d("1.08512"), d("0.0001"))).toBe("1,08512");
    expect(formatForexPrice(d("150.123"), d("0.01"))).toBe("150,123");
    expect(formatForexPrice(d("1.1"), d("0.0001"))).toBe("1,10000");
  });
});

describe("formatPips", () => {
  it("shows pips at one decimal, singular under two", () => {
    expect(formatPips(d("14.23"))).toBe("14,2 pips");
    expect(formatPips(d("1.4"))).toBe("1,4 pip");
    expect(formatPips(d("2"))).toBe("2,0 pips");
  });

  it("keeps one significant digit for a non-zero value under 0,05", () => {
    expect(formatPips(d("0.04"))).toBe("0,04 pip");
    expect(formatPips(d("0.0049"))).toBe("0,005 pip");
    expect(formatPips(d("-0.04"))).toBe("−0,04 pip");
    expect(formatPips(d("0"))).toBe("0,0 pip");
    expect(formatPips(d("0.05"))).toBe("0,1 pip");
  });
});

describe("parseForexMoneyInput", () => {
  it("reads a pt-BR amount into the currency's minor units", () => {
    expect(parseForexMoneyInput("10.000,00", "USD")).toBe(1000000);
    expect(parseForexMoneyInput("10000", "USD")).toBe(1000000);
    expect(parseForexMoneyInput("1234,5", "EUR")).toBe(123450);
    expect(parseForexMoneyInput("1.000.000", "JPY")).toBe(1000000);
  });

  it("refuses zero, negatives, more decimals than the currency has and garbage", () => {
    expect(parseForexMoneyInput("0", "USD")).toBeNull();
    expect(parseForexMoneyInput("-10", "USD")).toBeNull();
    expect(parseForexMoneyInput("10,001", "USD")).toBeNull();
    expect(parseForexMoneyInput("10,5", "JPY")).toBeNull();
    expect(parseForexMoneyInput("dez", "USD")).toBeNull();
    expect(parseForexMoneyInput("", "USD")).toBeNull();
  });

  it("refuses an amount past the safe integer range", () => {
    expect(parseForexMoneyInput("90071992547409920", "USD")).toBeNull();
  });
});

describe("minorUnitsToInput", () => {
  it("writes minor units back as a pt-BR input the parser reads", () => {
    expect(minorUnitsToInput(1000000, "USD")).toBe("10000,00");
    expect(minorUnitsToInput(1235, "JPY")).toBe("1235");
    expect(parseForexMoneyInput(minorUnitsToInput(123456, "EUR"), "EUR")).toBe(123456);
  });
});

describe("parsePipsInput", () => {
  it("reads a pt-BR pips value as a decimal string", () => {
    expect(parsePipsInput("1,4")).toBe("1.4");
    expect(parsePipsInput("0")).toBe("0");
    expect(parsePipsInput("12")).toBe("12");
  });

  it("refuses anything that is not a plain non-negative number", () => {
    expect(parsePipsInput("")).toBeNull();
    expect(parsePipsInput("-1")).toBeNull();
    expect(parsePipsInput("1,4 pip")).toBeNull();
  });
});

describe("parsePercentInput", () => {
  it("reads a pt-BR percent as a fraction, exactly", () => {
    expect(parsePercentInput("2")).toBe("0.02");
    expect(parsePercentInput("0,1")).toBe("0.001");
    expect(parsePercentInput("2,345")).toBe("0.02345");
  });

  it("refuses an empty or malformed percent", () => {
    expect(parsePercentInput("")).toBeNull();
    expect(parsePercentInput("2%")).toBeNull();
  });
});
