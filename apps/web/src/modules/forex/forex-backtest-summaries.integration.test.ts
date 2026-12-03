import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { forexBacktestSummarySchema, type ForexBacktestSummary } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { ForexBacktestSummariesRepository } from "./forex-backtest-summaries-repository";
import { ForexDataExport } from "./data-export";
import { ForexRepository } from "./forex-repository";
import { forexBacktestSummaries, forexBackfillState } from "./schema";
import type { ForexHourlyBar } from "./forex-types";

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-forex-summaries-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Forex Summaries Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

function bar(time: string, close: string): ForexHourlyBar {
  return {
    time,
    mid: { open: close, high: close, low: close, close } as ForexHourlyBar["mid"],
    bid: null,
    ask: null,
    volume: null,
  };
}

const METRICS = {
  sessions: 10,
  operations: 1,
  totalReturn: "0.01",
  cagr: null,
  maxDrawdown: "0.00",
  sharpe: null,
  winRate: null,
  profitFactor: null,
  exposure: "0.1",
  stopOuts: 0,
  spread: { currency: "USD" as const, minorUnits: 100 },
  slippage: { currency: "USD" as const, minorUnits: 0 },
  swap: { currency: "USD" as const, minorUnits: 0 },
};

function fixtureSummary(
  overrides: Partial<{ period: { from: string; to: string } }> = {},
): ForexBacktestSummary {
  return forexBacktestSummarySchema.parse({
    period: { from: "2026-11-02", to: "2026-12-02" },
    dataThrough: "2026-12-02T22:00:00.000Z",
    config: {
      capitalMinor: 1_000_000,
      currency: "USD",
      fraction: "0.02",
      spreadPips: "1",
      slippagePips: "0.5",
      swapRatesGiven: false,
    },
    metrics: METRICS,
    walkForward: [],
    operations: 1,
    missedEntries: 0,
    notes: [],
    ...overrides,
  });
}

