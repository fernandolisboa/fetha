import { and, eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  analysisFactsSchema,
  decimalStringSchema,
  riskProfileSchema,
  sessionDateSchema,
  tickerSchema,
  type RiskProfile,
} from "@fetha/contracts";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { user } from "@/modules/auth/schema";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { upsertExchangeRates } from "@/modules/market-data/repositories/exchange-rate-repository";
import { ensureMonthlyPartition } from "@/modules/market-data/repositories/partitions";
import {
  candles,
  exchangeRates,
  optionDailyPrices,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";
import { RiskProfileRepository } from "@/modules/portfolio/risk-profile-repository";
import { catalog } from "@/modules/strategies/catalog";
import { structures } from "@/modules/strategies/schema";

import type { ChatToolName } from "../types";
import type { ChatToolOutcome } from "./tool";

let currentUser: CurrentUser | null = null;

vi.mock("@/modules/auth", async () => {
  const actual = await vi.importActual<typeof import("@/modules/auth")>("@/modules/auth");
  const signedIn = () => {
    if (!currentUser) throw new actual.UnauthenticatedError();
    return currentUser;
  };
  return {
    ...actual,
    requireUser: () => Promise.resolve(signedIn()),
    forCurrentUser: <T extends UserScopedRepository>(
      db: ReturnType<typeof getDb>,
      Repository: new (db: ReturnType<typeof getDb>, user: CurrentUser) => T,
    ) => Promise.resolve(new Repository(db, signedIn())),
  };
});

const { chatTools } = await import("./index");

const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 3).toUpperCase();
const UNDERLYING = tickerSchema.parse(`ZCT${suffix}3`);
const CALL_LOW = tickerSchema.parse(`ZCT${suffix}A30`);
const CALL_HIGH = tickerSchema.parse(`ZCT${suffix}A32`);
const DAY_MS = 24 * 60 * 60 * 1000;
const RATE_DATE = "2099-12-18";

