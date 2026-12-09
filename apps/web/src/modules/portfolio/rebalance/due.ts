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

export function isFirstSessionOfPeriod(
  calendar: RebalanceCalendar,
  session: SessionDate,
  previousSession: SessionDate | null,
): boolean {
  return (
    previousSession === null || periodOf(calendar, previousSession) < periodOf(calendar, session)
  );
}

export interface RebalanceCheck {
  trigger: RebalanceTrigger;
  band: string;
}

// docs/adr/0093 "When a proposal is due": a calendar policy rebalances any published drift on the
// period's first session (band "0", ADR-0086 step 1); a band policy is checked every night.
export function rebalanceCheck(
  policy: { calendar: RebalanceCalendar | null; band: string | null },
  session: SessionDate,
  previousSession: SessionDate | null,
): RebalanceCheck | null {
  if (policy.calendar && isFirstSessionOfPeriod(policy.calendar, session, previousSession)) {
    return { trigger: "calendar", band: "0" };
  }
  return policy.band === null ? null : { trigger: "band", band: policy.band };
}
