import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, gt, inArray } from "drizzle-orm";
import {
  instantSchema,
  riskProfileSchema,
  tickerSchema,
  type RiskProfile,
  type Ticker,
} from "@fetha/contracts";

import { getDb, type Database } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import {
  cleanRadarFixture,
  SCAN_INDEX,
  seedRadarFixture,
  SESSIONS,
  type Scenario,
} from "@/db/test/radar-fixture";
import type { CurrentUser } from "@/modules/auth";
import { user } from "@/modules/auth/schema";
import { buildRadarView } from "@/modules/market-data";
import {
  candles,
  ingestionRuns,
  optionDailyPrices,
  optionSeries,
} from "@/modules/market-data/schema";
import { RiskProfileRepository } from "@/modules/portfolio/risk-profile-repository";
import { recipeById, recipes } from "@/modules/strategies";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";

import { priceRecipeLot } from "./read-underlying";

let currentUser: CurrentUser | null = null;

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));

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
    requireUser: (): Promise<CurrentUser> => {
      if (!currentUser) return Promise.reject(new actual.UnauthenticatedError());
      return Promise.resolve(currentUser);
    },
  };
});

const { findAssetOperations, recipeLotFor } = await import("./asset-operations");
const { findAssetOperationsAction } = await import("./asset-operations-actions");

const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 3).toUpperCase();
const ticker = (prefix: string): Ticker => tickerSchema.parse(`${prefix}${suffix}3`);

const NEWEST = SCAN_INDEX + 2;
const trend = (index: number) => 10 * (1 + 0.0015 * index) + 0.15 * Math.sin(index * 0.9);
const HOLDS: Scenario = {
  ticker: ticker("ZOH"),
  close: trend,
  iv: (index) => 0.5 - 0.002 * index,
  optionsTradeOn: () => true,
  ivPointOn: () => true,
};
// The price crashes while implied volatility keeps falling: only the average fails.
const CRASHED: Scenario = {
  ...HOLDS,
  ticker: ticker("ZOC"),
  close: (index) => (index <= SCAN_INDEX ? trend(index) : 5 + 0.01 * index),
};
const IV_GAP: Scenario = {
  ...HOLDS,
  ticker: ticker("ZOG"),
  ivPointOn: (index) => index !== NEWEST - 5,
};
// Options traded at the newest close only: far below the radar's liquidity rule.
const THIN: Scenario = {
  ...HOLDS,
  ticker: ticker("ZOT"),
  optionsTradeOn: (index) => index === NEWEST,
};
const NO_OPTIONS: Scenario = { ...HOLDS, ticker: ticker("ZON") };
const STALE: Scenario = { ...HOLDS, ticker: ticker("ZOS") };

const BULL_CALL = "bull-call-spread-low-iv";
const LONG_CALL = "long-call-low-iv";

function afterClose(index: number): Date {
  return new Date(`${SESSIONS[index] ?? ""}T21:00:00.000Z`);
}

const NOW = afterClose(NEWEST);
let ingestionRunId = "";

function profile(capital: number, maxOpenOperations = 50): RiskProfile {
  return riskProfileSchema.parse({
    declaredCapital: capital,
    limits: {
      maxLossPerOperation: "0.02",
      maxExposurePerOperation: "1",
      maxOpenOperations,
      maxPremiumBought: "1",
    },
  });
}

const LOT_EMAIL = `fetha-recipe-lot-${crypto.randomUUID()}@example.com`;
const createdEmails: string[] = [];

async function insertUser(label: string): Promise<CurrentUser> {
  const email = `fetha-asset-operations-${label}-${crypto.randomUUID()}@example.com`;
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

beforeAll(async () => {
  await seedRadarFixture([HOLDS, CRASHED, IV_GAP, THIN, NO_OPTIONS, STALE]);
  const db = getDb();
  const bare = await db
    .select({ ticker: optionSeries.ticker })
    .from(optionSeries)
    .where(eq(optionSeries.underlying, NO_OPTIONS.ticker));
  await db.delete(optionDailyPrices).where(
    inArray(
      optionDailyPrices.ticker,
      bare.map((row) => row.ticker),
    ),
  );
  await db.delete(optionSeries).where(eq(optionSeries.underlying, NO_OPTIONS.ticker));
  await db
    .delete(candles)
    .where(and(eq(candles.ticker, STALE.ticker), gt(candles.session, SESSIONS[SCAN_INDEX] ?? "")));
  const [run] = await db
    .insert(ingestionRuns)
    .values({
      source: "cotahist",
      session: SESSIONS[NEWEST] ?? "",
      status: "succeeded",
      startedAt: afterClose(NEWEST),
      finishedAt: afterClose(NEWEST),
    })
    .returning({ id: ingestionRuns.id });
  ingestionRunId = run?.id ?? "";
}, 240_000);

afterEach(async () => {
  currentUser = null;
  vi.useRealTimers();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(getDb(), email);
  }
});

