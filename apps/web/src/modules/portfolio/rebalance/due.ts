import type { RebalanceCalendar, SessionDate } from "@fetha/contracts";

import type { RebalanceTrigger } from "../schema";

const MONTHS_PER_PERIOD: Record<RebalanceCalendar, number> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

function periodOf(calendar: RebalanceCalendar, date: SessionDate): number {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1;
  const perYear = 12 / MONTHS_PER_PERIOD[calendar];
  return year * perYear + Math.floor(month / MONTHS_PER_PERIOD[calendar]);
}

// docs/adr/0093 "When a proposal is due": the calendar is checked once per period, on the first
// evaluation whose session falls in a period later than the last one checked, so a missed first
// session (a deadline skip, a failed job, late candles) is caught up on the next evaluation. A
// target never checked is due on its first evaluation.
export function isCalendarDue(
  calendar: RebalanceCalendar,
  session: SessionDate,
  lastChecked: SessionDate | null,
): boolean {
  return lastChecked === null || periodOf(calendar, lastChecked) < periodOf(calendar, session);
}

export interface RebalanceCheck {
  trigger: RebalanceTrigger;
  band: string;
}

// A due calendar rebalances any published drift (band "0", ADR-0086 step 1); a band policy is
// checked every other night.
export function rebalanceCheck(
  policy: { calendar: RebalanceCalendar | null; band: string | null },
  session: SessionDate,
  lastCalendarCheck: SessionDate | null,
): RebalanceCheck | null {
  if (policy.calendar && isCalendarDue(policy.calendar, session, lastCalendarCheck)) {
    return { trigger: "calendar", band: "0" };
  }
  return policy.band === null ? null : { trigger: "band", band: policy.band };
}
