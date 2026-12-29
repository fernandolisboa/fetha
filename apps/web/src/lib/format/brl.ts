import { Decimal } from "decimal.js";
import { centavosSchema, type Centavos, type DecimalString } from "@fetha/contracts";

import { formatMinorUnits, MINUS_SIGN } from "./minor-units";

export function formatBRL(centavos: Centavos): string {
  return formatMinorUnits("R$", centavos);
}

// A gain or credit carries "+ "; a loss already carries formatBRL's minus.
export function formatSignedBRL(value: Centavos): string {
  return value > 0 ? `+ ${formatBRL(value)}` : formatBRL(value);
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

type CompactUnit = (typeof COMPACT_UNITS)[number];

// `index` always comes from a bound already checked against COMPACT_UNITS.length, so the
// lookup can never miss; this is the one place that invariant is asserted.
function unitAt(index: number): CompactUnit {
  const unit: CompactUnit | undefined = COMPACT_UNITS[index];
  if (!unit) throw new Error(`formatCompactBRL: unit index ${String(index)} out of range`);
  return unit;
}

function roundWithinUnit(
  reais: Decimal,
  unit: CompactUnit,
): { rounded: Decimal; decimals: number } {
  const scaled = reais.div(unit.size);
  const decimals = scaled.toDecimalPlaces(1, Decimal.ROUND_HALF_UP).lessThan(100) ? 1 : 0;
  return { rounded: scaled.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP), decimals };
}

const SMALLEST_UNIT_INDEX = COMPACT_UNITS.length - 1;

// A large amount at a glance, for columns of company sizes and traded value: "R$ 12,3 bi",
// "R$ 850 mi". One decimal below a hundred units, none from there on. The unit is chosen from
// the unrounded magnitude (R$ 950 mil never reads as "R$ 1,0 mi"); it only moves to the next
// unit when rounding within the current one reaches 1.000 of it (R$ 999.500 does read "R$ 1,0
// mi", and so does a plain amount of R$ 999,99).
export function formatCompactBRL(centavos: Centavos): string {
  const reais = new Decimal(centavos).abs().div(100);
  const sign =
    centavos < 0 && !reais.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).isZero() ? MINUS_SIGN : "";

  let index = COMPACT_UNITS.findIndex((unit) => reais.greaterThanOrEqualTo(unit.size));
  if (index === -1) {
    const roundedPlain = reais.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    if (roundedPlain.lessThan(unitAt(SMALLEST_UNIT_INDEX).size)) {
      return `${sign}R$ ${groupedReais(roundedPlain, 0)}`;
    }
    index = SMALLEST_UNIT_INDEX;
  }

  for (;;) {
    const unit = unitAt(index);
    const { rounded, decimals } = roundWithinUnit(reais, unit);
    if (rounded.greaterThanOrEqualTo(1000) && index > 0) {
      index -= 1;
      continue;
    }
    return `${sign}R$ ${groupedReais(rounded, decimals)}${unit.suffix}`;
  }
}

// Instrument prices (a candle close, not a money amount) carry more decimal
// places than centavos can hold; rounding half up to the nearest centavo
// only at the display boundary keeps the underlying decimal-string data
// exact end to end (CLAUDE.md: prices as decimal.js, never JS `number`).
export function formatPriceBRL(price: DecimalString): string {
  const centavos = new Decimal(price).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return formatBRL(centavos.toNumber() as Centavos);
}

// For text on screen only: a line never breaks between the symbol and its number.
export function keepCurrencyTogether(text: string): string {
  return text.replaceAll("R$ ", "R$\u00a0");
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