afterAll(async () => {
  await getDb().delete(ingestionRuns).where(eq(ingestionRuns.id, ingestionRunId));
  await cleanRadarFixture();
});

async function find(
  asset: Ticker,
  overrides: Partial<Parameters<typeof findAssetOperations>[2]> = {},
) {
  return findAssetOperations(getDb(), asset, {
    riskProfile: null,
    openOperationCount: 0,
    now: NOW,
    deadlineAt: Number.MAX_SAFE_INTEGER,
    ...overrides,
  });
}

async function operationsOf(asset: Ticker, overrides: Parameters<typeof find>[1] = {}) {
  const outcome = await find(asset, overrides);
  if (outcome.status !== "ok") throw new Error(`unexpected ${outcome.status}`);
  return outcome.operations;
}

describe("findAssetOperations (#469)", () => {
  it("lists a recipe that holds with the engine's own max loss and gain", async () => {
    const operations = await operationsOf(HOLDS.ticker);
    const card = operations.holding.find((entry) => entry.recipeId === BULL_CALL);

    const view = await buildRadarView(
      getDb(),
      HOLDS.ticker,
      new Date(`${SESSIONS[NEWEST] ?? ""}T20:00:00.000Z`),
    );
    const recipe = recipeById(BULL_CALL);
    if (!recipe) throw new Error("recipe left the book");
    const lot = await priceRecipeLot({
      recipe,
      view,
      ticker: HOLDS.ticker,
      at: instantSchema.parse(`${SESSIONS[NEWEST] ?? ""}T20:00:00.000Z`),
    });

    expect(operations.close).toBe(SESSIONS[NEWEST]);
    expect(operations.recipesChecked).toBe(recipes.length);
    expect(card?.kind).toBe("structure");
    expect(card?.maxLoss).toBe(lot?.pricing.maxLoss);
    expect(card?.maxGain).toBe(lot?.pricing.maxGain);
  }, 120_000);

  it("names the failed average and not the IV rank for the crashed asset", async () => {
    const operations = await operationsOf(CRASHED.ticker);
    const row = operations.notHolding.find((entry) => entry.recipeId === BULL_CALL);
    const texts = row?.conditions.flat().map((line) => line.text) ?? [];

    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("50");
    expect(texts[0]).not.toContain("IV");
    expect(operations.holding.map((entry) => entry.recipeId)).not.toContain(BULL_CALL);
  }, 120_000);

  it("names the IV rank as missing data, never as a failed rule", async () => {
    const operations = await operationsOf(IV_GAP.ticker);
    const row = operations.notEvaluable.find((entry) => entry.recipeId === LONG_CALL);
    const texts = row?.conditions.flat().map((line) => line.text) ?? [];

    expect(texts).toEqual(["Ranking de IV (63 sessões) < 50"]);
    expect(operations.notHolding.map((entry) => entry.recipeId)).not.toContain(LONG_CALL);
  }, 120_000);

  it("still evaluates an asset outside the radar's liquidity rule", async () => {
    const operations = await operationsOf(THIN.ticker);

    expect(operations.recipesChecked).toBe(recipes.length);
    expect(operations.holding.map((entry) => entry.recipeId)).toContain(LONG_CALL);
  }, 120_000);

  it("says an asset has no listed options", async () => {
    await expect(find(NO_OPTIONS.ticker)).resolves.toEqual({
      status: "no_options",
      close: SESSIONS[NEWEST],
      registryBehindSince: null,
    });
  }, 120_000);

  it("says since when the option registry trails the close", async () => {
    const [run] = await getDb()
      .insert(ingestionRuns)
      .values({
        source: "instruments",
        session: SESSIONS[SCAN_INDEX] ?? "",
        status: "succeeded",
        startedAt: afterClose(SCAN_INDEX),
        finishedAt: afterClose(SCAN_INDEX),
      })
      .returning({ id: ingestionRuns.id });
    try {
      const operations = await operationsOf(HOLDS.ticker);
      expect(operations.registryBehindSince).toBe(SESSIONS[SCAN_INDEX]);
      await expect(find(NO_OPTIONS.ticker)).resolves.toMatchObject({
        registryBehindSince: SESSIONS[SCAN_INDEX],
      });
    } finally {
      await getDb()
        .delete(ingestionRuns)
        .where(eq(ingestionRuns.id, run?.id ?? ""));
    }
  }, 120_000);

  it("prices nothing for an asset whose last candle trails the market's", async () => {
    await expect(find(STALE.ticker)).resolves.toEqual({
      status: "stale",
      lastClose: SESSIONS[SCAN_INDEX],
      newestClose: SESSIONS[NEWEST],
    });
    await expect(recipeLotFor(getDb(), LOT_EMAIL, STALE.ticker, LONG_CALL, NOW)).resolves.toEqual({
      structureId: "long-call",
      legs: null,
    });
  }, 120_000);

  it("says there is no data for a ticker with no candle", async () => {
    await expect(find(ticker("ZOX"))).resolves.toEqual({ status: "no_data" });
  });

  it("carries the limits the lot breaches with the operations already open", async () => {
    const operations = await operationsOf(HOLDS.ticker, {
      riskProfile: profile(10_000_000, 1),
      openOperationCount: 1,
    });
    const card = operations.holding.find((entry) => entry.recipeId === BULL_CALL);

    expect(card?.alerts).toContainEqual(
      expect.objectContaining({
        kind: "limit_breach",
        breach: expect.objectContaining({ limit: "maxOpenOperations" }) as unknown,
      }),
    );
  }, 120_000);

  it("stops at a deadline already past and says so", async () => {
    const operations = await operationsOf(HOLDS.ticker, { deadlineAt: 0 });

    expect(operations.timedOut).toBe(true);
    expect(operations.recipesChecked).toBe(0);
    expect(operations.holding).toHaveLength(0);
  }, 120_000);

  it("gives the builder link the same legs as the card", async () => {
    const operations = await operationsOf(HOLDS.ticker);
    const card = operations.holding.find((entry) => entry.recipeId === BULL_CALL);
    const lot = await recipeLotFor(getDb(), LOT_EMAIL, HOLDS.ticker, BULL_CALL, NOW);

    expect(lot?.structureId).toBe("bull-call-spread");
    expect(lot?.legs).toEqual(card?.legs);
    await expect(
      recipeLotFor(getDb(), LOT_EMAIL, HOLDS.ticker, "no-such-recipe", NOW),
    ).resolves.toBeNull();
  }, 120_000);
});

