import { inArray, sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { loadMigrationStatements } from "@/db/test/migration-sql";

import { optionSeries } from "../schema";

const DELISTED = "BRITLC9L0107";
const DELISTED_SEEN_AGAIN = "BRRENT3K0PM9";
const LISTED = `ISIN-LISTED-${crypto.randomUUID()}`;
const EXPIRED = `ISIN-EXPIRED-${crypto.randomUUID()}`;
const FIRST_SEEN_LATER = `ISIN-LATER-${crypto.randomUUID()}`;
const ISINS = [DELISTED, DELISTED_SEEN_AGAIN, LISTED, EXPIRED, FIRST_SEEN_LATER];

async function applyMigration(): Promise<void> {
  for (const statement of loadMigrationStatements("0077_option_series_last_registry")) {
    await getDb().execute(sql.raw(statement));
  }
}

async function removeFixtures(): Promise<void> {
  await getDb().delete(optionSeries).where(inArray(optionSeries.isin, ISINS));
}

afterEach(removeFixtures);

describe("migration 0077", () => {
  it("dates only the series with no registry yet: delisted ones by their last one, the rest by the last before the outage (#490)", async () => {
    await removeFixtures();
    const series = {
      ticker: "ZMIGK100",
      underlying: "ZMIG3",
      right: "call",
      strike: "10.00000000",
      expiry: "2026-12-18",
      style: "american",
      asOf: new Date("2026-08-26T20:00:00.000Z"),
    };
    await getDb()
      .insert(optionSeries)
      .values([
        { ...series, isin: DELISTED },
        { ...series, isin: DELISTED_SEEN_AGAIN, registrySession: "2026-12-22" },
        { ...series, isin: LISTED },
        { ...series, isin: EXPIRED, expiry: "2026-10-16" },
        { ...series, isin: FIRST_SEEN_LATER, asOf: new Date("2026-11-26T20:00:00.000Z") },
      ]);

    await applyMigration();

    const rows = await getDb()
      .select({ isin: optionSeries.isin, registrySession: optionSeries.registrySession })
      .from(optionSeries)
      .where(inArray(optionSeries.isin, ISINS));
    expect(Object.fromEntries(rows.map((row) => [row.isin, row.registrySession]))).toEqual({
      [DELISTED]: "2026-10-15",
      [DELISTED_SEEN_AGAIN]: "2026-12-22",
      [LISTED]: "2026-11-12",
      [EXPIRED]: null,
      [FIRST_SEEN_LATER]: null,
    });
  });
});
