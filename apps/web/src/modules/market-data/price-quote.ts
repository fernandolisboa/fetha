import { decimalStringSchema, type DecimalString, type SessionDate } from "@fetha/contracts";
import { Decimal } from "decimal.js";

import { formatExchangeRateBRL, formatPriceBRL, keepCurrencyTogether } from "@/lib/format/brl";
import { formatPercent } from "@/lib/format/percent";

export type QuoteUnit = "brl" | "points" | "rate";

export interface Quote {
  session: SessionDate;
  price: string;
  change: { text: string; direction: "up" | "down" | "flat" } | null;
}

const MINUS_SIGN = "−";

function amount(value: Decimal, unit: QuoteUnit): string {
  const exact = decimalStringSchema.parse(value.toFixed(8));
  switch (unit) {
    case "brl":
      return keepCurrencyTogether(formatPriceBRL(exact));
    case "rate":
      return keepCurrencyTogether(formatExchangeRateBRL(exact));
    case "points":
      return new Intl.NumberFormat("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber());
  }
}

function changeFrom(previous: Decimal, last: Decimal, unit: QuoteUnit): Quote["change"] {
  const difference = last
    .minus(previous)
    .toDecimalPlaces(unit === "rate" ? 4 : 2, Decimal.ROUND_HALF_UP);
  if (difference.isZero()) {
    return { text: `${amount(new Decimal(0), unit)} (0%)`, direction: "flat" };
  }
  const up = difference.isPositive();
  const fraction: DecimalString = decimalStringSchema.parse(
    last.minus(previous).div(previous).abs().toFixed(6),
  );
  const sign = up ? "+" : MINUS_SIGN;
  return {
    text: `${sign}${amount(difference.abs(), unit)} (${sign}${formatPercent(fraction)})`,
    direction: up ? "up" : "down",
  };
}

export function priceQuote(
  points: readonly { session: SessionDate; price: DecimalString }[],
  unit: QuoteUnit,
): Quote | null {
  const last = points.at(-1);
  if (!last) return null;
  const previous = points.at(-2);
  return {
    session: last.session,
    price: amount(new Decimal(last.price), unit),
    change: previous
      ? changeFrom(new Decimal(previous.price), new Decimal(last.price), unit)
      : null,
  };
}