describe("recipeLotFor (#469)", () => {
  it("fills no legs once an account asks too often", async () => {
    const email = `fetha-recipe-lot-${crypto.randomUUID()}@example.com`;
    const lots = [];
    for (let attempt = 0; attempt < 31; attempt += 1) {
      lots.push(await recipeLotFor(getDb(), email, NO_OPTIONS.ticker, LONG_CALL, NOW));
    }
    await recipeLotFor(getDb(), email, HOLDS.ticker, "no-such-recipe", NOW);

    await expect(recipeLotFor(getDb(), email, HOLDS.ticker, LONG_CALL, NOW)).resolves.toEqual({
      structureId: "long-call",
      legs: null,
    });
    expect(lots).toHaveLength(31);
  }, 120_000);
});

describe("findAssetOperationsAction (#469)", () => {
  async function runAs(person: CurrentUser, asset: string) {
    currentUser = person;
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    const outcome = await findAssetOperationsAction(asset);
    vi.useRealTimers();
    return outcome;
  }

  it("applies only the caller's risk profile (isolation)", async () => {
    const owner = await insertUser("owner");
    const other = await insertUser("other");
    await new RiskProfileRepository(getDb(), owner).declare(profile(100));

    const asOwner = await runAs(owner, HOLDS.ticker);
    const asOther = await runAs(other, HOLDS.ticker);
    if (asOwner.status !== "ok" || asOther.status !== "ok") throw new Error("expected ok");

    expect(asOwner.operations.usingDefaultProfile).toBe(false);
    expect(asOwner.operations.holding).toHaveLength(0);
    expect(asOwner.operations.heldButOut).toContainEqual(
      expect.objectContaining({ recipeId: BULL_CALL, reason: "exceeds_capital" }),
    );
    expect(asOther.operations.usingDefaultProfile).toBe(true);
    expect(asOther.operations.holding.map((entry) => entry.recipeId)).toContain(BULL_CALL);
  }, 240_000);

  it("refuses an unauthenticated caller", async () => {
    await expect(findAssetOperationsAction(HOLDS.ticker)).rejects.toThrow();
  });

  it("refuses a malformed ticker and a market index", async () => {
    const person = await insertUser("invalid");

    await expect(runAs(person, "petr 4")).resolves.toEqual({ status: "error", error: "invalid" });
    await expect(runAs(person, "IBOV11")).resolves.toEqual({ status: "error", error: "invalid" });
  });

  it("limits one account to 6 checks a minute", async () => {
    const person = await insertUser("rate");

    const outcomes = [];
    for (let attempt = 0; attempt < 7; attempt += 1) {
      outcomes.push(await runAs(person, NO_OPTIONS.ticker));
    }

    expect(outcomes.slice(0, 6).every((outcome) => outcome.status === "no_options")).toBe(true);
    expect(outcomes[6]).toEqual({ status: "error", error: "rate_limited" });
  }, 120_000);
});
