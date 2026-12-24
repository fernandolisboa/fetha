// Loads the reviewed splits, groupings and bonuses of
// src/modules/market-data/corporate-action-history.json, insert-only (#496).
// Run from the "Load corporate actions" workflow (.github/workflows/load-corporate-actions.yml), or
// by hand against fetha-preview (apps/web/.env.local):
//   pnpm --filter @fetha/web exec tsx scripts/load-corporate-actions.ts true
// The argument is dry_run and defaults to true.
import { z } from "zod";

import { getDb } from "../src/db/client";
import {
  corporateActionHistorySchema,
  loadCorporateActionHistory,
} from "../src/modules/market-data/corporate-action-history";
import history from "../src/modules/market-data/corporate-action-history.json";

import { assertWritableDatabase, guardedDatabaseEnv } from "./lib/database-guard.mjs";

async function main(): Promise<void> {
  const [argument = "true"] = process.argv.slice(2);
  const dryRun = z.enum(["true", "false"]).parse(argument) === "true";
  const rows = corporateActionHistorySchema.parse(history);

  const env = guardedDatabaseEnv(assertWritableDatabase, "load the corporate actions");
  process.env.DATABASE_URL = env.DATABASE_URL;
  const db = getDb();
  try {
    const summary = await loadCorporateActionHistory(db, rows, { dryRun });
    console.log(
      `${dryRun ? "Dry run" : "Done"}: ${String(summary.rows)} rows, ` +
        `${String(summary.inserted)} ${dryRun ? "would be inserted" : "inserted"}, ` +
        `${String(summary.alreadyStored)} already stored, ` +
        `${String(summary.keptDifferent)} kept with a different stored factor, ` +
        `${dryRun ? "at least " : ""}${String(summary.ivIndexTickersMarked)} tickers ` +
        `${dryRun ? "would have" : "with"} IV index points marked stale.`,
    );
  } finally {
    await db.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
