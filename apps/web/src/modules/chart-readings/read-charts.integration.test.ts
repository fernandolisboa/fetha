import { and, eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  decimalStringSchema,
  sessionDateSchema,
  tickerSchema,
  type Ticker,
} from "@fetha/contracts";

import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { upsertCorporateActionFactor } from "@/modules/market-data/repositories/corporate-action-repository";
import { ensureMonthlyPartition } from "@/modules/market-data/repositories/partitions";
import { candles, corporateActionFactors, tradingSessions } from "@/modules/market-data/schema";
import { buildChartReadingView, mostTradedTickers } from "@/modules/market-data";
import { watchedTickersOfAnyUser, WatchlistRepository } from "@/modules/watchlist";
import { watchlistItems } from "@/modules/watchlist/schema";

import { chartReadingOutcomes, chartReadings } from "./schema";

let currentUser: CurrentUser | null = null;

vi.mock("@/modules/auth", async () => {
  const actual = await vi.importActual<typeof import("@/modules/auth")>("@/modules/auth");
  return {
    ...actual,
    forCurrentUser: <T extends UserScopedRepository>(
      db: Database,
      Repository: new (db: Database, user: CurrentUser) => T,
    ): Promise<T> => {
      if (!currentUser) return Promise.reject(new actual.UnauthenticatedError());
      return Promise.resolve(new Repository(db, currentUser));
    },
  };
});

const { readCharts } = await import("./read-charts");
const { getMyChartNotices } = await import("./queries");

