import Decimal from "decimal.js";
import type { ForexAccountCurrency } from "@fetha/contracts";
import { forexDefaults } from "../../api";

// Mirrors `@fetha/contracts`'s `forexAccountCurrencies` by value: the engine imports only
// types from contracts.
const forexAccountCurrencies = [
  "USD",
  "EUR",
  "GBP",
  "CHF",
  "CAD",
  "AUD",
  "NZD",
  "JPY",
  "BRL",
] as const satisfies readonly ForexAccountCurrency[];

export function isForexAccountCurrency(value: string): value is ForexAccountCurrency {
  return (forexAccountCurrencies as readonly string[]).includes(value);
}

export function baseCurrencyOf(pair: string): string {
  return pair.slice(0, 3);
}

export function quoteCurrencyOf(pair: string): string {
  return pair.slice(3, 6);
}

export function isForexPair(value: string): boolean {
  return /^[A-Z]{6}$/.test(value) && baseCurrencyOf(value) !== quoteCurrencyOf(value);
}

export function minorUnitExponent(currency: ForexAccountCurrency): 0 | 2 {
  switch (currency) {
    case "JPY":
      return 0;
    case "USD":
    case "EUR":
    case "GBP":
    case "CHF":
    case "CAD":
    case "AUD":
    case "NZD":
    case "BRL":
      return 2;
  }
}

export function defaultPipSizeOf(pair: string): Decimal {
  return new Decimal(
    quoteCurrencyOf(pair) === "JPY" ? forexDefaults.jpyQuotedPipSize : forexDefaults.pipSize,
  );
}

const majorCurrencies: readonly string[] = forexDefaults.majorCurrencies;

export function isMajorPair(pair: string): boolean {
  return (
    majorCurrencies.includes(baseCurrencyOf(pair)) &&
    majorCurrencies.includes(quoteCurrencyOf(pair))
  );
}

export function defaultLeverageOf(pair: string): Decimal {
  return new Decimal(
    isMajorPair(pair) ? forexDefaults.majorPairLeverage : forexDefaults.otherPairLeverage,
  );
}
