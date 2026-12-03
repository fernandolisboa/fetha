import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";

import type { Database } from "@/db/client";

import type { ParsedCashDistribution } from "../adapters/proventos/parser";
import type { CashDistributionKind } from "../schema";
import { cashDistributionIssuers, cashDistributions } from "../schema";

const ISSUER_BATCH_SIZE = 80;

// Seeds issuers newly seen in the universe with `last_fetched_at` unset so
// they sort first next run (docs/adr/0091): never overwrites an issuer
// already tracked.
export async function trackIssuers(db: Database, issuers: readonly string[]): Promise<void> {
  if (issuers.length === 0) {
    return;
  }
  await db
    .insert(cashDistributionIssuers)
    .values(issuers.map((issuer) => ({ issuer })))
    .onConflictDoNothing({ target: [cashDistributionIssuers.issuer] });
}

// Oldest-fetched first, never-fetched first of all (docs/adr/0091 "rotates
// instead of failing"), capped at 80 so a large universe spreads itself
// across runs.
export async function issuersDueForFetch(
  db: Database,
  universe: readonly string[],
): Promise<string[]> {
  if (universe.length === 0) {
    return [];
  }
  const rows = await db
    .select({ issuer: cashDistributionIssuers.issuer })
    .from(cashDistributionIssuers)
    .where(inArray(cashDistributionIssuers.issuer, [...universe]))
    .orderBy(
      sql`${cashDistributionIssuers.lastFetchedAt} is not null`,
      asc(cashDistributionIssuers.lastFetchedAt),
    )
    .limit(ISSUER_BATCH_SIZE);
  return rows.map((row) => row.issuer);
}

export async function markIssuerFetched(db: Database, issuer: string, at: Date): Promise<void> {
  await db
    .update(cashDistributionIssuers)
    .set({ lastFetchedAt: at })
    .where(eq(cashDistributionIssuers.issuer, issuer));
}

// Idempotent insert of one issuer's parsed rows (docs/adr/0091): a row
// already stored under its exact key inserts nothing; a dated row whose
// key was previously seen undated replaces that stale row in the same
// transaction.
export async function upsertCashDistributions(
  db: Database,
  rows: readonly ParsedCashDistribution[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }
  return db.transaction(async (tx) => {
    let inserted = 0;
    for (const row of rows) {
      if (row.paymentDate !== null) {
        await tx
          .delete(cashDistributions)
          .where(
            and(
              eq(cashDistributions.isin, row.isin),
              eq(cashDistributions.kind, row.kind),
              eq(cashDistributions.lastComSession, row.lastComSession),
              eq(cashDistributions.amountPerShare, row.amountPerShare),
              isNull(cashDistributions.paymentDate),
            ),
          );
      }
      const written = await tx
        .insert(cashDistributions)
        .values({
          ticker: row.ticker,
          isin: row.isin,
          kind: row.kind,
          amountPerShare: row.amountPerShare,
          lastComSession: row.lastComSession,
          paymentDate: row.paymentDate,
          approvedOn: row.approvedOn,
        })
        .onConflictDoNothing(
          row.paymentDate === null
            ? {
                target: [
                  cashDistributions.isin,
                  cashDistributions.kind,
                  cashDistributions.lastComSession,
                  cashDistributions.amountPerShare,
                ],
                where: sql`${cashDistributions.paymentDate} is null`,
              }
            : {
                target: [
                  cashDistributions.isin,
                  cashDistributions.kind,
                  cashDistributions.lastComSession,
                  cashDistributions.amountPerShare,
                  cashDistributions.paymentDate,
                ],
                where: sql`${cashDistributions.paymentDate} is not null`,
              },
        )
        .returning({ id: cashDistributions.id });
      inserted += written.length;
    }
    return inserted;
  });
}

export interface CashDistributionRecord {
  ticker: string;
  kind: CashDistributionKind;
  amountPerShare: string;
  lastComSession: string;
  paymentDate: string | null;
}

// Phase 2 reads this for paper-portfolio crediting and the Carteira panel
// (docs/adr/0091): every distribution ever seen for any of `tickers`, no
// ordering guarantee beyond grouping by ticker being unnecessary here.
export async function distributionsForTickers(
  db: Database,
  tickers: readonly string[],
): Promise<CashDistributionRecord[]> {
  if (tickers.length === 0) {
    return [];
  }
  return db
    .select({
      ticker: cashDistributions.ticker,
      kind: cashDistributions.kind,
      amountPerShare: cashDistributions.amountPerShare,
      lastComSession: cashDistributions.lastComSession,
      paymentDate: cashDistributions.paymentDate,
    })
    .from(cashDistributions)
    .where(inArray(cashDistributions.ticker, [...tickers]));
}
