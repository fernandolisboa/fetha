import { readFileSync } from "node:fs";

import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";

import { TWELVE_DATA_BASIC_LIMITS } from "./adapters/twelve-data/provider";
import { ForexRepository } from "./forex-repository";
import { type ForexHourlyBar, forexInstrumentSpecSchema } from "./forex-types";
import { planRefresh } from "./refresh-plan";
import { refreshForexData } from "./refresh";
import { DEFAULT_STUDY_SETTINGS } from "./study-settings";
import { forexCandles, forexProviderCalls, forexSettings } from "./schema";

const SECRET = "secret-for-forex-tests-0123456789-abcdefghijkl";
const KEY_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";
const KEY_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbb2222";
const NOW = new Date("2026-12-02T22:56:00Z");

function fixture(path: string): unknown {
  return JSON.parse(readFileSync(new URL(`./adapters/${path}`, import.meta.url), "utf8"));
}

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<{ id: string }> {
  const email = `fetha-forex-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Forex Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning({ id: user.id });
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

function twelveDataFetch() {
  return vi.fn<typeof fetch>(() =>
    Promise.resolve(Response.json(fixture("twelve-data/fixtures/time-series-eurusd-1h.json"))),
  );
}

function authorizationsOf(fetchImpl: ReturnType<typeof twelveDataFetch>): string[] {
  return fetchImpl.mock.calls.map(
    ([, init]) => (init?.headers as Record<string, string>).Authorization ?? "",
  );
}

describe("forex isolation", () => {
  it("user A cannot read, use or remove user B's keys", async () => {
    const db = getDb();
    const userA = await newUser("keys-a");
    const userB = await newUser("keys-b");
    await new ForexRepository(db, userB).saveKey("twelve_data", KEY_B, SECRET);

    const repoA = new ForexRepository(db, userA);
    expect(await repoA.readKey("twelve_data", SECRET)).toEqual({ status: "none" });
    expect((await repoA.settings(SECRET)).twelveData.configured).toBe(false);
    await repoA.removeKey("twelve_data");

    expect(await new ForexRepository(db, userB).readKey("twelve_data", SECRET)).toEqual({
      status: "ok",
      key: KEY_B,
    });
  });

  it("a key's ciphertext moved into another user's row fails closed", async () => {
    const db = getDb();
    const userA = await newUser("moved-a");
    const userB = await newUser("moved-b");
    await new ForexRepository(db, userB).saveKey("twelve_data", KEY_B, SECRET);
    const [row] = await db
      .select({ ciphertext: forexSettings.twelveDataKeyCiphertext })
      .from(forexSettings)
      .where(eq(forexSettings.userId, userB.id));
    await db.insert(forexSettings).values({
      userId: userA.id,
      twelveDataKeyCiphertext: row?.ciphertext ?? null,
      twelveDataKeyLast4: "2222",
    });

    expect(await new ForexRepository(db, userA).readKey("twelve_data", SECRET)).toEqual({
      status: "unreadable",
    });
  });

  it("user A never sees, counts or purges user B's cached bars", async () => {
    const db = getDb();
    const userA = await newUser("bars-a");
    const userB = await newUser("bars-b");
    await new ForexRepository(db, userB).upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-02T20:00:00.000Z", "1.08"),
    ]);

    const repoA = new ForexRepository(db, userA);
    expect(await repoA.hourlyBars("twelve_data", "EURUSD")).toEqual([]);
    expect(await repoA.coverage("twelve_data")).toEqual([]);
    expect(await repoA.pairStates("twelve_data", ["EURUSD"])).toEqual([
      { pair: "EURUSD", latestBar: null },
    ]);
    await repoA.removeKey("twelve_data");
    await repoA.prune(NOW, new Date("2030-01-01T00:00:00Z"));

    expect(await new ForexRepository(db, userB).hourlyBars("twelve_data", "EURUSD")).toHaveLength(
      1,
    );
  });

  it("user A never sees or replaces user B's pair rules or credit log", async () => {
    const db = getDb();
    const userA = await newUser("specs-a");
    const userB = await newUser("specs-b");
    const repoB = new ForexRepository(db, userB);
    await repoB.replaceSpecs(
      [
        forexInstrumentSpecSchema.parse({
          pair: "EURUSD",
          pipSize: "0.0001",
          displayPrecision: 5,
          minimumTradeSize: "1",
          marginRate: "0.0333",
          financing: null,
        }),
      ],
      NOW,
    );
    await repoB.recordCredits("twelve_data", 5, NOW);
    const states = [{ pair: "EURUSD" as const, latestBar: null }];

    const repoA = new ForexRepository(db, userA);
    expect(await repoA.specs()).toEqual([]);
    expect(await repoA.specsFetchedAt()).toBeNull();
    expect(await repoA.creditsUsedToday("twelve_data", NOW)).toBe(0);
    const reserved = await repoA.reserveCredits("twelve_data", NOW, (usage) => {
      expect(usage).toEqual({ lastMinute: 0, today: 0 });
      return planRefresh(states, NOW, usage, TWELVE_DATA_BASIC_LIMITS);
    });
    expect(reserved.fetch).toHaveLength(1);
    await repoA.replaceSpecs([], NOW);

    expect(await repoB.specs()).toEqual([expect.objectContaining({ pair: "EURUSD" })]);
    expect(await repoB.specsFetchedAt()).toEqual(NOW);
    expect(await repoB.creditsUsedToday("twelve_data", NOW)).toBe(5);
  });

  it("user A cannot write or read user B's study account", async () => {
    const db = getDb();
    const userA = await newUser("study-a");
    const userB = await newUser("study-b");
    const repoB = new ForexRepository(db, userB);
    await repoB.updateStudySettings({
      accountCurrency: "EUR",
      capitalMinor: 1_234_500,
      spreadPips: "1.5",
      pairOverrides: { EURUSD: { spreadPips: "0.9" } },
    });

    const repoA = new ForexRepository(db, userA);
    expect(await repoA.studySettings()).toEqual(DEFAULT_STUDY_SETTINGS);
    await repoA.updateStudySettings({ accountCurrency: "JPY", capitalMinor: 5, spreadPips: "9" });
    expect(await repoA.studySettings()).toMatchObject({ accountCurrency: "JPY", capitalMinor: 5 });

    expect(await repoB.studySettings()).toEqual({
      ...DEFAULT_STUDY_SETTINGS,
      accountCurrency: "EUR",
      capitalMinor: 1_234_500,
      spreadPips: "1.5",
      pairOverrides: { EURUSD: { spreadPips: "0.9" } },
    });
  });

  it("a refresh by user A fetches with A's key only, into A's cache only", async () => {
    const db = getDb();
    const userA = await newUser("refresh-a");
    const userB = await newUser("refresh-b");
    await new ForexRepository(db, userA).saveKey("twelve_data", KEY_A, SECRET);
    await new ForexRepository(db, userA).setPairs(["EURUSD"]);
    await new ForexRepository(db, userB).saveKey("twelve_data", KEY_B, SECRET);
    const fetchImpl = twelveDataFetch();

    await refreshForexData(db, userA, { fetchImpl, now: NOW, secret: SECRET });

    expect(authorizationsOf(fetchImpl)).toEqual([`apikey ${KEY_A}`]);
    expect(await new ForexRepository(db, userB).coverage("twelve_data")).toEqual([]);
    expect(await new ForexRepository(db, userA).coverage("twelve_data")).toEqual([
      expect.objectContaining({ pair: "EURUSD", bars: 5 }),
    ]);
  });
});

describe("refreshForexData", () => {
  it("makes no outbound request at all without a key", async () => {
    const db = getDb();
    const owner = await newUser("no-key");
    const fetchImpl = vi.fn<typeof fetch>();

    expect(await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET })).toEqual({
      status: "disabled",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("makes no request with a key that no longer opens, and says so", async () => {
    const db = getDb();
    const owner = await newUser("unreadable");
    await new ForexRepository(db, owner).saveKey("twelve_data", KEY_A, SECRET);
    const fetchImpl = vi.fn<typeof fetch>();

    expect(
      await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: `${SECRET}-rotated` }),
    ).toEqual({ status: "key_unreadable", source: "twelve_data" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("stores closed bars, books one credit per pair and skips a pair already current", async () => {
    const db = getDb();
    const owner = await newUser("twelve");
    const repository = new ForexRepository(db, owner);
    await repository.saveKey("twelve_data", KEY_A, SECRET);
    await repository.setPairs(["EURUSD"]);
    const fetchImpl = twelveDataFetch();

    const first = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });
    expect(first).toEqual({
      status: "ok",
      source: "twelve_data",
      pairs: [{ pair: "EURUSD", outcome: "updated", newBars: 5 }],
      specs: "not_offered",
    });
    expect(await repository.creditsUsedToday("twelve_data", NOW)).toBe(1);

    const second = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });
    expect(second).toMatchObject({ pairs: [{ pair: "EURUSD", outcome: "fresh" }] });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("defers pairs past the minute's credits instead of asking the provider", async () => {
    const db = getDb();
    const owner = await newUser("quota");
    const repository = new ForexRepository(db, owner);
    await repository.saveKey("twelve_data", KEY_A, SECRET);
    await repository.setPairs(["EURUSD", "GBPUSD", "USDJPY"]);
    await repository.recordCredits("twelve_data", 7, new Date(NOW.getTime() - 30_000));
    const fetchImpl = twelveDataFetch();

    const result = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      pairs: [
        { pair: "EURUSD", outcome: "updated" },
        { pair: "GBPUSD", outcome: "deferred" },
        { pair: "USDJPY", outcome: "deferred" },
      ],
    });
  });

  it("reads from OANDA when its token is saved, with both sides and the pairs' rules", async () => {
    const db = getDb();
    const owner = await newUser("oanda");
    const repository = new ForexRepository(db, owner);
    await repository.saveKey("twelve_data", KEY_A, SECRET);
    await repository.saveKey("oanda", "oanda-token-0123456789-abcdef", SECRET, "practice");
    await repository.setPairs(["EURUSD"]);
    const fetchImpl = vi.fn<typeof fetch>((input) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.endsWith("/v3/accounts")) {
        return Promise.resolve(Response.json(fixture("oanda/fixtures/accounts.json")));
      }
      if (url.includes("/instruments?")) {
        return Promise.resolve(Response.json(fixture("oanda/fixtures/instruments.json")));
      }
      return Promise.resolve(Response.json(fixture("oanda/fixtures/candles-eur-usd-h1.json")));
    });

    const result = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });

    expect(result).toMatchObject({ source: "oanda", specs: "updated" });
    const [first] = await repository.hourlyBars("oanda", "EURUSD");
    expect(first?.ask).toEqual({
      open: "1.08368",
      high: "1.08401",
      low: "1.08354",
      close: "1.08398",
    });
    expect(first?.volume).toBe(2112);
    expect((await repository.specs()).map((spec) => spec.pair)).toEqual(["EURUSD", "USDJPY"]);
    expect(await repository.creditsUsedToday("twelve_data", NOW)).toBe(0);

    expect(
      await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET }),
    ).toMatchObject({ specs: "fresh" });
    await repository.setPairs(["EURUSD", "GBPUSD"]);
    expect(
      await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET }),
    ).toMatchObject({ specs: "updated" });
  });

  it("drops a pair's cached bars and rules when it leaves the list", async () => {
    const db = getDb();
    const owner = await newUser("pairs");
    const repository = new ForexRepository(db, owner);
    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-02T20:00:00.000Z", "1.08"),
    ]);
    await repository.upsertHourlyBars("twelve_data", "GBPUSD", [
      bar("2026-12-02T20:00:00.000Z", "1.27"),
    ]);

    await repository.setPairs(["EURUSD"]);

    expect((await repository.coverage("twelve_data")).map((row) => row.pair)).toEqual(["EURUSD"]);
  });

  it("changing the account currency clears the capital in the same write", async () => {
    const db = getDb();
    const owner = await newUser("study-currency");
    const repository = new ForexRepository(db, owner);
    await repository.updateStudySettings({ capitalMinor: 1_000_000, riskFraction: "0.01" });

    await repository.updateStudySettings({ accountCurrency: "GBP" });

    expect(await repository.studySettings()).toMatchObject({
      accountCurrency: "GBP",
      capitalMinor: null,
      riskFraction: "0.01",
    });
  });

  it("a pair leaving the list takes its study overrides with it", async () => {
    const db = getDb();
    const owner = await newUser("study-pairs");
    const repository = new ForexRepository(db, owner);
    await repository.setPairs(["EURUSD", "GBPUSD"]);
    await repository.updateStudySettings({
      pairOverrides: { EURUSD: { spreadPips: "0.8" }, GBPUSD: { spreadPips: "1.4" } },
    });

    await repository.setPairs(["EURUSD"]);

    expect((await repository.studySettings()).pairOverrides).toEqual({
      EURUSD: { spreadPips: "0.8" },
    });
  });

  it("refuses a study override for a pair outside the list", async () => {
    const db = getDb();
    const owner = await newUser("study-unknown-pair");
    const repository = new ForexRepository(db, owner);
    await repository.setPairs(["EURUSD"]);

    expect(
      await repository.updateStudySettings({ pairOverrides: { NZDUSD: { spreadPips: "2" } } }),
    ).toEqual({ status: "error", error: "unknown_pair" });
    expect((await repository.studySettings()).pairOverrides).toEqual({});
  });

  it("the database refuses a study value past its bounds even without the schema", async () => {
    const db = getDb();
    const owner = await newUser("study-checks");
    await expect(
      db.insert(forexSettings).values({ userId: owner.id, spreadPips: "0" }),
    ).rejects.toThrow();
    await expect(
      db.insert(forexSettings).values({ userId: owner.id, riskFraction: "0.2" }),
    ).rejects.toThrow();
    await expect(
      db.insert(forexSettings).values({ userId: owner.id, accountCurrency: "XAU" }),
    ).rejects.toThrow();
  });

  it("stores a page that repeats an hour once, keeping the last", async () => {
    const db = getDb();
    const owner = await newUser("repeat");
    const repository = new ForexRepository(db, owner);

    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-02T20:00:00.000Z", "1.08"),
      bar("2026-12-02T20:00:00.000Z", "1.09"),
    ]);

    const bars = await repository.hourlyBars("twelve_data", "EURUSD");
    expect(bars.map((stored) => stored.mid.close)).toEqual(["1.09"]);
  });

  it("removing a key turns its provider off and drops what it fetched", async () => {
    const db = getDb();
    const owner = await newUser("remove");
    const repository = new ForexRepository(db, owner);
    await repository.saveKey("twelve_data", KEY_A, SECRET);
    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-02T20:00:00.000Z", "1.08"),
    ]);
    await repository.recordCredits("twelve_data", 1, NOW);

    await repository.removeKey("twelve_data");

    expect((await repository.settings(SECRET)).twelveData.configured).toBe(false);
    expect(
      await db
        .select()
        .from(forexCandles)
        .where(and(eq(forexCandles.userId, owner.id), eq(forexCandles.source, "twelve_data"))),
    ).toEqual([]);
    expect(
      await db.select().from(forexProviderCalls).where(eq(forexProviderCalls.userId, owner.id)),
    ).toEqual([]);
    const fetchImpl = vi.fn<typeof fetch>();
    expect(await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET })).toEqual({
      status: "disabled",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("reserveCredits", () => {
  it("never books more than the minute's credits across concurrent refreshes", async () => {
    const db = getDb();
    const owner = await newUser("race");
    const pairs = ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF"] as const;
    const states = pairs.map((pair) => ({ pair, latestBar: null }));

    const plans = await Promise.all(
      [0, 1, 2].map(() =>
        new ForexRepository(db, owner).reserveCredits("twelve_data", NOW, (usage) =>
          planRefresh(states, NOW, usage, TWELVE_DATA_BASIC_LIMITS),
        ),
      ),
    );

    const planned = plans.reduce((total, plan) => total + plan.fetch.length, 0);
    expect(planned).toBe(TWELVE_DATA_BASIC_LIMITS.perMinute);
    expect(await new ForexRepository(db, owner).creditsUsedToday("twelve_data", NOW)).toBe(
      TWELVE_DATA_BASIC_LIMITS.perMinute,
    );
  });
});