function weekdays(startIso: string, count: number): string[] {
  const days: string[] = [];
  const cursor = new Date(`${startIso}T00:00:00.000Z`);
  while (days.length < count) {
    if (cursor.getUTCDay() % 6 !== 0) days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

// A far-future range of its own, so only this file's tickers are traded in it.
const SESSIONS = weekdays(`${String(2110 + Math.floor(Math.random() * 5))}-02-01`, 200);
const READ_INDEX = 190;
const READ = SESSIONS[READ_INDEX] ?? "";
const NEXT = SESSIONS[READ_INDEX + 1] ?? "";
const closeOfSession = (session: string) => new Date(`${session}T20:00:00.000Z`);

const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 3).toUpperCase();
const ticker = (prefix: string): Ticker => tickerSchema.parse(`${prefix}${suffix}3`);

// Closes of a small wave, one of them far above it: a breakout up at that session only.
const wave = (index: number) => 10 + 0.1 * Math.sin(index);
const spikeAt = (spike: number) => (index: number) => (index === spike ? 11 : wave(index));

interface Scenario {
  ticker: Ticker;
  close: (index: number) => number;
  lastIndex: number;
  quantity: number;
}
const BREAKING: Scenario = {
  ticker: ticker("ZCB"),
  close: spikeAt(READ_INDEX),
  lastIndex: SESSIONS.length - 1,
  quantity: 30_000,
};
const OTHERS_BREAKING: Scenario = { ...BREAKING, ticker: ticker("ZCO"), quantity: 20_000 };
const UNWATCHED: Scenario = { ...BREAKING, ticker: ticker("AAA"), quantity: 10_000 };
const STALE: Scenario = {
  ticker: ticker("ZCS"),
  close: spikeAt(READ_INDEX - 1),
  lastIndex: READ_INDEX - 1,
  quantity: 1_000,
};
const SCENARIOS = [BREAKING, OTHERS_BREAKING, UNWATCHED, STALE];
const tickers = SCENARIOS.map((scenario) => scenario.ticker);

const insertedSessions: string[] = [];
const createdEmails: string[] = [];
let userA: CurrentUser;
let userB: CurrentUser;

async function signUp(label: string): Promise<CurrentUser> {
  const email = `fetha-chart-readings-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Test User",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

async function watchAfterClose(watcher: CurrentUser, session: string, added: Ticker[]) {
  const list = new WatchlistRepository(getDb(), watcher);
  for (const item of added) await list.add(item);
  await getDb()
    .update(watchlistItems)
    .set({ addedAt: new Date(closeOfSession(session).getTime() + 60_000) })
    .where(eq(watchlistItems.userId, watcher.id));
}

async function seedScenario(scenario: Scenario): Promise<void> {
  for (const [index, session] of SESSIONS.slice(0, scenario.lastIndex + 1).entries()) {
    const value = scenario.close(index);
    const money = (amount: number) => decimalStringSchema.parse(amount.toFixed(2));
    await upsertDailyCandles(getDb(), session, closeOfSession(session), [
      {
        kind: "stock",
        session,
        ticker: scenario.ticker,
        open: money(value),
        high: money(value + 0.05),
        low: money(value - 0.05),
        average: money(value),
        close: money(value),
        trades: 100,
        tradedQuantity: scenario.quantity,
      },
    ]);
  }
}

async function clearChartTables(): Promise<void> {
  await getDb().delete(chartReadings).where(inArray(chartReadings.session, SESSIONS));
  await getDb().delete(chartReadingOutcomes).where(inArray(chartReadingOutcomes.session, SESSIONS));
}

async function rowsAt(session: string) {
  const rows = await getDb()
    .select()
    .from(chartReadings)
    .where(and(eq(chartReadings.session, session), inArray(chartReadings.ticker, tickers)));
  return new Map(rows.map((row) => [row.ticker, row]));
}

async function outcomesAt(session: string) {
  const [row] = await getDb()
    .select()
    .from(chartReadingOutcomes)
    .where(eq(chartReadingOutcomes.session, session));
  return row;
}

beforeAll(async () => {
  const db = getDb();
  const inserted = await db
    .insert(tradingSessions)
    .values(
      SESSIONS.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: closeOfSession(date),
      })),
    )
    .onConflictDoNothing()
    .returning({ date: tradingSessions.date });
  insertedSessions.push(...inserted.map((row) => row.date));
  for (const month of new Set(SESSIONS.map((session) => session.slice(0, 7)))) {
    await ensureMonthlyPartition(db, "candles", `${month}-01`);
  }
  for (const scenario of SCENARIOS) await seedScenario(scenario);

  userA = await signUp("a");
  userB = await signUp("b");
  const listA = new WatchlistRepository(db, userA);
  await listA.add(BREAKING.ticker);
  await listA.add(STALE.ticker);
  await new WatchlistRepository(db, userB).add(OTHERS_BREAKING.ticker);
}, 180_000);

afterAll(async () => {
  const db = getDb();
  await clearChartTables();
  for (const email of createdEmails) await deleteTestUser(db, email);
  await db.delete(corporateActionFactors).where(inArray(corporateActionFactors.ticker, tickers));
  await db.delete(candles).where(inArray(candles.ticker, tickers));
  if (insertedSessions.length > 0) {
    await db.delete(tradingSessions).where(inArray(tradingSessions.date, insertedSessions));
  }
});

describe("chart reading views (#454)", () => {
  it("ranks tickers by the month's financial volume", async () => {
    expect(await mostTradedTickers(getDb(), READ, 3)).toEqual([
      BREAKING.ticker,
      OTHERS_BREAKING.ticker,
      UNWATCHED.ticker,
    ]);
  });

  it("ends the 175 sessions at the ticker's newest candle, with its factors", async () => {
    await upsertCorporateActionFactor(getDb(), {
      ticker: STALE.ticker,
      exDate: sessionDateSchema.parse(SESSIONS[100]),
      asOf: closeOfSession(SESSIONS[99] ?? ""),
      factor: decimalStringSchema.parse("0.5"),
    });

    const view = await buildChartReadingView(getDb(), STALE.ticker, closeOfSession(READ));

    expect(view.calendar).toHaveLength(175);
    expect(view.calendar.at(-1)?.date).toBe(SESSIONS[READ_INDEX - 1]);
    expect(view.candles).toHaveLength(175);
    expect(view.corporateActions).toHaveLength(1);
    await getDb()
      .delete(corporateActionFactors)
      .where(eq(corporateActionFactors.ticker, STALE.ticker));
  });
});

describe("readCharts (#454)", () => {
  it("reads watched and traded tickers at the session's close, and stores its outcomes", async () => {
    await clearChartTables();

    const result = await readCharts(getDb(), { session: READ });

    expect(result).toMatchObject({
      status: "ok",
      universe: 4,
      pending: 0,
      outcomes: "stored",
      errors: 0,
    });
    const rows = await rowsAt(READ);
    expect(rows.size).toBe(4);
    const reading = rows.get(BREAKING.ticker)?.reading;
    expect(reading?.session).toBe(READ);
    expect(reading?.close).toBe("11.00");
    expect(reading?.holding).toContain("breakout_up");
    const stored = await outcomesAt(READ);
    expect(stored?.tickers).toBe(4);
    expect(stored?.toSession).toBe(READ);
    expect(stored?.outcomes).toHaveLength(30);
  }, 120_000);

  it("reads the watched tickers first and resumes after a partial run", async () => {
    await clearChartTables();
    const watched = (await watchedTickersOfAnyUser(getDb())).length;
    let clockReads = 0;

    const first = await readCharts(getDb(), {
      session: READ,
      deadlineAt: 1,
      now: () => (clockReads++ <= watched + 1 ? 0 : 1),
    });

    expect(first).toMatchObject({ status: "pending", outcomes: "pending", readThisRun: watched });
    const partial = await rowsAt(READ);
    expect(partial.get(BREAKING.ticker)?.reading).not.toBeNull();
    expect(partial.get(STALE.ticker)?.reading).not.toBeNull();
    expect(partial.get(UNWATCHED.ticker)?.reading).toBeNull();

    const second = await readCharts(getDb(), { session: READ });
    expect(second).toMatchObject({ status: "ok", pending: 0, readThisRun: first.pending });
  }, 120_000);

  it("does no work at all when the deadline has already passed", async () => {
    await clearChartTables();

    const result = await readCharts(getDb(), { session: READ, deadlineAt: 0 });

    expect(result).toMatchObject({ status: "pending", readThisRun: 0, outcomes: "pending" });
    expect((await rowsAt(READ)).size).toBe(0);
  });

  it("leaves the outcomes to the next run under 60 s, and never recomputes them", async () => {
    await clearChartTables();

    const short = await readCharts(getDb(), {
      session: READ,
      deadlineAt: 100_000,
      now: () => 70_000,
    });
    expect(short).toMatchObject({ status: "pending", pending: 0, outcomes: "pending" });
    expect(await outcomesAt(READ)).toBeUndefined();

    expect(await readCharts(getDb(), { session: READ })).toMatchObject({
      status: "ok",
      readThisRun: 0,
      outcomes: "stored",
    });
    const stored = await outcomesAt(READ);

    expect(await readCharts(getDb(), { session: READ })).toMatchObject({ outcomes: "kept" });
    expect((await outcomesAt(READ))?.computedAt).toEqual(stored?.computedAt);
  }, 120_000);
});

describe("getMyChartNotices (#454)", () => {
  const holdingBreakouts = async () =>
    (await getMyChartNotices()).notices
      .filter((notice) => notice.kind === "breakout_up")
      .map((notice) => [notice.ticker, notice.isNew]);

  it("shows each user only their own tickers, and none for a stale one", async () => {
    await clearChartTables();
    await readCharts(getDb(), { session: READ });

    currentUser = userA;
    const mine = await getMyChartNotices();
    expect(mine.session).toBe(READ);
    expect(new Set(mine.notices.map((notice) => notice.ticker))).toEqual(
      new Set([BREAKING.ticker]),
    );
    expect(await holdingBreakouts()).toEqual([[BREAKING.ticker, true]]);
    expect(mine.notices.map((notice) => [notice.reading.ticker, notice.verdict])).toEqual(
      mine.notices.map((notice) => [notice.ticker, "insufficient_sample"]),
    );

    currentUser = userB;
    expect(new Set((await getMyChartNotices()).notices.map((n) => n.ticker))).toEqual(
      new Set([OTHERS_BREAKING.ticker]),
    );

    currentUser = null;
    await expect(getMyChartNotices()).rejects.toThrow();
  }, 120_000);

  it("does not tell a user that someone else already had a ticker read", async () => {
    await clearChartTables();
    await readCharts(getDb(), { session: READ });
    const resultAfterAdding = async (added: Ticker[]) => {
      const late = await signUp("late");
      await watchAfterClose(late, READ, added);
      await readCharts(getDb(), { session: READ });
      currentUser = late;
      return getMyChartNotices();
    };

    const othersTicker = await resultAfterAdding([BREAKING.ticker]);

    expect(othersTicker).toEqual({ session: READ, notices: [], read: 0, unread: 1 });
    expect(await resultAfterAdding([UNWATCHED.ticker])).toEqual(othersTicker);
  }, 120_000);

  it("counts the watched tickers not read yet, never an index", async () => {
    await clearChartTables();
    await readCharts(getDb(), { session: READ });
    const late = await signUp("unread");
    await watchAfterClose(late, READ, [
      BREAKING.ticker,
      STALE.ticker,
      tickerSchema.parse("IBOV11"),
    ]);
    currentUser = late;

    expect(await getMyChartNotices()).toMatchObject({ read: 0, unread: 2 });

    await readCharts(getDb(), { session: NEXT });

    expect(await getMyChartNotices()).toMatchObject({ read: 2, unread: 0 });
  }, 120_000);

  it("drops a reading that stops holding at the next close", async () => {
    await clearChartTables();
    await readCharts(getDb(), { session: READ });
    currentUser = userA;
    expect(await holdingBreakouts()).toEqual([[BREAKING.ticker, true]]);

    await readCharts(getDb(), { session: NEXT });

    expect((await getMyChartNotices()).session).toBe(NEXT);
    expect(await holdingBreakouts()).toEqual([]);
  }, 120_000);
});
