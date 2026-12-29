import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { between, eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { optionSeriesSnapshot } from "./option-series-snapshot";
import { ensureMonthlyPartition } from "./repositories/partitions";
import { candles, optionDailyPrices, optionSeries, tradingSessions } from "./schema";

const SESSIONS = ["2097-04-01", "2097-04-02", "2097-04-03", "2097-04-04", "2097-04-05"] as const;
const [PREVIOUS, TRADED, NEWEST, , EXPIRY] = SESSIONS;
const root = `Z${crypto.randomUUID().replace(/-/g, "").slice(0, 3).toUpperCase()}`;
const underlying = tickerSchema.parse(`${root}4`);
const ticker = tickerSchema.parse(`${root}D40`);

const closeOf = (session: string) => new Date(`${session}T20:00:00.000Z`);

afterEach(async () => {
  const db = getDb();
  await db.delete(optionDailyPrices).where(eq(optionDailyPrices.ticker, ticker));
  await db.delete(optionSeries).where(eq(optionSeries.ticker, ticker));
  await db.delete(candles).where(eq(candles.ticker, underlying));
  await db.delete(tradingSessions).where(between(tradingSessions.date, PREVIOUS, EXPIRY));
});

describe("optionSeriesSnapshot", () => {
  it("reads the last two traded sessions, the underlying's newest close and the calendar", async () => {
    const db = getDb();
    await db
      .insert(tradingSessions)
      .values(
        SESSIONS.map((date) => ({
          date,
          open: new Date(`${date}T13:00:00.000Z`),
          close: closeOf(date),
        })),
      )
      .onConflictDoNothing();
    await db.insert(optionSeries).values({
      isin: `ISIN-${ticker}`,
      ticker,
      underlying,
      right: "call",
      strike: "40",
      expiry: EXPIRY,
      style: "european",
      asOf: closeOf("2097-03-29"),
    });
    await ensureMonthlyPartition(db, "option_daily_prices", PREVIOUS);
    await db.insert(optionDailyPrices).values(
      [
        { session: PREVIOUS, close: "1.000000", trades: 3 },
        { session: TRADED, close: "1.500000", trades: 4 },
        { session: NEWEST, close: null, trades: 0 },
      ].map((price) => ({
        ticker,
        right: "call",
        strike: "40",
        expiry: EXPIRY,
        asOf: closeOf(price.session),
        average: price.close,
        tradedQuantity: price.trades * 100,
        ...price,
      })),
    );
    await ensureMonthlyPartition(db, "candles", NEWEST);
    await db.insert(candles).values(
      [TRADED, NEWEST].map((session) => ({
        ticker: underlying,
        timeframe: "1d",
        session,
        asOf: closeOf(session),
        open: "41",
        high: "41",
        low: "41",
        close: "41",
        tradedQuantity: 1000,
      })),
    );

    const snapshot = await optionSeriesSnapshot(
      db,
      {
        ticker,
        underlying,
        right: "call",
        strike: decimalStringSchema.parse("40"),
        expiry: sessionDateSchema.parse(EXPIRY),
      },
      new Date(`${NEWEST}T22:00:00.000Z`),
    );

    expect(snapshot.price).toEqual({ session: TRADED, close: "1.500000" });
    expect(snapshot.change).toMatchObject({ amount: "0.500000", since: PREVIOUS });
    expect(snapshot.sessionsToExpiry).toBe(2);
    expect(snapshot.moneyness?.status).toBe("in");
    expect(snapshot.priceBehindUnderlying).toBe(true);
    expect(snapshot.expired).toBe(false);
  });
});
