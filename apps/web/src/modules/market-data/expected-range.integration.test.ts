import { sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { expectedRangeThresholds } from "@fetha/engine";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";

import { cotahistStockRowSchema } from "./adapters/cotahist/schema";
import { loadAssetSessionsAhead, loadExpectedRange, loadSessionsAhead } from "./expected-range";
import { upsertDailyCandles } from "./repositories/candle-repository";
import { upsertIvIndexPoints } from "./repositories/iv-index-repository";
import { candles, impliedVolatilityIndexPoints, tradingSessions } from "./schema";

const TICKER = tickerSchema.parse("ZZER3");
const TRADED = 160;
const AGED = tickerSchema.parse("ZZAG3");
const AHEAD = 20;

// Far from the calendar other files seed, so what is read is this file's alone.
const dates = Array.from({ length: 260 }, (_, index) => new Date(Date.UTC(2012, 0, 2 + index)))
  .filter((date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6)
  .slice(0, TRADED + AHEAD)
  .map((date) => date.toISOString().slice(0, 10));
const traded = dates.slice(0, TRADED);
const last = traded.at(-1) ?? "";
const oldestAccepted = traded.at(-1 - expectedRangeThresholds.impliedMaximumAge) ?? "";
const now = new Date(`${last}T22:00:00.000Z`);
const seeded: string[] = [];

beforeAll(async () => {
  const db = getDb();
  const inserted = await db
    .insert(tradingSessions)
    .values(
      dates.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    )
    .onConflictDoNothing()
    .returning({ date: tradingSessions.date });
  seeded.push(...inserted.map((row) => row.date));

  for (const [index, session] of traded.entries()) {
    const close = (20 + (index % 2) * 0.4).toFixed(6);
    await upsertDailyCandles(
      db,
      session,
      new Date(`${session}T20:00:00.000Z`),
      [TICKER, AGED].map((ticker) =>
        cotahistStockRowSchema.parse({
          kind: "stock",
          session,
          ticker,
          open: close,
          high: close,
          low: close,
          average: close,
          close,
          trades: 100,
          tradedQuantity: 10_000,
        }),
      ),
    );
  }
  await upsertIvIndexPoints(db, [
    {
      underlying: TICKER,
      session: last,
      asOf: new Date(`${last}T20:00:00.000Z`),
      impliedVolatility: "0.400000",
      method: "test",
    },
    {
      underlying: AGED,
      session: oldestAccepted,
      asOf: new Date(`${oldestAccepted}T20:00:00.000Z`),
      impliedVolatility: "0.400000",
      method: "test",
    },
  ]);
}, 120_000);

afterAll(async () => {
  const db = getDb();
  await db
    .delete(impliedVolatilityIndexPoints)
    .where(inArray(impliedVolatilityIndexPoints.underlying, [TICKER, AGED]));
  await db.delete(candles).where(inArray(candles.ticker, [TICKER, AGED]));
  if (seeded.length > 0) {
    await db.delete(tradingSessions).where(inArray(tradingSessions.date, seeded));
  }
});

describe("loadExpectedRange", () => {
  it("reads the range, the record and the options' side from stored data", async () => {
    const range = await loadExpectedRange(getDb(), TICKER, now);

    expect(range?.session).toBe(last);
    expect(range?.price).not.toBeNull();
    expect(range?.horizons.map((horizon) => horizon.horizon)).toEqual([5, 10, 20]);
    expect(range?.horizons[0]?.record).not.toBeNull();
    expect(range?.implied?.session).toBe(last);
    expect(range?.implied?.comparison).toBeDefined();
  });

  it("still reads an index point exactly as old as the engine accepts", async () => {
    const range = await loadExpectedRange(getDb(), AGED, now);

    expect(range?.implied?.session).toBe(oldestAccepted);
  });

  it("has no range for a ticker without candles", async () => {
    const range = await loadExpectedRange(getDb(), tickerSchema.parse("ZZNO3"), now);

    expect(range?.price).toBeNull();
    expect(range?.volatility).toBeNull();
  });

  it("gives the next sessions only when the calendar holds them all", async () => {
    const ahead = await loadSessionsAhead(getDb(), sessionDateSchema.parse(last));
    expect(ahead).toEqual(dates.slice(TRADED));

    const short = await loadSessionsAhead(getDb(), sessionDateSchema.parse("2999-01-04"));
    expect(short).toEqual([]);
  });

  it("gives an asset no future session once its shortest horizon is past", async () => {
    const session = sessionDateSchema.parse(last);

    expect(await loadAssetSessionsAhead(getDb(), session, now)).toEqual({
      ahead: dates.slice(TRADED),
      stoppedSince: null,
    });
    expect(
      await loadAssetSessionsAhead(getDb(), session, new Date("2013-06-03T12:00:00.000Z")),
    ).toEqual({ ahead: [], stoppedSince: session });
  });
});
