import { and, eq, inArray, sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { loadMigrationStatements } from "@/db/test/migration-sql";

import { candles, impliedVolatilityIndexPoints } from "../schema";
import { DAILY_TIMEFRAME } from "./candle-repository";
import { ensureMonthlyPartition } from "./partitions";

const SESSION = "2026-11-13";
const SESSION_CLOSE = new Date("2026-11-13T20:00:00.000Z");
const MISSING = "VLID3";
const STORED = "TTEN3";
const WITHOUT_CANDLE = "RANI3";
const UNDERLYINGS = [MISSING, STORED, WITHOUT_CANDLE];

async function applyMigration(): Promise<void> {
  for (const statement of loadMigrationStatements("0076_recovered_iv_index_points")) {
    await getDb().execute(sql.raw(statement));
  }
}

function storedPoints() {
  return getDb()
    .select({
      underlying: impliedVolatilityIndexPoints.underlying,
      asOf: impliedVolatilityIndexPoints.asOf,
      impliedVolatility: impliedVolatilityIndexPoints.impliedVolatility,
      method: impliedVolatilityIndexPoints.method,
      stale: impliedVolatilityIndexPoints.stale,
      computedAt: impliedVolatilityIndexPoints.computedAt,
    })
    .from(impliedVolatilityIndexPoints)
    .where(
      and(
        inArray(impliedVolatilityIndexPoints.underlying, UNDERLYINGS),
        eq(impliedVolatilityIndexPoints.session, SESSION),
      ),
    )
    .orderBy(impliedVolatilityIndexPoints.underlying);
}

async function removeFixtures(): Promise<void> {
  const db = getDb();
  await db
    .delete(impliedVolatilityIndexPoints)
    .where(
      and(
        inArray(impliedVolatilityIndexPoints.underlying, UNDERLYINGS),
        eq(impliedVolatilityIndexPoints.session, SESSION),
      ),
    );
  await db
    .delete(candles)
    .where(and(inArray(candles.ticker, UNDERLYINGS), eq(candles.session, SESSION)));
}

afterEach(removeFixtures);

describe("migration 0076", () => {
  it("fills only the missing points of underlyings with a candle on the session, once", async () => {
    const db = getDb();
    await ensureMonthlyPartition(db, "candles", SESSION);
    await removeFixtures();
    await db.insert(candles).values(
      [MISSING, STORED].map((ticker) => ({
        ticker,
        timeframe: DAILY_TIMEFRAME,
        session: SESSION,
        asOf: SESSION_CLOSE,
        open: "10",
        high: "10",
        low: "10",
        close: "10",
        tradedQuantity: 100,
      })),
    );
    await db.insert(impliedVolatilityIndexPoints).values({
      underlying: STORED,
      session: SESSION,
      asOf: SESSION_CLOSE,
      impliedVolatility: "0.12345678",
      method: "atm_30d_variance_interpolated",
      computedAt: new Date("2026-11-14T01:00:00.000Z"),
    });

    await applyMigration();
    const afterFirst = await storedPoints();
    await applyMigration();

    expect(afterFirst).toEqual([
      {
        underlying: STORED,
        asOf: SESSION_CLOSE,
        impliedVolatility: "0.12345678",
        method: "atm_30d_variance_interpolated",
        stale: false,
        computedAt: new Date("2026-11-14T01:00:00.000Z"),
      },
      {
        underlying: MISSING,
        asOf: SESSION_CLOSE,
        impliedVolatility: "0.36095000",
        method: "atm_30d_variance_interpolated",
        stale: false,
        computedAt: expect.any(Date) as Date,
      },
    ]);
    expect(await storedPoints()).toEqual(afterFirst);
  });
});
