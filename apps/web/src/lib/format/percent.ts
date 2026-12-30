import { Decimal } from "decimal.js";
import { leftOpenUnitIntervalSchema, type DecimalString } from "@fetha/contracts";

const MINUS_SIGN = "−";

const percentFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const columnPercentFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// The engine expresses fractions (0.0208, not 2.08). The sign is read off the value *after*
// rounding to two decimals, so "-0.000001" never renders as a negative zero, and the minus is the
// true one (formatBRL's MINUS_SIGN), not Intl's hyphen-minus.
function percentText(fraction: DecimalString, formatter: Intl.NumberFormat, plus = ""): string {
  const decimal = new Decimal(fraction).times(100).toDecimalPlaces(2);
  const sign = decimal.isZero() ? "" : decimal.isNegative() ? MINUS_SIGN : plus;
  return `${sign}${formatter.format(decimal.abs().toNumber())}%`;
}

// DESIGN.md "Formatting (pt-BR)": at most two decimals in running text, "2,08%" or "28,4%".
export function formatPercent(fraction: DecimalString): string {
  return percentText(fraction, percentFormatter);
}

export function formatSignedPercent(fraction: DecimalString): string {
  return percentText(fraction, percentFormatter, "+");
}

// Always two decimals, so values in a column or one set of figures line up.
export function formatPercentColumn(fraction: DecimalString): string {
  return percentText(fraction, columnPercentFormatter);
}

export function formatSignedPercentColumn(fraction: DecimalString): string {
  return percentText(fraction, columnPercentFormatter, "+");
}

// Seeds an editable percent input from a stored fraction without the
// two-decimal rounding `formatPercent` applies for display, so re-opening
// the risk profile form never silently narrows a declared limit
// (0.02345 stored as "2%" would save back as 0.02, not 0.02345).
export function fractionToPercentInputValue(fraction: DecimalString): string {
  const percent = new Decimal(fraction).times(100).toFixed(6);
  return trimTrailingZeros(percent).replace(".", ",");
}

function trimTrailingZeros(decimal: string): string {
  if (!decimal.includes(".")) return decimal;
  const trimmed = decimal.replace(/0+$/, "").replace(/\.$/, "");
  return trimmed === "" ? "0" : trimmed;
}

// Parses a pt-BR percent input ("2" or "2,5") into the fraction
// `RiskProfile["limits"]` stores; null when it is not strictly between 0
// (exclusive) and 100 (inclusive), matching `leftOpenUnitIntervalSchema`.
export function parsePercentToFraction(input: string): DecimalString | null {
  const trimmed = input.trim().replace(",", ".");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;

  const fraction = value / 100;
  const normalized = trimTrailingZeros(fraction.toFixed(6));
  const result = leftOpenUnitIntervalSchema.safeParse(normalized);
  return result.success ? result.data : null;
}
