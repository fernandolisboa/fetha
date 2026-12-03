import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  baseCurrencyOf,
  defaultLeverageOf,
  defaultPipSizeOf,
  isForexAccountCurrency,
  isForexPair,
  isMajorPair,
  minorUnitExponent,
  quoteCurrencyOf,
} from "./currency";

describe("forex currency facts (ADR-0088 sections 2 and 6)", () => {
  it("splits a pair into base then quote", () => {
    expect(baseCurrencyOf("EURUSD")).toBe("EUR");
    expect(quoteCurrencyOf("EURUSD")).toBe("USD");
  });

  it("accepts six uppercase letters with two different currencies only", () => {
    expect(isForexPair("EURUSD")).toBe(true);
    expect(isForexPair("USDUSD")).toBe(false);
    expect(isForexPair("EURUS")).toBe(false);
    expect(isForexPair("eurusd")).toBe(false);
  });

  it("knows the nine account currencies and nothing else", () => {
    expect(isForexAccountCurrency("GBP")).toBe(true);
    expect(isForexAccountCurrency("BRL")).toBe(true);
    expect(isForexAccountCurrency("SEK")).toBe(false);
  });

  it("counts yen in whole units and every other account currency in hundredths", () => {
    expect(minorUnitExponent("JPY")).toBe(0);
    for (const currency of ["USD", "EUR", "GBP", "CHF", "CAD", "AUD", "NZD", "BRL"] as const) {
      expect(minorUnitExponent(currency)).toBe(2);
    }
  });

  // OANDA, "What is a pip": 0.01 for yen-quoted pairs, 0.0001 otherwise.
  it("defaults the pip to 0.01 when the quote currency is JPY and to 0.0001 otherwise", () => {
    expect(defaultPipSizeOf("USDJPY")).toEqual(new Decimal("0.01"));
    expect(defaultPipSizeOf("JPYUSD")).toEqual(new Decimal("0.0001"));
    expect(defaultPipSizeOf("EURUSD")).toEqual(new Decimal("0.0001"));
  });

  // ESMA71-98-128 with the FCA glossary's list of major currencies: AUD and NZD are not majors.
  it("treats a pair as major only when both currencies are majors, and caps leverage accordingly", () => {
    expect(isMajorPair("EURUSD")).toBe(true);
    expect(isMajorPair("USDJPY")).toBe(true);
    expect(isMajorPair("AUDUSD")).toBe(false);
    expect(isMajorPair("EURNZD")).toBe(false);
    expect(defaultLeverageOf("EURGBP")).toEqual(new Decimal(30));
    expect(defaultLeverageOf("AUDUSD")).toEqual(new Decimal(20));
  });
});
