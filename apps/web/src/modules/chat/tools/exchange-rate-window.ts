import { Decimal } from "decimal.js";
import type { DecimalString, SessionDate } from "@fetha/contracts";

export const exchangeRatePeriods = [
  "month_to_date",
  "previous_month",
  "year_to_date",
  "last_20",
  "last_60",
  "last_120",
  "last_250",
] as const;
export type ExchangeRatePeriod = (typeof exchangeRatePeriods)[number];

export interface DatedRate {
  date: SessionDate;
  rate: DecimalString;
}

export interface ExchangeRateWindow {
  // The rates of the period, oldest first, never empty.
  rates: DatedRate[];
  startingPoint: DatedRate;
  startingPointIs: "before_period" | "first_of_period";
  last: DatedRate;
  highest: DatedRate;
  lowest: DatedRate;
}

export type CalendarPeriod = Extract<
  ExchangeRatePeriod,
  "month_to_date" | "previous_month" | "year_to_date"
>;

// Inclusive bounds as ISO dates, compared as text; "31" closes every month for that purpose.
export function calendarBounds(period: CalendarPeriod, today: SessionDate): [string, string] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const isoMonth = (y: number, m: number) => `${String(y)}-${String(m).padStart(2, "0")}`;
  switch (period) {
    case "month_to_date":
      return [`${isoMonth(year, month)}-01`, today];
    case "previous_month": {
      const previous = month === 1 ? isoMonth(year - 1, 12) : isoMonth(year, month - 1);
      return [`${previous}-01`, `${previous}-31`];
    }
    case "year_to_date":
      return [`${String(year)}-01-01`, today];
  }
}

// `series` is oldest first. Null when no rate falls in the period. On a tie the earliest rate is
// the highest or lowest one (docs/adr/0099 section 3).
export function exchangeRateWindow(
  series: readonly DatedRate[],
  period: ExchangeRatePeriod,
  today: SessionDate,
): ExchangeRateWindow | null {
  let rates: DatedRate[];
  let before: DatedRate | undefined;
  switch (period) {
    case "month_to_date":
    case "previous_month":
    case "year_to_date": {
      const [from, to] = calendarBounds(period, today);
      rates = series.filter(({ date }) => date >= from && date <= to);
      before = series.findLast(({ date }) => date < from);
      break;
    }
    case "last_20":
    case "last_60":
    case "last_120":
    case "last_250":
      rates = series.slice(-Number(period.slice("last_".length)));
      break;
  }
  const [first] = rates;
  const last = rates.at(-1);
  if (!first || !last) return null;
  const extreme = (beats: (rate: Decimal, best: DecimalString) => boolean) =>
    rates.reduce((best, point) => (beats(new Decimal(point.rate), best.rate) ? point : best));
  return {
    rates,
    startingPoint: before ?? first,
    startingPointIs: before ? "before_period" : "first_of_period",
    last,
    highest: extreme((rate, best) => rate.greaterThan(best)),
    lowest: extreme((rate, best) => rate.lessThan(best)),
  };
}
