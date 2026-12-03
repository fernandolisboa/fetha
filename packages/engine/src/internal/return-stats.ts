import Decimal from "decimal.js";

export const MIN_ANNUALIZED_SESSIONS = 126;

// Only called where a length check already guards against division by zero (sampleStdev's own
// length >= 2 guard, and the sharpe ternary that only evaluates this once stdev is non-null).
export function mean(values: readonly Decimal[]): Decimal {
  return values.reduce((acc, v) => acc.add(v), new Decimal(0)).div(values.length);
}

export function sampleStdev(values: readonly Decimal[]): Decimal | null {
  if (values.length < 2) return null;
  const m = mean(values);
  const variance = values
    .reduce((acc, v) => acc.add(v.sub(m).pow(2)), new Decimal(0))
    .div(values.length - 1);
  return variance.sqrt();
}
