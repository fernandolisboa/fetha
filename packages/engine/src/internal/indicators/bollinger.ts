import Decimal from "decimal.js";
import { sma } from "./sma";

function band(
  closes: readonly Decimal[],
  length: number,
  deviations: Decimal,
  sign: 1 | -1,
): (Decimal | null)[] {
  const means = sma(closes, length);
  return means.map((mean, i) => {
    if (mean === null) return null;
    const variance = closes
      .slice(i - length + 1, i + 1)
      .reduce((acc, close) => acc.add(close.sub(mean).pow(2)), new Decimal(0))
      .div(length);
    const offset = deviations.mul(variance.sqrt());
    return sign === 1 ? mean.add(offset) : mean.sub(offset);
  });
}

export function bollingerUpper(
  closes: readonly Decimal[],
  length: number,
  deviations: Decimal,
): (Decimal | null)[] {
  return band(closes, length, deviations, 1);
}

export function bollingerLower(
  closes: readonly Decimal[],
  length: number,
  deviations: Decimal,
): (Decimal | null)[] {
  return band(closes, length, deviations, -1);
}