describe("ForexBacktestSummariesRepository", () => {
  it("upserts, then reads the replaced row, not a second one", async () => {
    const db = getDb();
    const owner = await newUser("upsert");
    const repository = new ForexBacktestSummariesRepository(db, owner);

    const first = await repository.upsert(
      {
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        source: "twelve_data",
        definitionDigest: "def-1",
        settingsDigest: "settings-1",
        summary: fixtureSummary(),
        engineVersion: "0.21.0",
      },
      new Date("2026-12-02T22:05:00Z"),
    );
    expect(first.definitionDigest).toBe("def-1");

    const second = await repository.upsert(
      {
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        source: "twelve_data",
        definitionDigest: "def-2",
        settingsDigest: "settings-1",
        summary: fixtureSummary({ period: { from: "2026-11-09", to: "2026-12-02" } }),
        engineVersion: "0.21.0",
      },
      new Date("2026-12-02T22:05:00Z"),
    );
    expect(second.definitionDigest).toBe("def-2");

    const stored = await repository.read("fx-trend-sma-50-200", "EURUSD");
    expect(stored?.definitionDigest).toBe("def-2");
    expect(stored?.summary.period.from).toBe("2026-11-09");
  });

  it("stamps computedAt with the given now, not the time the write lands", async () => {
    const db = getDb();
    const owner = await newUser("upsert-now");
    const repository = new ForexBacktestSummariesRepository(db, owner);
    const now = new Date("2026-12-02T22:05:00Z");

    const stored = await repository.upsert(
      {
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        source: "twelve_data",
        definitionDigest: "def-1",
        settingsDigest: "settings-1",
        summary: fixtureSummary(),
        engineVersion: "0.21.0",
      },
      now,
    );
    expect(stored.computedAt).toEqual(now);
    expect((await repository.read("fx-trend-sma-50-200", "EURUSD"))?.computedAt).toEqual(now);

    const all = await db
      .select()
      .from(forexBacktestSummaries)
      .where(
        and(eq(forexBacktestSummaries.userId, owner.id), eq(forexBacktestSummaries.pair, "EURUSD")),
      );
    expect(all).toHaveLength(1);
  });

  it("reads a row that no longer parses as absent", async () => {
    const db = getDb();
    const owner = await newUser("unparseable");
    const repository = new ForexBacktestSummariesRepository(db, owner);
    await db.insert(forexBacktestSummaries).values({
      userId: owner.id,
      strategyId: "fx-trend-sma-50-200",
      pair: "EURUSD",
      source: "twelve_data",
      definitionDigest: "def-1",
      settingsDigest: "settings-1",
      periodFrom: "2026-11-02",
      periodTo: "2026-12-02",
      dataThrough: new Date("2026-12-02T22:00:00Z"),
      summary: { broken: true } as unknown as ForexBacktestSummary,
      engineVersion: "0.21.0",
    });

    expect(await repository.read("fx-trend-sma-50-200", "EURUSD")).toBeNull();
    expect(await repository.readAll()).toEqual([]);
  });

  it("the export includes every summary", async () => {
    const db = getDb();
    const owner = await newUser("export");
    const repository = new ForexBacktestSummariesRepository(db, owner);
    await repository.upsert(
      {
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        source: "twelve_data",
        definitionDigest: "def-1",
        settingsDigest: "settings-1",
        summary: fixtureSummary(),
        engineVersion: "0.21.0",
      },
      new Date("2026-12-02T22:05:00Z"),
    );

    const document = await new ForexDataExport(db, owner).tables();
    expect(document.forex_backtest_summaries).toEqual([
      expect.objectContaining({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" }),
    ]);
  });

  it("deleting the account cascades to its summaries", async () => {
    const db = getDb();
    const owner = await newUser("cascade");
    const repository = new ForexBacktestSummariesRepository(db, owner);
    await repository.upsert(
      {
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        source: "twelve_data",
        definitionDigest: "def-1",
        settingsDigest: "settings-1",
        summary: fixtureSummary(),
        engineVersion: "0.21.0",
      },
      new Date("2026-12-02T22:05:00Z"),
    );

    await deleteTestUser(db, owner.email);

    expect(
      await db
        .select()
        .from(forexBacktestSummaries)
        .where(eq(forexBacktestSummaries.userId, owner.id)),
    ).toEqual([]);
  });

  it("is purged when the key is removed, same as the backfill state", async () => {
    const db = getDb();
    const owner = await newUser("purge-key");
    const forexRepository = new ForexRepository(db, owner);
    const summariesRepository = new ForexBacktestSummariesRepository(db, owner);
    await forexRepository.saveKey("twelve_data", "a-twelve-data-key-value", "test-secret");
    await forexRepository.upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-02T21:00:00.000Z", "1.1"),
    ]);
    await forexRepository.markExhausted(
      "twelve_data",
      "EURUSD",
      new Date("2024-01-01T00:00:00Z"),
      new Date(),
    );
    await summariesRepository.upsert(
      {
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        source: "twelve_data",
        definitionDigest: "def-1",
        settingsDigest: "settings-1",
        summary: fixtureSummary(),
        engineVersion: "0.21.0",
      },
      new Date("2026-12-02T22:05:00Z"),
    );

    await forexRepository.removeKey("twelve_data");

    expect(await summariesRepository.read("fx-trend-sma-50-200", "EURUSD")).toBeNull();
    expect(
      await db.select().from(forexBackfillState).where(eq(forexBackfillState.userId, owner.id)),
    ).toEqual([]);
  });

  it("is purged when the pair leaves the list, same as the backfill state", async () => {
    const db = getDb();
    const owner = await newUser("purge-pair");
    const forexRepository = new ForexRepository(db, owner);
    const summariesRepository = new ForexBacktestSummariesRepository(db, owner);
    await forexRepository.saveKey("twelve_data", "a-twelve-data-key-value", "test-secret");
    await forexRepository.setPairs(["EURUSD", "USDJPY"]);
    await summariesRepository.upsert(
      {
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        source: "twelve_data",
        definitionDigest: "def-1",
        settingsDigest: "settings-1",
        summary: fixtureSummary(),
        engineVersion: "0.21.0",
      },
      new Date("2026-12-02T22:05:00Z"),
    );

    await forexRepository.setPairs(["USDJPY"]);

    expect(await summariesRepository.read("fx-trend-sma-50-200", "EURUSD")).toBeNull();
  });

  it("user A cannot read, write or purge user B's summary", async () => {
    const db = getDb();
    const ownerA = await newUser("isolation-a");
    const ownerB = await newUser("isolation-b");
    const repoA = new ForexBacktestSummariesRepository(db, ownerA);
    const repoB = new ForexBacktestSummariesRepository(db, ownerB);
    const forexRepoA = new ForexRepository(db, ownerA);
    await repoB.upsert(
      {
        strategyId: "fx-trend-sma-50-200",
        pair: "EURUSD",
        source: "twelve_data",
        definitionDigest: "def-b",
        settingsDigest: "settings-b",
        summary: fixtureSummary(),
        engineVersion: "0.21.0",
      },
      new Date("2026-12-02T22:05:00Z"),
    );

    expect(await repoA.read("fx-trend-sma-50-200", "EURUSD")).toBeNull();
    expect(await repoA.readAll()).toEqual([]);

    await forexRepoA.setPairs(["EURUSD"]);
    await forexRepoA.setPairs([]);
    expect((await repoB.read("fx-trend-sma-50-200", "EURUSD"))?.definitionDigest).toBe("def-b");

    await forexRepoA.saveKey("twelve_data", "a-key-value", "test-secret");
    await forexRepoA.removeKey("twelve_data");
    expect((await repoB.read("fx-trend-sma-50-200", "EURUSD"))?.definitionDigest).toBe("def-b");
  });
});
