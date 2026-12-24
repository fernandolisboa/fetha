import { and, asc, desc, eq, lte, sql } from "drizzle-orm";
import {
  decimalStringSchema,
  sessionDateSchema,
  type DecimalString,
  type SessionDate,
} from "@fetha/contracts";

import type { Database } from "@/db/client";

import { exchangeRateContext, type ExchangeRateContextSeries } from "../schema";

export interface ExchangeRateContextPoint {
  series: ExchangeRateContextSeries;
  date: SessionDate;
  value: DecimalString;
}

// Counts only new and revised points: an unchanged one keeps its `recorded_at`.
export async function upsertExchangeRateContext(
  db: Database,
  points: readonly ExchangeRateContextPoint[],
): Promise<number> {
  if (points.length === 0) {
    return 0;
  }
  const written = await db
    .insert(exchangeRateContext)
    .values([...points])
    .onConflictDoUpdate({
      target: [exchangeRateContext.series, exchangeRateContext.date],
      set: { value: sql`excluded.value`, recordedAt: sql`now()` },
      setWhere: sql`${exchangeRateContext.value} is distinct from excluded.value`,
    })
    .returning({ date: exchangeRateContext.date });
  return written.length;
}

export async function realDollarIndex(
  db: Database,
): Promise<{ month: SessionDate; value: DecimalString }[]> {
  const rows = await db
    .select({ month: exchangeRateContext.date, value: exchangeRateContext.value })
    .from(exchangeRateContext)
    .where(eq(exchangeRateContext.series, "usd_real_index"))
    .orderBy(asc(exchangeRateContext.date));
  return rows.map((row) => ({
    month: sessionDateSchema.parse(row.month),
    value: decimalStringSchema.parse(row.value),
  }));
}

export async function latestUsOvernightRate(
  db: Database,
  onOrBefore: string,
): Promise<{ date: SessionDate; annualRate: DecimalString } | undefined> {
  const [row] = await db
    .select({ date: exchangeRateContext.date, value: exchangeRateContext.value })
    .from(exchangeRateContext)
    .where(
      and(
        eq(exchangeRateContext.series, "us_overnight_rate"),
        lte(exchangeRateContext.date, onOrBefore),
      ),
    )
    .orderBy(desc(exchangeRateContext.date))
    .limit(1);
  return row
    ? {
        date: sessionDateSchema.parse(row.date),
        annualRate: decimalStringSchema.parse(row.value),
      }
    : undefined;
}
