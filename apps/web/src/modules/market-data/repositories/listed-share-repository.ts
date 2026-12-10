import { asc, inArray, max, sql } from "drizzle-orm";

import type { Database, Transaction } from "@/db/client";
import { listedShares } from "../schema";

import type { ListedShare } from "../adapters/b3-instruments/schema";

const CHUNK_SIZE = 500;

// A count is replaced only by one from the same or a newer session, so a
// registry read again for an older session never rolls a ticker back; a
// ticker a newer registry omits keeps its last count (docs/adr/0087).
// Returns how many rows were inserted or replaced.
export async function upsertListedShares(
  db: Database | Transaction,
  shares: readonly ListedShare[],
): Promise<number> {
  const byTicker = new Map(shares.map((share) => [share.ticker, share]));
  const rows = [...byTicker.values()].sort((a, b) => a.ticker.localeCompare(b.ticker));
  let written = 0;
  for (let start = 0; start < rows.length; start += CHUNK_SIZE) {
    const batch = await db
      .insert(listedShares)
      .values(rows.slice(start, start + CHUNK_SIZE))
      .onConflictDoUpdate({
        target: listedShares.ticker,
        set: {
          shareClass: sql`excluded.share_class`,
          shares: sql`excluded.shares`,
          session: sql`excluded.session`,
        },
        setWhere: sql`${listedShares.session} <= excluded.session`,
      })
      .returning({ ticker: listedShares.ticker });
    written += batch.length;
  }
  return written;
}

export async function hasListedShares(db: Database): Promise<boolean> {
  const [row] = await db.select({ ticker: listedShares.ticker }).from(listedShares).limit(1);
  return row !== undefined;
}

export async function allListedShares(db: Database): Promise<ListedShare[]> {
  return db.select().from(listedShares).orderBy(asc(listedShares.ticker));
}

export async function newestListedShareSession(db: Database): Promise<string | null> {
  const [row] = await db.select({ session: max(listedShares.session) }).from(listedShares);
  return row?.session ?? null;
}

// Which of `tickers` B3's registry classifies as a company share or unit (docs/adr/0093: the
// rebalance's round lot and the monthly exemption's "share" both read this).
export async function listedShareTickersAmong(
  db: Database,
  tickers: readonly string[],
): Promise<Set<string>> {
  if (tickers.length === 0) return new Set();
  const rows = await db
    .select({ ticker: listedShares.ticker })
    .from(listedShares)
    .where(inArray(listedShares.ticker, [...new Set(tickers)]));
  return new Set(rows.map((row) => row.ticker));
}
