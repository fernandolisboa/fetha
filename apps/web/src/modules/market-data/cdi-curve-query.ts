import type { DecimalString, SessionDate } from "@fetha/contracts";

import type { Database } from "@/db/client";

import { cdiRatesForSessions } from "./cdi-benchmark";
import { cdiPointsInRange } from "./market-view";
import { sessionsBetweenDates } from "./repositories/calendar-repository";

// `sessions` oldest first. The first one's rates are never accrued (cdiBenchmark), so nothing
// before it is read.
export async function cdiAnnualRatesForSessions(
  db: Database,
  sessions: readonly SessionDate[],
): Promise<(DecimalString[] | null)[]> {
  const [first] = sessions;
  const last = sessions.at(-1);
  if (first === undefined || last === undefined) return [];
  const [calendar, points] = await Promise.all([
    sessionsBetweenDates(db, first, last),
    cdiPointsInRange(db, first, last),
  ]);
  return cdiRatesForSessions(
    points,
    calendar.map((session) => ({
      date: session.date,
      open: session.open.toISOString(),
      close: session.close.toISOString(),
    })),
    sessions,
  );
}
