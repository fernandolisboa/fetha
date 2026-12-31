import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  centavosSchema,
  decimalStringSchema,
  instantSchema,
  quantitySchema,
  riskProfileSchema,
  sessionDateSchema,
  tickerSchema,
  type ContemplatedLeg,
  type Ticker,
} from "@fetha/contracts";
import { engine, type MarketView, type Operation } from "@fetha/engine";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { seedOperation } from "@/db/test/held-operation";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import type { CurrentUser } from "@/modules/auth";
import { user } from "@/modules/auth/schema";
import { buildOperationMarketView } from "@/modules/market-data";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { ensureMonthlyPartition } from "@/modules/market-data/repositories/partitions";
import {
  candles,
  corporateActionFactors,
  optionDailyPrices,
  optionSeries,
  tradingSessions,
} from "@/modules/market-data/schema";

import { RiskProfileRepository } from "./risk-profile-repository";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date();
const AT = NOW.toISOString();
const instant = instantSchema.parse(AT);

let currentUser: CurrentUser | null = null;

vi.mock("@/lib/instant", async () => {
  const actual = await vi.importActual<typeof import("@/lib/instant")>("@/lib/instant");
  return { ...actual, nowInstant: (date?: Date) => (date ? actual.nowInstant(date) : AT) };
});
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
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

const { readHeldOperationNow, readOperationNow } = await import("./operation-reading");
const { getMyHeldOperation } = await import("./held-operations");

