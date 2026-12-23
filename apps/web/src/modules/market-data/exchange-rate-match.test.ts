import { describe, expect, it } from "vitest";

import {
  exchangeRateHref,
  exchangeRatePairCode,
  isExchangeRatePair,
  matchExchangeRates,
} from "./exchange-rate-match";

describe("exchange rate pairs", () => {
  it.each(["USDBRL", "EURBRL"])("knows %s", (ticker) => {
    expect(isExchangeRatePair(ticker)).toBe(true);
  });

  it.each(["GBPBRL", "PETR4", "usdbrl", ""])("does not know %s", (ticker) => {
    expect(isExchangeRatePair(ticker)).toBe(false);
  });

  it("writes a pair as two currency codes", () => {
    expect(exchangeRatePairCode("USDBRL")).toBe("USD/BRL");
  });
});

describe("matchExchangeRates", () => {
  it("matches the pair code by prefix, case-insensitively", () => {
    expect(matchExchangeRates("usd")).toEqual([{ pair: "USDBRL" }]);
    expect(matchExchangeRates("USDBRL")).toEqual([{ pair: "USDBRL" }]);
    expect(matchExchangeRates("eur")).toEqual([{ pair: "EURBRL" }]);
  });

  it("matches the Portuguese alias, accent-insensitively", () => {
    expect(matchExchangeRates("dólar")).toEqual([{ pair: "USDBRL" }]);
    expect(matchExchangeRates("dolar")).toEqual([{ pair: "USDBRL" }]);
    expect(matchExchangeRates("DOLAR")).toEqual([{ pair: "USDBRL" }]);
    expect(matchExchangeRates("euro")).toEqual([{ pair: "EURBRL" }]);
  });

  it("matches a short alias prefix", () => {
    expect(matchExchangeRates("dol")).toEqual([{ pair: "USDBRL" }]);
  });

  it("returns nothing for an unrelated query", () => {
    expect(matchExchangeRates("PETR4")).toEqual([]);
  });

  it("returns nothing for an empty or blank query", () => {
    expect(matchExchangeRates("")).toEqual([]);
    expect(matchExchangeRates("   ")).toEqual([]);
  });

  it("never matches BRL alone (both pairs share it, neither is keyed on it)", () => {
    expect(matchExchangeRates("brl")).toEqual([]);
  });
});

describe("exchangeRateHref", () => {
  it("builds the /cambio/<pair> route", () => {
    expect(exchangeRateHref("USDBRL")).toBe("/cambio/USDBRL");
    expect(exchangeRateHref("EURBRL")).toBe("/cambio/EURBRL");
  });
});
