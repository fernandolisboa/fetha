import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import { neon } from "@neondatabase/serverless";

import { routeToLocalNeonProxy } from "./lib/local-neon.mjs";
import { waitForProductionMigrations } from "./lib/migration-gate.mjs";

const journal = JSON.parse(
  readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"),
);

process.exitCode = await waitForProductionMigrations({
  env: process.env,
  newestMigration: Math.max(...journal.entries.map((entry) => entry.when)),
  queryLatestApplied: async (databaseUrl, signal) => {
    routeToLocalNeonProxy(databaseUrl);
    const sql = neon(databaseUrl, { fetchOptions: { signal } });
    const [[row]] = await sql.transaction(
      [sql`select max(created_at) as latest from drizzle.__drizzle_migrations`],
      { readOnly: true },
    );
    return row.latest;
  },
  now: Date.now,
  sleep,
  log: (line) => {
    console.log(line);
  },
});