const decimal = (value: string) => decimalStringSchema.parse(value);
const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 3).toUpperCase();
const sessions = Array.from({ length: 151 }, (_, i) => new Date(NOW.getTime() + (i - 120) * DAY_MS))
  .filter((date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6)
  .map((date) => sessionDateSchema.parse(date.toISOString().slice(0, 10)));
const traded = sessions.filter((date) => date < AT.slice(0, 10));
function tradedAgo(count: number) {
  const session = traded.at(-count);
  if (!session) throw new Error("test setup: not enough sessions");
  return session;
}
const lastSession = tradedAgo(1);
const openedAt = tradedAgo(5);
const expiry = sessions.at(-1) ?? lastSession;
const seededSessions: string[] = [];
const emails: string[] = [];

interface Market {
  underlying: Ticker;
  callLow: Ticker;
  callHigh: Ticker;
}

function market(code: string): Market {
  return {
    underlying: tickerSchema.parse(`Z${code}${suffix}3`),
    callLow: tickerSchema.parse(`Z${code}${suffix}A30`),
    callHigh: tickerSchema.parse(`Z${code}${suffix}A32`),
  };
}

const PLAIN = market("OR");
const SPLIT = market("OS");
// Its options last traded before the ex-date, its shares after it.
const BEFORE = market("OT");

async function seedMarket(
  { underlying, callLow, callHigh }: Market,
  optionSession = lastSession,
): Promise<void> {
  const db = getDb();
  for (const session of traded) {
    await upsertDailyCandles(db, session, new Date(`${session}T20:00:00.000Z`), [
      cotahistStockRowSchema.parse({
        kind: "stock",
        session,
        ticker: underlying,
        open: "30.000000",
        high: "30.000000",
        low: "30.000000",
        average: "30.000000",
        close: "30.000000",
        trades: 100,
        tradedQuantity: 10_000,
      }),
    ]);
  }
  const series = [
    { ticker: callLow, strike: "30.00000000", price: "1.500000" },
    { ticker: callHigh, strike: "32.00000000", price: "0.700000" },
  ];
  await db.insert(optionSeries).values(
    series.map(({ ticker, strike }) => ({
      isin: `ISIN-${ticker}`,
      ticker,
      underlying,
      right: "call" as const,
      strike,
      expiry,
      style: "european" as const,
      asOf: new Date(`${tradedAgo(traded.length)}T13:00:00.000Z`),
    })),
  );
  await ensureMonthlyPartition(db, "option_daily_prices", optionSession);
  await db.insert(optionDailyPrices).values(
    series.map(({ ticker, strike, price }) => ({
      ticker,
      session: optionSession,
      asOf: new Date(`${optionSession}T20:00:00.000Z`),
      right: "call" as const,
      strike,
      expiry,
      average: price,
      close: price,
      trades: 9,
      tradedQuantity: 900,
    })),
  );
}

async function newUser(): Promise<CurrentUser> {
  const email = `fetha-operation-reading-${crypto.randomUUID()}@example.com`;
  emails.push(email);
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
  await new RiskProfileRepository(getDb(), row).declare(
    riskProfileSchema.parse({
      declaredCapital: 100_000_000,
      limits: {
        maxLossPerOperation: "1",
        maxExposurePerOperation: "1",
        maxOpenOperations: 50,
        maxPremiumBought: "1",
      },
    }),
  );
  return row;
}

async function holdSpread(owner: CurrentUser, { underlying, callLow, callHigh }: Market) {
  const { operationId } = await seedOperation(getDb(), owner, [
    { ticker: callLow, side: "buy", quantity: 100, price: "1.200000", session: openedAt, expiry },
    { ticker: callHigh, side: "sell", quantity: 100, price: "0.600000", session: openedAt, expiry },
  ]);
  if (!underlying) throw new Error("no underlying");
  return operationId;
}

function spreadLegs({ callLow, callHigh }: Market): ContemplatedLeg[] {
  const quantity = quantitySchema.parse(100);
  return [
    { role: "call", side: "buy", ticker: callLow, quantity },
    { role: "call", side: "sell", ticker: callHigh, quantity },
  ];
}

function quoted(view: MarketView, prices: { ticker: Ticker; price: string }[]): MarketView {
  return {
    ...view,
    quotes: prices.map(({ ticker, price }) => ({
      ticker,
      asOf: instant,
      last: decimal(price),
      bid: null,
      ask: null,
    })),
  };
}

const typedAll = ({ underlying, callLow, callHigh }: Market) => [
  { ticker: underlying, price: decimal("31.5") },
  { ticker: callLow, price: decimal("2") },
  { ticker: callHigh, price: decimal("0.9") },
];

async function marketRows(): Promise<number[]> {
  const db = getDb();
  const tickers = [PLAIN, SPLIT, BEFORE].flatMap((m) => [m.underlying, m.callLow, m.callHigh]);
  return [
    (await db.select().from(candles).where(inArray(candles.ticker, tickers))).length,
    (await db.select().from(optionDailyPrices).where(inArray(optionDailyPrices.ticker, tickers)))
      .length,
    (await db.select().from(optionSeries).where(inArray(optionSeries.ticker, tickers))).length,
  ];
}

beforeAll(async () => {
  const db = getDb();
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
  await seedMarket(PLAIN);
  await seedMarket(SPLIT);
  const exDate = tradedAgo(2);
  await seedMarket(BEFORE, tradedAgo(3));
  for (const { underlying } of [SPLIT, BEFORE]) {
    await db.insert(corporateActionFactors).values({
      ticker: underlying,
      exDate,
      asOf: new Date(`${exDate}T13:00:00.000Z`),
      factor: "0.50000000",
    });
  }
}, 120_000);

afterAll(async () => {
  const db = getDb();
  for (const email of emails) await deleteTestUser(db, email);
  for (const { underlying, callLow, callHigh } of [PLAIN, SPLIT, BEFORE]) {
    await db
      .delete(optionDailyPrices)
      .where(inArray(optionDailyPrices.ticker, [callLow, callHigh]));
    await db.delete(optionSeries).where(eq(optionSeries.underlying, underlying));
    await db.delete(candles).where(eq(candles.ticker, underlying));
    await db.delete(corporateActionFactors).where(eq(corporateActionFactors.ticker, underlying));
  }
  if (seededSessions.length > 0) {
    await db.delete(tradingSessions).where(inArray(tradingSessions.date, seededSessions));
  }
});

async function directPricing(
  underlying: Ticker,
  legs: ContemplatedLeg[],
  quotes: ReturnType<typeof typedAll>,
) {
  if (!currentUser) throw new Error("test setup: nobody signed in");
  const riskProfile = await new RiskProfileRepository(getDb(), currentUser).current();
  if (!riskProfile) throw new Error("test setup: no risk profile");
  const view = await buildOperationMarketView(getDb(), underlying, instant);
  const result = await engine.priceOperation({
    view: quoted(view, quotes),
    at: instant,
    legs,
    openOperationCount: 0,
    riskProfile,
  });
  if (!result.ok) throw new Error(result.error.code);
  return { view, pricing: result.value };
}

describe("typed prices on stored market data", () => {
  it("readOperationNow equals the engine called directly with the same quotes and writes nothing", async () => {
    currentUser = await newUser();
    const before = await marketRows();
    const typed = typedAll(PLAIN);

    const result = await readOperationNow({
      underlying: PLAIN.underlying,
      legs: spreadLegs(PLAIN),
      typed,
    });

    const { pricing } = await directPricing(PLAIN.underlying, spreadLegs(PLAIN), typed);
    expect(result.status === "ok" && result.reading.pricing).toEqual(pricing);
    expect(result.status === "ok" && result.reading.prices.map((price) => price.close)).toEqual([
      { price: "30.000000", session: lastSession },
      { price: "1.500000", session: lastSession },
      { price: "0.700000", session: lastSession },
    ]);
    expect(await marketRows()).toEqual(before);
  });

  it("asks for the option's price, or prices it, from the spot alone", async () => {
    currentUser = await newUser();

    const result = await readOperationNow({
      underlying: PLAIN.underlying,
      legs: spreadLegs(PLAIN),
      typed: [{ ticker: PLAIN.underlying, price: decimal("31.5") }],
    });

    expect(result.status === "ok" && result.reading.prices.map((price) => price.origin)).toEqual([
      "typed",
      "estimated",
      "estimated",
    ]);
  });

  it("asks for the other prices when a spread has one option typed and no spot", async () => {
    currentUser = await newUser();
    const id = await holdSpread(currentUser, PLAIN);
    const typed = [{ ticker: PLAIN.callLow, price: decimal("2") }];

    const fresh = await readOperationNow({
      underlying: PLAIN.underlying,
      legs: spreadLegs(PLAIN),
      typed,
    });
    const held = await readHeldOperationNow({ operation: await getMyHeldOperation(id), typed });

    expect(fresh).toEqual({ status: "other_prices_needed" });
    expect(held).toEqual({ status: "other_prices_needed" });
  });

  it("a held operation's result so far is markToMarket's at the typed prices", async () => {
    currentUser = await newUser();
    const id = await holdSpread(currentUser, PLAIN);
    const held = await getMyHeldOperation(id);
    const typed = typedAll(PLAIN);
    const before = await marketRows();

    const result = await readHeldOperationNow({ operation: held, typed });

    const { view } = await directPricing(PLAIN.underlying, spreadLegs(PLAIN), typed);
    const operation: Operation = {
      id,
      underlying: held.underlying,
      legs: held.legs,
      expiry: held.expiry,
      openedAt: held.openedAt,
      strategyVersionId: null,
      rolledFrom: null,
    };
    const marked = await engine.markToMarket({
      view: quoted(view, typed),
      at: instant,
      positions: [],
      operations: [operation],
      cash: centavosSchema.parse(0),
    });
    if (result.status !== "ok" || !marked.ok) throw new Error("expected values");
    expect(result.unrealizedPnl).toBe(marked.value.operations[0]?.unrealizedPnl);
    // (2 - 1.2) * 100 bought and (0.6 - 0.9) * 100 sold, in centavos.
    expect(result.unrealizedPnl).toBe(5000);
    expect(result.atEntry).toMatchObject({ kind: "priced", pricing: { maxLoss: 6000 } });
    expect(await marketRows()).toEqual(before);
  });

  it("prices the effective position of a held operation after a split", async () => {
    currentUser = await newUser();
    const id = await holdSpread(currentUser, SPLIT);
    const held = await getMyHeldOperation(id);

    const result = await readHeldOperationNow({ operation: held });

    if (result.status !== "ok") throw new Error(result.status);
    expect(held.legs.map((leg) => leg.quantity)).toEqual([200, 200]);
    expect(held.basisAt).not.toBe(held.openedAt);
    expect(result.reading.pricing.legs.map((leg) => leg.leg.quantity)).toEqual([200, 200]);
    // No re-struck series was listed, so the old strike cannot be drawn against the new premiums.
    expect(result.atEntry).toEqual({ kind: "adjusted" });
    expect(result.unrealizedPnl).not.toBeNull();
  });

  it("after a split, asks for option prices closed before the ex-date and takes typed ones", async () => {
    currentUser = await newUser();
    const id = await holdSpread(currentUser, BEFORE);
    const held = await getMyHeldOperation(id);
    const spot = { ticker: BEFORE.underlying, price: decimal("15.5") };

    const spotOnly = await readHeldOperationNow({ operation: held, typed: [spot] });
    const all = await readHeldOperationNow({
      operation: held,
      typed: [
        spot,
        { ticker: BEFORE.callLow, price: decimal("1") },
        { ticker: BEFORE.callHigh, price: decimal("0.4") },
      ],
    });

    expect(spotOnly).toEqual({ status: "option_price_needed" });
    if (all.status !== "ok") throw new Error(all.status);
    expect(all.reading.pricing.legs.map((leg) => [leg.leg.quantity, leg.price])).toEqual([
      [200, "1"],
      [200, "0.4"],
    ]);
    // Entries 1,20 and 0,60 become 0,60 and 0,30 on 200: (1 - 0,6) 200 - (0,4 - 0,3) 200.
    expect(all.unrealizedPnl).toBe(6000);
  });
});
