// Loads the daily candles of a date range from B3's yearly COTAHIST files, insert-only (#492).
// Run from the "Load candle history" workflow (.github/workflows/load-candle-history.yml), or by
// hand against fetha-preview (apps/web/.env.local):
//   pnpm --filter @fetha/web exec tsx scripts/load-candle-history.ts 2024-01-02 2026-08-25 true
// The third argument is dry_run and defaults to true.
import { getDb } from "../src/db/client";
import { todaySaoPauloDate } from "../src/lib/today-sao-paulo";
import {
  candleHistoryRequestSchema,
  loadCandleHistory,
} from "../src/modules/market-data/candle-history";

import { assertWritableDatabase, guardedDatabaseEnv } from "./lib/database-guard.mjs";

async function main(): Promise<void> {
  const [from, to, dryRun = "true"] = process.argv.slice(2);
  const request = candleHistoryRequestSchema(todaySaoPauloDate()).parse({ from, to, dryRun });

  const env = guardedDatabaseEnv(assertWritableDatabase, "load the candle history");
  process.env.DATABASE_URL = env.DATABASE_URL;
  const db = getDb();
  try {
    const summary = await loadCandleHistory(db, request);
    console.log(
      `${request.dryRun ? "Dry run" : "Done"}: ${String(summary.sessions)} sessions, ` +
        `${String(summary.rowsRead)} rows read, ${String(summary.rowsInserted)} ` +
        `${request.dryRun ? "would be inserted" : "inserted"}, ` +
        `${String(summary.rowsAlreadyStored)} already stored; database ` +
        `${String(summary.databaseBytesBefore)} bytes before, ` +
        `${String(summary.databaseBytesAfter)} after.`,
    );
  } finally {
    await db.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
