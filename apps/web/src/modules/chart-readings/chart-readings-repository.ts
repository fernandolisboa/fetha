import type { ChartOutcome, ChartReadings } from "@fetha/engine";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";

import type { Database } from "@/db/client";

import { chartReadingOutcomes, chartReadings } from "./schema";

// Reference data written only by the nightly step (docs/adr/0096): no user scoping, and no entry
// point exposes these writers.
export async function seedReadings(
  db: Database,
  session: string,
  asOf: Date,
  tickers: readonly string[],
): Promise<void> {
  if (tickers.length === 0) return;
  await db
    .insert(chartReadings)
    .values(tickers.map((ticker) => ({ ticker, session, asOf })))
    .onConflictDoNothing();
}

export async function pendingTickers(db: Database, session: string): Promise<string[]> {
  const rows = await db
    .select({ ticker: chartReadings.ticker })
    .from(chartReadings)
    .where(and(eq(chartReadings.session, session), isNull(chartReadings.reading)))
    .orderBy(asc(chartReadings.ticker));
  return rows.map((row) => row.ticker);
}

export async function saveReading(
  db: Database,
  ticker: string,
  session: string,
  reading: ChartReadings,
): Promise<void> {
  await db
    .update(chartReadings)
    .set({ reading, computedAt: new Date() })
    .where(and(eq(chartReadings.ticker, ticker), eq(chartReadings.session, session)));
}

export async function deleteReadingsBefore(db: Database, session: string): Promise<void> {
  await db.delete(chartReadings).where(lt(chartReadings.session, session));
}

export async function newestChartSession(db: Database): Promise<string | null> {
  const [row] = await db
    .select({ session: chartReadings.session })
    .from(chartReadings)
    .where(isNotNull(chartReadings.reading))
    .orderBy(desc(chartReadings.session))
    .limit(1);
  return row?.session ?? null;
}

export async function readingsAt(
  db: Database,
  session: string,
  tickers: readonly string[],
): Promise<{ reading: ChartReadings; seededAt: Date }[]> {
  if (tickers.length === 0) return [];
  const rows = await db
    .select({ reading: chartReadings.reading, seededAt: chartReadings.seededAt })
    .from(chartReadings)
    .where(and(eq(chartReadings.session, session), inArray(chartReadings.ticker, [...tickers])))
    .orderBy(asc(chartReadings.ticker));
  return rows.flatMap(({ reading, seededAt }) => (reading ? [{ reading, seededAt }] : []));
}

export async function hasOutcomes(db: Database, session: string): Promise<boolean> {
  const [row] = await db
    .select({ session: chartReadingOutcomes.session })
    .from(chartReadingOutcomes)
    .where(eq(chartReadingOutcomes.session, session))
    .limit(1);
  return row !== undefined;
}

export async function saveOutcomes(
  db: Database,
  row: {
    session: string;
    asOf: Date;
    tickers: number;
    fromSession: string | null;
    toSession: string | null;
    outcomes: ChartOutcome[];
    engineVersion: string;
  },
): Promise<void> {
  await db.insert(chartReadingOutcomes).values(row).onConflictDoNothing();
}

export async function latestOutcomes(db: Database) {
  const [row] = await db
    .select()
    .from(chartReadingOutcomes)
    .orderBy(desc(chartReadingOutcomes.session))
    .limit(1);
  return row ?? null;
}
