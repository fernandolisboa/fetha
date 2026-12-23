import { and, asc, eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { cotahistStockRowSchema } from "../adapters/cotahist/schema";
import { candles } from "../schema";
import {
  countMissingDailyCandles,
  insertMissingDailyCandles,
  upsertDailyCandles,
} from "./candle-repository";

const SESSION = "2033-04-04";
const AS_OF = new Date(`${SESSION}T20:00:00.000Z`);

function row(ticker: string, close: string) {
  return cotahistStockRowSchema.parse({
    kind: "stock",
    session: SESSION,
    ticker,
    open: close,
    high: close,
    low: close,
    average: close,
    close,
    trades: 1,
    tradedQuantity: 100,
  });
}

describe("insertMissingDailyCandles", () => {
  afterEach(async () => {
    await getDb().delete(candles).where(eq(candles.session, SESSION));
  });

  it("adds the missing rows, leaves a stored candle unchanged and counts only what it inserted", async () => {
    const db = getDb();
    await upsertDailyCandles(db, SESSION, AS_OF, [row("MISA3", "10.000000")]);
    const incoming = [row("MISA3", "99.000000"), row("MISB3", "20.000000")];

    expect(await countMissingDailyCandles(db, SESSION, incoming)).toEqual({
      candles: 2,
      missing: 1,
    });
    expect(await insertMissingDailyCandles(db, new Date(), incoming)).toBe(1);
    expect(await insertMissingDailyCandles(db, new Date(), incoming)).toBe(0);

    const stored = await db
      .select({ ticker: candles.ticker, close: candles.close, asOf: candles.asOf })
      .from(candles)
      .where(and(eq(candles.session, SESSION), eq(candles.timeframe, "1d")))
      .orderBy(asc(candles.ticker));
    expect(stored.map((r) => [r.ticker, r.close])).toEqual([
      ["MISA3", "10.000000"],
      ["MISB3", "20.000000"],
    ]);
    expect(stored[0]?.asOf).toEqual(AS_OF);
  });
});
