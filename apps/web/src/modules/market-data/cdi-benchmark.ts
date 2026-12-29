import { Decimal } from "decimal.js";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import type { MacroPoint, TradingSession } from "@fetha/engine";

import { isAtOrBefore } from "@/lib/instant";

import { bankDaysWithoutSession } from "./adapters/anbima-calendar/parser";

// docs/adr/0092 "Benchmarks": CDI is quoted per bank day on a 252-day year.
const BANK_DAYS_PER_YEAR = 252;

// The rates accruing into `session` are those of every bank day from the session before up to it,
// which SGS publishes by `session`'s close. With one of them missing the line would be silently
// under-accrued, so none is returned.
export function cdiRatesInto(
  cdiPoints: readonly MacroPoint[],
  session: TradingSession,
  previous: TradingSession | undefined,
): DecimalString[] | null {
  if (!previous) return null;
  const points = cdiPoints.filter(
    (point) =>
      point.date >= previous.date &&
      point.date < session.date &&
      isAtOrBefore(point.asOf, session.close),
  );
  const dates = new Set<string>(points.map((point) => point.date));
  const required = [previous.date, ...bankDaysWithoutSession(previous.date, session.date)];
  if (!required.every((date) => dates.has(date))) return null;
  return points.map((point) => point.annualRate);
}

export function cdiRatesForSessions(
  cdiPoints: readonly MacroPoint[],
  calendar: readonly TradingSession[],
  sessions: readonly SessionDate[],
): (DecimalString[] | null)[] {
  const indexOf = new Map(calendar.map((session, index) => [session.date, index]));
  return sessions.map((date) => {
    const index = indexOf.get(date);
    const session = index === undefined ? undefined : calendar[index];
    if (index === undefined || !session) return null;
    return cdiRatesInto(cdiPoints, session, calendar[index - 1]);
  });
}

// `accruals[i]` holds the CDI annual rates (fractions) of the bank days that accrue into session
// i, or null when one of them is not visible at its close. The first session is the starting
// point, so its own entry never accrues.
export function cdiBenchmark(
  startEquity: number,
  accruals: readonly (readonly DecimalString[] | null)[],
): number[] | null {
  let value = new Decimal(startEquity);
  const values: number[] = [];
  for (const [index, rates] of accruals.entries()) {
    if (index > 0) {
      if (rates === null) return null;
      for (const rate of rates) {
        value = value.mul(new Decimal(1).add(rate).pow(new Decimal(1).div(BANK_DAYS_PER_YEAR)));
      }
    }
    values.push(value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
  }
  return values;
}
