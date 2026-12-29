import { Decimal } from "decimal.js";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import type { MarketView, TradingSession } from "@fetha/engine";

import { isAtOrBefore } from "@/lib/instant";

// docs/adr/0092 "Benchmarks": CDI is quoted per business day on a 252-session year.
const SESSIONS_PER_YEAR = 252;

type MacroPoint = MarketView["macro"][number];

// The rate that accrues into `session` is the one dated the session before, which SGS publishes
// by `session`'s close. Any other visible point would carry a stale rate, so none is used.
export function cdiRateAt(
  macro: readonly MacroPoint[],
  session: TradingSession,
  previous: TradingSession | undefined,
): DecimalString | null {
  let latest: MacroPoint | null = null;
  for (const point of macro) {
    if (point.series !== "cdi" || point.date !== previous?.date) continue;
    if (!isAtOrBefore(point.asOf, session.close)) continue;
    if (latest === null || !isAtOrBefore(point.asOf, latest.asOf)) latest = point;
  }
  return latest?.annualRate ?? null;
}

export function cdiRatesForSessions(
  macro: readonly MacroPoint[],
  calendar: readonly TradingSession[],
  sessions: readonly SessionDate[],
): (DecimalString | null)[] {
  const byDate = new Map<string, MacroPoint[]>();
  for (const point of macro) {
    const list = byDate.get(point.date);
    if (list) list.push(point);
    else byDate.set(point.date, [point]);
  }
  const indexOf = new Map(calendar.map((session, index) => [session.date, index]));
  return sessions.map((date) => {
    const index = indexOf.get(date);
    if (index === undefined) return null;
    const session = calendar[index];
    const previous = calendar[index - 1];
    if (!session || !previous) return null;
    return cdiRateAt(byDate.get(previous.date) ?? [], session, previous);
  });
}

// `annualRates[i]` is the CDI annual rate (a fraction) visible at session i's close. The first
// session is the starting point, so its own rate never accrues.
export function cdiBenchmark(
  startEquity: number,
  annualRates: readonly (DecimalString | null)[],
): number[] | null {
  let value = new Decimal(startEquity);
  const values: number[] = [];
  for (const [index, rate] of annualRates.entries()) {
    if (index > 0) {
      if (rate === null) return null;
      value = value.mul(new Decimal(1).add(rate).pow(new Decimal(1).div(SESSIONS_PER_YEAR)));
    }
    values.push(value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
  }
  return values;
}
