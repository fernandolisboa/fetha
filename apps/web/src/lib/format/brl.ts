import { Decimal } from "decimal.js";
import { centavosSchema, type Centavos, type DecimalString } from "@fetha/contracts";

import { formatMinorUnits, MINUS_SIGN } from "./minor-units";

export function formatBRL(centavos: Centavos): string {
  return formatMinorUnits("R$", centavos);
}

const COMPACT_UNITS = [
  { size: new Decimal(1e9), suffix: " bi" },
  { size: new Decimal(1e6), suffix: " mi" },
  { size: new Decimal(1e3), suffix: " mil" },
] as const;

function groupedReais(value: Decimal, decimals: number): string {
  return new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value.toNumber());
}

// A large amount at a glance, for columns of company sizes and traded value: "R$ 12,3 bi",
// "R$ 850 mi". One decimal below a hundred units, none from there on.
export function formatCompactBRL(centavos: Centavos): string {
  const reais = new Decimal(centavos).abs().div(100);
  const sign =
    centavos < 0 && !reais.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).isZero() ? MINUS_SIGN : "";
  for (const unit of COMPACT_UNITS) {
    const scaled = reais.div(unit.size);
    const decimals = scaled.toDecimalPlaces(1, Decimal.ROUND_HALF_UP).lessThan(100) ? 1 : 0;
    const rounded = scaled.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
    if (rounded.greaterThanOrEqualTo(1)) {
      return `${sign}R$ ${groupedReais(rounded, decimals)}${unit.suffix}`;
    }
  }
  return `${sign}R$ ${groupedReais(reais.toDecimalPlaces(0, Decimal.ROUND_HALF_UP), 0)}`;
}

// Instrument prices (a candle close, not a money amount) carry more decimal
// places than centavos can hold; rounding half up to the nearest centavo
// only at the display boundary keeps the underlying decimal-string data
// exact end to end (CLAUDE.md: prices as decimal.js, never JS `number`).
export function formatPriceBRL(price: DecimalString): string {
  const centavos = new Decimal(price).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return formatBRL(centavos.toNumber() as Centavos);
}

// A PTAX exchange rate (docs/adr/0061): four decimals, pt-BR grouping, the
// same "R$" prefix formatBRL/formatPriceBRL use, but never rounded down to
// centavos — a rate's own precision is the point, unlike a money amount.
export function formatExchangeRateBRL(rate: DecimalString): string {
  const decimal = new Decimal(rate);
  const formatter = new Intl.NumberFormat("pt-BR", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });
  return `R$ ${formatter.format(decimal.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber())}`;
}

// Parses a pt-BR money input ("1.234,56" or "1234,56" or "1234") into
// centavos; returns null for anything that is not a positive amount, since
// the only caller (declared capital) never accepts zero or negative money.
// Decimal, not floating-point multiplication (ADR-0001: never JS `number`
// for money), so an input on the edge of a centavo never rounds wrong.
export function parseBRLToCentavos(input: string): Centavos | null {
  const trimmed = input.trim().replace(/\./g, "").replace(",", ".");
  if (trimmed === "" || !/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const value = new Decimal(trimmed);
  if (value.isZero() || value.isNegative()) return null;
  const centavos = value.times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const result = centavosSchema.safeParse(centavos.toNumber());
  return result.success ? result.data : null;
}
