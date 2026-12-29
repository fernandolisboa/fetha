import { decimalStringSchema, type DecimalString, type SessionDate } from "@fetha/contracts";

import type { Database } from "@/db/client";

import { cdiRatesForSessions } from "./cdi-benchmark";
import { sessionsBetweenDates } from "./repositories/calendar-repository";
import { cdiPointsInRange } from "./repositories/macro-repository";

// `sessions` oldest first. The first one's rate is never accrued (cdiBenchmark), so nothing
// before it is read.
export async function cdiAnnualRatesForSessions(
  db: Database,
  sessions: readonly SessionDate[],
): Promise<(DecimalString | null)[]> {
  const [first] = sessions;
  const last = sessions.at(-1);
  if (first === undefined || last === undefined) return [];
  const [calendar, points] = await Promise.all([
    sessionsBetweenDates(db, first, last),
    cdiPointsInRange(db, first, last),
  ]);
  return cdiRatesForSessions(
    points.map((point) => ({
      series: "cdi" as const,
      date: point.date,
      asOf: point.asOf.toISOString(),
      annualRate: decimalStringSchema.parse(point.annualRate),
    })),
    calendar.map((session) => ({
      date: session.date,
      open: session.open.toISOString(),
      close: session.close.toISOString(),
    })),
    sessions,
  );
}
