import { inArray } from "drizzle-orm";

import type { Database } from "@/db/client";

import { fetchIssuerDistributions } from "./adapters/proventos/fetch";
import { isMarketIndex } from "./market-index";
import {
  issuersDueForFetch,
  markIssuerFetched,
  trackIssuers,
  upsertCashDistributions,
} from "./repositories/cash-distribution-repository";
import { optionSeries } from "./schema";

export interface ProventosOutcome {
  rowCount: number;
  skippedRows: number;
}

function issuerOf(ticker: string): string {
  return ticker.slice(0, 4).toUpperCase();
}

// Stock/fund tickers that any user follows or holds, market indexes and
// option tickers excluded (docs/adr/0091): the nightly caller
// (`run-nightly-job.ts`) is the one that knows what any user follows
// (watchlist) or holds (portfolio fills), so it hands this the raw
// candidate ticker list and this function is the one that knows how to
// turn it into an issuer universe — keeping market-data from depending on
// the watchlist or portfolio modules.
export async function issuerUniverseOf(
  db: Database,
  candidateTickers: readonly string[],
): Promise<string[]> {
  const deduped = [...new Set(candidateTickers)].filter((ticker) => !isMarketIndex(ticker));
  if (deduped.length === 0) {
    return [];
  }
  const optionTickers = new Set(
    (
      await db
        .select({ ticker: optionSeries.ticker })
        .from(optionSeries)
        .where(inArray(optionSeries.ticker, deduped))
    ).map((row) => row.ticker),
  );
  const issuers = new Set(deduped.filter((ticker) => !optionTickers.has(ticker)).map(issuerOf));
  return [...issuers].sort();
}

// Runs once per invocation, sequentially, over at most 80 issuers rotated
// oldest-fetched first (docs/adr/0091): a failed or malformed issuer is
// counted and skipped rather than aborting the rest, so a few bad issuers
// never stop the whole universe from rotating.
export async function runProventos(
  db: Database,
  candidateTickers: readonly string[],
  fetchImpl: typeof fetch,
): Promise<ProventosOutcome> {
  const universe = await issuerUniverseOf(db, candidateTickers);
  await trackIssuers(db, universe);
  const due = await issuersDueForFetch(db, universe);

  let rowCount = 0;
  let skippedRows = 0;
  for (const issuer of due) {
    try {
      const { rows, malformed, skipped } = await fetchIssuerDistributions(issuer, fetchImpl);
      rowCount += await upsertCashDistributions(db, rows);
      skippedRows += malformed + skipped;
    } catch {
      skippedRows += 1;
    } finally {
      await markIssuerFetched(db, issuer, new Date());
    }
  }
  return { rowCount, skippedRows };
}
