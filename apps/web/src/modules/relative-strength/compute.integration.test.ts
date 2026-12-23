import { sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { relativeStrengthThresholds } from "@fetha/engine";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { mostTradedStocks } from "@/modules/market-data";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { upsertListedShares } from "@/modules/market-data/repositories/listed-share-repository";
import { candles, listedShares, tradingSessions } from "@/modules/market-data/schema";

import { computeRelativeStrength } from "./compute";
import { e2eRanking } from "./e2e-ranking";
import { loadRelativeStrength } from "./queries";
import { replaceRanking } from "./repository";
import { relativeStrengthRankings } from "./schema";

const SESSIONS = 300;

// Years no other file seeds, so what is read is this file's alone.
const dates = Array.from({ length: 500 }, (_, index) => new Date(Date.UTC(2041, 0, 2 + index)))
  .filter((date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6)
  .slice(0, SESSIONS)
  .map((date) => date.toISOString().slice(0, 10));
const last = dates.at(-1) ?? "";
const before = dates.at(-2) ?? "";

// Volume falls down the list; ZRAA3 trades less than ZRAA4 of the same company.
const STOCKS = [
  { ticker: "ZRAA4", quantity: 9_000, shareClass: "pn" },
  { ticker: "ZRAA3", quantity: 4_000, shareClass: "on" },
  { ticker: "ZRBB3", quantity: 7_000, shareClass: "on" },
  { ticker: "ZRCC11", quantity: 6_000, shareClass: "unit" },
  { ticker: "ZRDD3", quantity: 5_000, shareClass: "on" },
] as const;
const ETF = "ZRET11";
const tickers = [...STOCKS.map((stock) => stock.ticker), ETF];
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
  await upsertListedShares(
    db,
    STOCKS.map(({ ticker, shareClass }) => ({
      ticker: tickerSchema.parse(ticker),
      session: sessionDateSchema.parse(last),
      shareClass,
      shares: "1000000",
    })),
  );
  for (const [index, session] of dates.entries()) {
    await upsertDailyCandles(
      db,
      session,
      new Date(`${session}T20:00:00.000Z`),
      [...STOCKS, { ticker: ETF, quantity: 99_000 }].map(({ ticker, quantity }, at) => {
        const close = (20 + (index * (at + 1)) / 100).toFixed(6);
        return cotahistStockRowSchema.parse({
          kind: "stock",
          session,
          ticker,
          open: close,
          high: close,
          low: close,
          average: close,
          close,
          trades: 100,
          tradedQuantity: quantity,
        });
      }),
    );
  }
});

beforeEach(async () => {
  await getDb().delete(relativeStrengthRankings);
});

afterAll(async () => {
  const db = getDb();
  await db.delete(relativeStrengthRankings);
  await db.delete(candles).where(inArray(candles.ticker, tickers));
  await db.delete(listedShares).where(inArray(listedShares.ticker, tickers));
  await db.delete(tradingSessions).where(inArray(tradingSessions.date, seeded));
});

describe("mostTradedStocks", () => {
  it("takes one ticker a company, its most traded, and leaves funds out", async () => {
    expect(await mostTradedStocks(getDb(), last, 10)).toEqual([
      "ZRAA4",
      "ZRBB3",
      "ZRCC11",
      "ZRDD3",
    ]);
  });

  it("stops at the limit, and finds none for a date outside the calendar", async () => {
    expect(await mostTradedStocks(getDb(), last, 2)).toEqual(["ZRAA4", "ZRBB3"]);
    expect(await mostTradedStocks(getDb(), "2040-01-01", 2)).toEqual([]);
  });
});

describe("computeRelativeStrength", () => {
  it("stores the ranking of the session, readable back", async () => {
    const result = await computeRelativeStrength(getDb(), { session: last });

    expect(result).toEqual({ session: last, status: "ok", compared: 4, ranked: 4, error: null });
    const reading = await loadRelativeStrength(getDb());
    expect(reading?.session).toBe(last);
    expect(reading?.from).toBe(dates.at(-1 - relativeStrengthThresholds.formationSessions));
    expect(reading?.to).toBe(dates.at(-1 - relativeStrengthThresholds.skippedSessions));
    // The price rises faster the further down the volume list.
    expect(reading?.ranked.map((row) => row.ticker)).toEqual(["ZRDD3", "ZRCC11", "ZRBB3", "ZRAA4"]);
  });

  it("keeps a session already stored with enough stocks ranked", async () => {
    await replaceRanking(getDb(), {
      session: last,
      reading: e2eRanking(last, "ZRAA4"),
      engineVersion: "test",
    });

    expect(await computeRelativeStrength(getDb(), { session: last })).toMatchObject({
      status: "kept",
    });
  });

  it("reads again a session stored with too few stocks ranked", async () => {
    await computeRelativeStrength(getDb(), { session: last });

    expect(await computeRelativeStrength(getDb(), { session: last })).toMatchObject({
      status: "ok",
      ranked: 4,
    });
  });

  it("only moves forward", async () => {
    await computeRelativeStrength(getDb(), { session: before });
    expect(await computeRelativeStrength(getDb(), { session: last })).toMatchObject({
      status: "ok",
    });

    expect(await computeRelativeStrength(getDb(), { session: before })).toMatchObject({
      status: "superseded",
    });
    expect((await loadRelativeStrength(getDb()))?.session).toBe(last);
  });

  it("refuses to replace a newer ranking written meanwhile", async () => {
    await computeRelativeStrength(getDb(), { session: last });
    const reading = await loadRelativeStrength(getDb());
    if (!reading) throw new Error("no ranking stored");

    expect(await replaceRanking(getDb(), { session: before, reading, engineVersion: "test" })).toBe(
      "superseded",
    );
  });

  it("starts nothing past the deadline", async () => {
    expect(
      await computeRelativeStrength(getDb(), { session: last, deadlineAt: 1, now: () => 2 }),
    ).toMatchObject({ status: "deadline" });
    expect(await loadRelativeStrength(getDb())).toBeNull();
  });

  it("keeps the stored ranking when the step fails", async () => {
    await computeRelativeStrength(getDb(), { session: before });

    expect(await computeRelativeStrength(getDb(), { session: "2043-01-07" })).toMatchObject({
      status: "failed",
      error: "missing_session",
    });
    expect((await loadRelativeStrength(getDb()))?.session).toBe(before);
  });

  it("fails on an empty universe without writing", async () => {
    const db = getDb();
    const empty = Array.from({ length: 30 }, (_, index) =>
      new Date(Date.UTC(2044, 0, 4 + index)).toISOString().slice(0, 10),
    );
    await db
      .insert(tradingSessions)
      .values(
        empty.map((date) => ({
          date,
          open: new Date(`${date}T13:00:00.000Z`),
          close: new Date(`${date}T20:00:00.000Z`),
        })),
      )
      .onConflictDoNothing();
    seeded.push(...empty);

    expect(await computeRelativeStrength(db, { session: empty.at(-1) ?? "" })).toMatchObject({
      status: "failed",
      error: "empty_universe",
    });
    expect(await loadRelativeStrength(db)).toBeNull();
  });

  it("reads an unreadable stored ranking as none", async () => {
    await getDb()
      .insert(relativeStrengthRankings)
      .values({ session: last, reading: { nonsense: true }, engineVersion: "test" });

    expect(await loadRelativeStrength(getDb())).toBeNull();
  });
});