function businessDaysAround(now: Date, past: number, future: number): string[] {
  return Array.from({ length: past + future + 1 }, (_, index) => {
    return new Date(now.getTime() + (index - past) * DAY_MS);
  })
    .filter((date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6)
    .map((date) => date.toISOString().slice(0, 10));
}

const now = new Date();
const today = now.toISOString().slice(0, 10);
const sessions = businessDaysAround(now, 120, 30);
const traded = sessions.filter((date) => date < today);
const lastSession = traded.at(-1) ?? today;
const expiry = sessions.at(-1) ?? today;
const seededSessions: string[] = [];
const users: string[] = [];

async function newUser(label: string, maxPremiumBought: string): Promise<CurrentUser> {
  const email = `fetha-chat-tools-${label}-${crypto.randomUUID()}@example.com`;
  users.push(email);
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
    .returning({
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
    });
  if (!row) throw new Error("failed to insert test user");
  const profile: RiskProfile = riskProfileSchema.parse({
    declaredCapital: 100_000_000,
    limits: {
      maxLossPerOperation: "1",
      maxExposurePerOperation: "1",
      maxOpenOperations: 50,
      maxPremiumBought,
    },
  });
  await new RiskProfileRepository(getDb(), row).declare(profile);
  return row;
}

let tight: CurrentUser;
let loose: CurrentUser;

beforeAll(async () => {
  const db = getDb();
  await db
    .insert(structures)
    .values(catalog.map(({ structure: { id, name, legs } }) => ({ id, name, legs })))
    .onConflictDoNothing();
  const inserted = await db
    .insert(tradingSessions)
    .values(
      sessions.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    )
    .onConflictDoNothing()
    .returning({ date: tradingSessions.date });
  seededSessions.push(...inserted.map((row) => row.date));

  for (const [index, session] of traded.entries()) {
    const close = (25 + (5 * (index + 1)) / traded.length).toFixed(6);
    await upsertDailyCandles(db, session, new Date(`${session}T20:00:00.000Z`), [
      cotahistStockRowSchema.parse({
        kind: "stock",
        session,
        ticker: UNDERLYING,
        open: close,
        high: close,
        low: close,
        average: close,
        close,
        trades: 100,
        tradedQuantity: 10_000,
      }),
    ]);
  }

  const series = [
    { ticker: CALL_LOW, strike: "30.00000000", price: "1.500000" },
    { ticker: CALL_HIGH, strike: "32.00000000", price: "0.700000" },
  ];
  await db.insert(optionSeries).values(
    series.map(({ ticker, strike }) => ({
      isin: `ISIN-${ticker}`,
      ticker,
      underlying: UNDERLYING,
      right: "call" as const,
      strike,
      expiry,
      style: "european" as const,
      asOf: new Date(`${sessions[0] ?? today}T13:00:00.000Z`),
    })),
  );
  await ensureMonthlyPartition(db, "option_daily_prices", lastSession);
  await db.insert(optionDailyPrices).values(
    series.map(({ ticker, strike, price }) => ({
      ticker,
      session: lastSession,
      asOf: new Date(`${lastSession}T20:00:00.000Z`),
      right: "call" as const,
      strike,
      expiry,
      average: price,
      close: price,
      trades: 9,
      tradedQuantity: 900,
    })),
  );

  tight = await newUser("tight", "0.000001");
  loose = await newUser("loose", "1");
  await upsertExchangeRates(db, [
    {
      pair: "USDBRL",
      date: sessionDateSchema.parse(RATE_DATE),
      asOf: `${RATE_DATE}T16:00:00.000Z` as never,
      rate: decimalStringSchema.parse("5.4321"),
    },
  ]);
}, 120_000);

afterAll(async () => {
  const db = getDb();
  for (const email of users) await deleteTestUser(db, email);
  await db
    .delete(optionDailyPrices)
    .where(inArray(optionDailyPrices.ticker, [CALL_LOW, CALL_HIGH]));
  await db.delete(optionSeries).where(eq(optionSeries.underlying, UNDERLYING));
  await db.delete(candles).where(eq(candles.ticker, UNDERLYING));
  await db
    .delete(exchangeRates)
    .where(and(eq(exchangeRates.pair, "USDBRL"), eq(exchangeRates.date, RATE_DATE)));
  if (seededSessions.length > 0) {
    await db.delete(tradingSessions).where(inArray(tradingSessions.date, seededSessions));
  }
});

async function run(name: ChatToolName, input: unknown): Promise<ChatToolOutcome> {
  const tool = chatTools.find((candidate) => candidate.name === name);
  if (!tool) throw new Error(`no tool ${name}`);
  return tool.run(
    {
      db: getDb(),
      now: new Date(),
      subject: { kind: "asset", ticker: UNDERLYING },
      wroteFigure: () => false,
    },
    input,
  );
}

async function facts(name: ChatToolName, input: unknown) {
  const outcome = await run(name, input);
  if (!outcome.ok) throw new Error(`${name}: ${outcome.error}`);
  analysisFactsSchema.parse(outcome.facts);
  const json = JSON.stringify(outcome.facts);
  expect(json.length).toBeLessThan(12_000);
  return { outcome, json, facts: outcome.facts };
}

const SPREAD = {
  underlying: UNDERLYING,
  legs: [
    { side: "buy", ticker: CALL_LOW, quantity: 100 },
    { side: "sell", ticker: CALL_HIGH, quantity: 100 },
  ],
};

const EVERY_CALL: [ChatToolName, unknown][] = [
  ["read_asset", { ticker: UNDERLYING }],
  ["read_price_history", { ticker: UNDERLYING, sessions: "60" }],
  [
    "compute_indicators",
    {
      ticker: UNDERLYING,
      indicators: [
        { kind: "sma", length: 20 },
        { kind: "rsi", length: 14 },
      ],
    },
  ],
  ["list_options", { underlying: UNDERLYING, right: "call", expiry: null }],
  ["read_option", { ticker: CALL_LOW }],
  ["price_structure", SPREAD],
  ["read_filings_and_news", { ticker: UNDERLYING }],
  ["read_fundamentals", { ticker: UNDERLYING }],
  ["read_chart_readings", { ticker: UNDERLYING }],
  ["read_exchange_rate", { pair: "USDBRL", period: "last_20" }],
  ["read_expected_range", { ticker: UNDERLYING }],
  ["read_relative_strength", { ticker: UNDERLYING }],
];

async function rowCounts(): Promise<Record<string, string>> {
  const db = getDb();
  const tables = await db.execute<{ name: string }>(
    sql`select distinct table_name as name from information_schema.columns
        where table_schema = 'public' and column_name = 'user_id' order by 1`,
  );
  const counts: Record<string, string> = {};
  for (const { name } of tables.rows) {
    const result = await db.execute<{ n: string }>(
      sql`select count(*)::text as n from ${sql.identifier(name)}`,
    );
    counts[name] = result.rows[0]?.n ?? "";
  }
  return counts;
}

describe("chat tools on the database", () => {
  it("answer every tool from stored data and change no user table", async () => {
    currentUser = loose;
    const before = await rowCounts();

    for (const [name, input] of EVERY_CALL) {
      const { json } = await facts(name, input);
      if (process.env.PRINT_CHAT_FACTS) console.log(name, json);
    }

    expect(Object.keys(before).length).toBeGreaterThan(5);
    expect(await rowCounts()).toEqual(before);
  });

  // How much of the calendar other files left behind decides what is read, not that it is.
  it("reads the chart of an asset at its last close", async () => {
    currentUser = loose;

    const { outcome, facts: read } = await facts("read_chart_readings", { ticker: UNDERLYING });

    expect(read).toMatchObject({ ticker: UNDERLYING, readings: expect.any(Array) as unknown });
    expect(outcome.sessions).toEqual([{ ticker: UNDERLYING, session: lastSession }]);
  });

  it("reads the expected range of an asset and of a currency pair", async () => {
    currentUser = loose;

    const asset = await facts("read_expected_range", { ticker: UNDERLYING });
    const pair = await facts("read_expected_range", { ticker: "USDBRL" });

    expect(asset.outcome.sessions).toEqual([{ ticker: UNDERLYING, session: lastSession }]);
    expect(asset.facts).toHaveProperty("session");
    expect(pair.facts).toMatchObject({ pair: "USD/BRL" });
  });

  it.each([
    ["a market index", "IBOV11"],
    ["an option series", CALL_LOW],
    ["a ticker it does not hold", "ZZZZ3"],
  ])("refuses the expected range of %s", async (_name, ticker) => {
    currentUser = loose;

    expect((await run("read_expected_range", { ticker })).ok).toBe(false);
  });

  it("reads relative strength, saying so while no night has ranked yet", async () => {
    currentUser = loose;

    const { outcome, facts: given } = await facts("read_relative_strength", { ticker: UNDERLYING });

    expect(outcome.sessions).toEqual([{ ticker: UNDERLYING, session: lastSession }]);
    expect(given).toHaveProperty("ranking");
  });

  it.each([
    ["a market index", "IBOV11"],
    ["an option series", CALL_LOW],
    ["a currency pair", "USDBRL"],
  ])("refuses the relative strength of %s", async (_name, ticker) => {
    currentUser = loose;

    expect((await run("read_relative_strength", { ticker })).ok).toBe(false);
  });

  it("prices the spread and maps it to the catalog structure", async () => {
    currentUser = loose;

    const { outcome, facts: priced } = await facts("price_structure", SPREAD);

    expect(priced).toMatchObject({ structure: "Trava de alta com calls" });
    expect(outcome.structure?.structureId).toBe("bull-call-spread");
  });

  it.each([
    ["price_structure", SPREAD],
    ["read_option", { ticker: CALL_LOW }],
  ] as const)("%s checks the signed-in user's limits only", async (name, input) => {
    currentUser = tight;
    const first = await facts(name, input);
    currentUser = loose;
    const second = await facts(name, input);

    expect(first.json).toContain('"limitBreaches":["maxPremiumBought"]');
    expect(second.json).toContain('"limitBreaches":[]');
    expect(first.json).not.toContain(tight.id);
  });
});
