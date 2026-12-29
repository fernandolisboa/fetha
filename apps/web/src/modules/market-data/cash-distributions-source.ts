import { inArray } from "drizzle-orm";

import type { Database } from "@/db/client";

import { PROVENTOS_REQUEST_TIMEOUT_MS, fetchIssuerDistributions } from "./adapters/proventos/fetch";
import { isMarketIndex } from "./market-index";
import {
  issuersDueForFetch,
  markIssuerFetched,
  pruneIssuers,
  trackIssuers,
  upsertCashDistributions,
} from "./repositories/cash-distribution-repository";
import { optionSeries } from "./schema";

export interface ProventosOutcome {
  rowCount: number;
  skippedRows: number;
  // Some issuer of the universe is still to be asked for today.
  pending?: true;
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

// A retry doubles the worst-case cost of one issuer (two request timeouts plus the pause between
// them); near `deadlineAt` that cost is not affordable, so a single bounded attempt is asked for
// instead (docs/adr/0091).
const RETRY_AFFORDABLE_MS = 2 * PROVENTOS_REQUEST_TIMEOUT_MS;

// Runs once per invocation, sequentially, over at most 80 issuers not yet fetched on `now`'s UTC
// day, rotated oldest-fetched first
// (docs/adr/0091). An issuer not yet attempted once `deadlineAt` passes is left entirely alone —
// not attempted, its `last_fetched_at` untouched — so it rotates to the front of the next run
// instead of risking the caller's own budget. An issuer's `last_fetched_at` only advances once
// its fetch actually succeeds (whether or not every one of its rows was kept): a transient
// failure keeps it at the front of the queue rather than falsely marking it done. Malformed or
// undecodable rows from a successfully-fetched issuer are counted in `skippedRows`; when every
// issuer this run attempted failed outright and none was fetched earlier the same day, the whole step throws so `runSource` records it
// `failed`, not `succeeded`, and a later same-day invocation retries those same issuers. Any issuer
// left over (failed, not reached, or beyond the batch) makes the result `pending`, so a later
// same-day invocation asks for it.
export async function runProventos(
  db: Database,
  candidateTickers: readonly string[],
  fetchImpl: typeof fetch,
  deadlineAt = Infinity,
  now = new Date(),
): Promise<ProventosOutcome> {
  const universe = await issuerUniverseOf(db, candidateTickers);
  await trackIssuers(db, universe);
  // Only reached once the universe itself computed successfully (docs/adr/0091 LGPD
  // minimization): an issuer no longer followed or held by anyone drops out of tracking rather
  // than being kept forever.
  await pruneIssuers(db, universe);
  const startOfDay = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
  const { issuers: due, more } = await issuersDueForFetch(db, universe, startOfDay);

  let rowCount = 0;
  let skippedRows = 0;
  let attempted = 0;
  let failedIssuers = 0;
  for (const issuer of due) {
    if (Date.now() >= deadlineAt) {
      break;
    }
    attempted += 1;
    const allowRetry = deadlineAt - Date.now() > RETRY_AFFORDABLE_MS;
    try {
      const { rows, malformed, skipped } = await fetchIssuerDistributions(
        issuer,
        fetchImpl,
        undefined,
        allowRetry,
      );
      rowCount += await upsertCashDistributions(db, rows);
      skippedRows += malformed + skipped;
      await markIssuerFetched(db, issuer, now);
    } catch {
      failedIssuers += 1;
    }
  }
  // Once some issuer was fetched today the service is up, so one that keeps failing is only
  // left over.
  const noneFetchedToday = more || due.length === universe.length;
  if (noneFetchedToday && attempted > 0 && failedIssuers === attempted) {
    throw new Error(
      `B3 listed-company service failed for every issuer attempted this run (${String(failedIssuers)})`,
    );
  }
  const pending = more || failedIssuers > 0 || attempted < due.length;
  return {
    rowCount,
    skippedRows: skippedRows + failedIssuers,
    ...(pending ? { pending: true as const } : {}),
  };
}
