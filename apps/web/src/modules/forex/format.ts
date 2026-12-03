import { Decimal } from "decimal.js";
import type { DecimalString, ForexAccountCurrency } from "@fetha/contracts";

import { parsePtBrDecimal } from "@/lib/format/parse-decimal";

const MINUS_SIGN = "−";

function currencyFormat(currency: ForexAccountCurrency) {
  const format = new Intl.NumberFormat("pt-BR", { style: "currency", currency });
  const symbol = format.formatToParts(0).find((part) => part.type === "currency")?.value;
  return {
    symbol: symbol ?? currency,
    digits: format.resolvedOptions().maximumFractionDigits ?? 2,
  };
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

// Split as a string, never divided as a float: minor units up to 2^53 keep every digit.
export function formatForexMoney(minorUnits: number, currency: ForexAccountCurrency): string {
  const { symbol, digits } = currencyFormat(currency);
  const sign = minorUnits < 0 ? MINUS_SIGN : "";
  const absolute = String(Math.abs(minorUnits)).padStart(digits + 1, "0");
  const whole = groupThousands(absolute.slice(0, absolute.length - digits));
  const fraction = digits === 0 ? "" : `,${absolute.slice(absolute.length - digits)}`;
  return `${sign}${symbol} ${whole}${fraction}`;
}

export function currencyMinorDigits(currency: ForexAccountCurrency): number {
  return currencyFormat(currency).digits;
}

export function minorUnitsToInput(minorUnits: number, currency: ForexAccountCurrency): string {
  const { digits } = currencyFormat(currency);
  const absolute = String(minorUnits).padStart(digits + 1, "0");
  if (digits === 0) return absolute;
  return `${absolute.slice(0, absolute.length - digits)},${absolute.slice(absolute.length - digits)}`;
}

export function parseForexMoneyInput(raw: string, currency: ForexAccountCurrency): number | null {
  const { digits } = currencyFormat(currency);
  const value = parsePtBrDecimal(raw, Math.max(digits, 1));
  if (value === null || value.decimalPlaces() > digits) return null;
  const minor = value.times(new Decimal(10).pow(digits));
  if (minor.isZero() || minor.greaterThan(Number.MAX_SAFE_INTEGER)) return null;
  return minor.toNumber();
}

// The engine's price scale for a pair is the pipette, one decimal past the pip.
export function formatForexPrice(price: DecimalString, pipSize: DecimalString): string {
  const decimals = new Decimal(pipSize).decimalPlaces() + 1;
  return new Decimal(price).toFixed(decimals).replace(".", ",");
}

export function formatPips(pips: DecimalString): string {
  const value = new Decimal(pips);
  const abs = value.abs();
  const digits =
    abs.toDecimalPlaces(1).isZero() && !abs.isZero()
      ? abs.toSignificantDigits(1).toFixed()
      : abs.toFixed(1);
  const shown = digits.replace(".", ",");
  const sign = value.isNegative() && !abs.isZero() ? MINUS_SIGN : "";
  return `${sign}${shown} ${abs.lessThan(2) ? "pip" : "pips"}`;
}

const PLAIN_DECIMAL_DIGITS = 6;

export function parsePipsInput(raw: string): DecimalString | null {
  const value = parsePtBrDecimal(raw, PLAIN_DECIMAL_DIGITS);
  return value === null ? null : (value.toFixed() as DecimalString);
}

export function parsePercentInput(raw: string): DecimalString | null {
  const value = parsePtBrDecimal(raw, PLAIN_DECIMAL_DIGITS);
  return value === null ? null : (value.dividedBy(100).toFixed() as DecimalString);
}
