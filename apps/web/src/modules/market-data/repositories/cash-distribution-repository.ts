import { and, asc, eq, inArray, isNull, lt, notInArray, or, sql } from "drizzle-orm";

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

// The issuers not fetched since `since`, never-fetched first and then oldest first, at most 80 of
// them so a large universe spreads itself across runs; `more` says some were left out
// (docs/adr/0091).
export async function issuersDueForFetch(
  db: Database,
  universe: readonly string[],
  since: Date,
): Promise<{ issuers: string[]; more: boolean }> {
  if (universe.length === 0) {
    return { issuers: [], more: false };
  }
  const rows = await db
    .select({ issuer: cashDistributionIssuers.issuer })
    .from(cashDistributionIssuers)
    .where(
      and(
        inArray(cashDistributionIssuers.issuer, [...universe]),
        or(
          isNull(cashDistributionIssuers.lastFetchedAt),
          lt(cashDistributionIssuers.lastFetchedAt, since),
        ),
      ),
    )
    .orderBy(
      sql`${cashDistributionIssuers.lastFetchedAt} is not null`,
      asc(cashDistributionIssuers.lastFetchedAt),
    )
    .limit(ISSUER_BATCH_SIZE + 1);
  return {
    issuers: rows.slice(0, ISSUER_BATCH_SIZE).map((row) => row.issuer),
    more: rows.length > ISSUER_BATCH_SIZE,
  };
}

export async function markIssuerFetched(db: Database, issuer: string, at: Date): Promise<void> {
  await db
    .update(cashDistributionIssuers)
    .set({ lastFetchedAt: at })
    .where(eq(cashDistributionIssuers.issuer, issuer));
}

// LGPD minimization (docs/adr/0091): an issuer no longer in the current universe (nobody follows
// or holds any of its tickers any more) is dropped from tracking rather than kept forever. Only
// ever called once the universe for this run computed successfully, and never with an empty
// universe (`runProventos` guards that): an upstream failure that degrades the candidate ticker
// list to empty (docs/adr/0091, `run-nightly-job.ts`) must never be read as "nobody follows or
// holds anything any more" and wipe every tracked issuer.
export async function pruneIssuers(db: Database, universe: readonly string[]): Promise<void> {
  if (universe.length === 0) {
    return;
  }
  await db
    .delete(cashDistributionIssuers)
    .where(notInArray(cashDistributionIssuers.issuer, [...universe]));
}

// Idempotent insert of one issuer's parsed rows (docs/adr/0091). The identity is
// (isin, kind, last_com_session, payment_date, approved_on) — amount is deliberately not part of
// it: a restated amount for the same announcement replaces the stored one instead of duplicating
// the row (`setWhere` skips the update, so the row count stays 0, when the amount did not
// actually change). An undated announcement shares the same identity minus `payment_date`; once
// the dated one for the same (isin, kind, last_com_session, approved_on) lands, the stale undated
// row is deleted in the same transaction.
export async function upsertCashDistributions(
  db: Database,
  rows: readonly ParsedCashDistribution[],
): Promise<number> {
  if (rows.length === 0) {
    return 0;
  }
  return db.transaction(async (tx) => {
    let written = 0;
    for (const row of rows) {
      if (row.paymentDate !== null) {
        await tx
          .delete(cashDistributions)
          .where(
            and(
              eq(cashDistributions.isin, row.isin),
              eq(cashDistributions.kind, row.kind),
              eq(cashDistributions.lastComSession, row.lastComSession),
              eq(cashDistributions.approvedOn, row.approvedOn),
              isNull(cashDistributions.paymentDate),
            ),
          );
      }
      const result = await tx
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
        .onConflictDoUpdate(
          row.paymentDate === null
            ? {
                target: [
                  cashDistributions.isin,
                  cashDistributions.kind,
                  cashDistributions.lastComSession,
                  cashDistributions.approvedOn,
                ],
                targetWhere: sql`${cashDistributions.paymentDate} is null`,
                set: { amountPerShare: sql`excluded.amount_per_share` },
                setWhere: sql`${cashDistributions.amountPerShare} is distinct from excluded.amount_per_share`,
              }
            : {
                target: [
                  cashDistributions.isin,
                  cashDistributions.kind,
                  cashDistributions.lastComSession,
                  cashDistributions.paymentDate,
                  cashDistributions.approvedOn,
                ],
                targetWhere: sql`${cashDistributions.paymentDate} is not null`,
                set: { amountPerShare: sql`excluded.amount_per_share` },
                setWhere: sql`${cashDistributions.amountPerShare} is distinct from excluded.amount_per_share`,
              },
        )
        .returning({ id: cashDistributions.id });
      written += result.length;
    }
    return written;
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
