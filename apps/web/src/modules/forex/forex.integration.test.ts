import { readFileSync } from "node:fs";

import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";

import { TWELVE_DATA_BASIC_LIMITS } from "./adapters/twelve-data/provider";
import { forexCandleSlots } from "./forex-calendar";
import { ForexRepository } from "./forex-repository";
import {
  DEFAULT_FOREX_PAIRS,
  type ForexHourlyBar,
  type ForexPair,
  forexInstrumentSpecSchema,
} from "./forex-types";
import { planRefresh } from "./refresh-plan";
import { refreshForexData } from "./refresh";
import { DEFAULT_STUDY_SETTINGS } from "./study-settings";
import { forexBackfillState, forexCandles, forexProviderCalls, forexSettings } from "./schema";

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

function requestUrl(input: RequestInfo | URL | undefined): URL {
  if (input === undefined) throw new Error("no request");
  return new URL(input instanceof Request ? input.url : input.toString());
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
      { pair: "EURUSD", latestBar: null, oldestBar: null, exhausted: false },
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
    const states = [
      { pair: "EURUSD" as const, latestBar: null, oldestBar: null, exhausted: false },
    ];

    const repoA = new ForexRepository(db, userA);
    expect(await repoA.specs()).toEqual([]);
    expect(await repoA.specsFetchedAt()).toBeNull();
    expect(await repoA.creditsUsedToday("twelve_data", NOW)).toBe(0);
    const reserved = await repoA.reserveCredits("twelve_data", NOW, (usage) => {
      expect(usage).toEqual({ lastMinute: 0, today: 0 });
      return planRefresh(states, NOW, usage, TWELVE_DATA_BASIC_LIMITS);
    });
    expect(reserved.requests).toHaveLength(1);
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

  it("the shell's placement read sees only the session user's key and pairs", async () => {
    const db = getDb();
    const userA = await newUser("placement-a");
    const userB = await newUser("placement-b");
    const repoA = new ForexRepository(db, userA);
    const repoB = new ForexRepository(db, userB);
    expect(await repoA.placement()).toEqual({ keySaved: false, pairs: [...DEFAULT_FOREX_PAIRS] });

    await repoB.saveKey("oanda", KEY_B, SECRET);
    await repoB.setPairs(["GBPJPY"]);
    expect(await repoB.placement()).toEqual({ keySaved: true, pairs: ["GBPJPY"] });
    expect(await repoA.placement()).toEqual({ keySaved: false, pairs: [...DEFAULT_FOREX_PAIRS] });

    await repoA.saveKey("twelve_data", KEY_A, "another-secret-the-key-no-longer-opens-with");
    expect(await repoA.placement()).toEqual({ keySaved: true, pairs: [...DEFAULT_FOREX_PAIRS] });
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

  it("stores closed bars, books one credit per request and asks a current pair only for older history", async () => {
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
      pairs: [
        {
          pair: "EURUSD",
          outcome: "updated",
          newBars: 5,
          deferred: null,
          history: { months: 0, complete: false },
        },
      ],
      specs: "not_offered",
      retryAfterSeconds: null,
    });
    expect(await repository.creditsUsedToday("twelve_data", NOW)).toBe(1);

    await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const second = requestUrl(fetchImpl.mock.calls[1]?.[0]);
    expect(second.searchParams.get("end_date")).toBe("2026-12-02T17:00:00");
    expect(second.searchParams.has("outputsize")).toBe(false);
    expect(await repository.creditsUsedToday("twelve_data", NOW)).toBe(2);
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

  it("two writers changing different pairs' overrides both land", async () => {
    const db = getDb();
    const owner = await newUser("study-overrides-race");
    const first = new ForexRepository(db, owner);
    const second = new ForexRepository(db, owner);
    await first.setPairs(["EURUSD", "GBPUSD", "USDJPY"]);
    await first.updateStudySettings({ pairOverrides: { USDJPY: { spreadPips: "1.1" } } });

    await Promise.all([
      first.updateStudySettings({ pairOverrides: { EURUSD: { spreadPips: "0.8" } } }),
      second.updateStudySettings({ pairOverrides: { GBPUSD: { spreadPips: "1.4" } } }),
    ]);
    await first.updateStudySettings({ pairOverrides: { USDJPY: null } });

    expect((await first.studySettings()).pairOverrides).toEqual({
      EURUSD: { spreadPips: "0.8" },
      GBPUSD: { spreadPips: "1.4" },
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
    await expect(
      db
        .insert(forexSettings)
        .values({ userId: owner.id, capitalMinor: Number.MAX_SAFE_INTEGER + 1 }),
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
    const states = pairs.map((pair) => ({
      pair,
      latestBar: null,
      oldestBar: null,
      exhausted: false,
    }));

    const plans = await Promise.all(
      [0, 1, 2].map(() =>
        new ForexRepository(db, owner).reserveCredits("twelve_data", NOW, (usage) =>
          planRefresh(states, NOW, usage, TWELVE_DATA_BASIC_LIMITS),
        ),
      ),
    );

    const planned = plans.reduce((total, plan) => total + plan.requests.length, 0);
    expect(planned).toBe(TWELVE_DATA_BASIC_LIMITS.perMinute);
    expect(await new ForexRepository(db, owner).creditsUsedToday("twelve_data", NOW)).toBe(
      TWELVE_DATA_BASIC_LIMITS.perMinute,
    );
  });
});

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function pipettePrice(pipettes: number): string {
  return `${String(Math.trunc(pipettes / 100_000))}.${String(pipettes % 100_000).padStart(5, "0")}`;
}

// A deterministic price per hour, so a test can tell which fetch wrote a cached hour.
function hourPrice(at: Date): string {
  return pipettePrice(100_000 + ((at.getTime() / HOUR_MS) % 997));
}

function tradingHours(from: Date, to: Date): Date[] {
  return forexCandleSlots(from, to, "60m")
    .map((slot) => new Date(Date.parse(slot.open)))
    .filter((open) => open.getTime() >= from.getTime() && open.getTime() <= to.getTime());
}

// Twelve Data as its documentation and support article describe it, generated in code: closed
// hours from `earliest` on, `outputsize` newest or a `start_date`..`end_date` window read in UTC,
// and the 400 "No data is available" body for a window without a bar.
function fakeTwelveData(serverNow: Date, earliest: Date, price: (at: Date) => string = hourPrice) {
  const closed = (open: Date) => open.getTime() + HOUR_MS <= serverNow.getTime();
  return vi.fn<typeof fetch>((input) => {
    const url = requestUrl(input);
    const start = url.searchParams.get("start_date");
    const end = url.searchParams.get("end_date");
    let hours: Date[];
    if (start !== null && end !== null) {
      hours = tradingHours(new Date(`${start}Z`), new Date(`${end}Z`));
    } else {
      const count = Number(url.searchParams.get("outputsize"));
      hours = tradingHours(new Date(serverNow.getTime() - 300 * DAY_MS), serverNow)
        .filter(closed)
        .slice(-count);
    }
    const values = hours
      .filter((open) => open.getTime() >= earliest.getTime() && closed(open))
      .map((open) => {
        const close = price(open);
        return {
          datetime: open.toISOString().slice(0, 19).replace("T", " "),
          open: close,
          high: close,
          low: close,
          close,
        };
      });
    if (values.length === 0) {
      return Promise.resolve(
        Response.json(
          {
            code: 400,
            message:
              "No data is available on the specified dates. Try setting different start/end dates.",
            status: "error",
          },
          { status: 400 },
        ),
      );
    }
    return Promise.resolve(
      Response.json({
        meta: { symbol: url.searchParams.get("symbol"), interval: "1h" },
        values,
        status: "ok",
      }),
    );
  });
}

function hourlyRows(pair: ForexPair, hours: readonly Date[], price: (at: Date) => string) {
  return hours.map((open) => bar(open.toISOString(), price(open)));
}

async function twelveDataUser(label: string, pairs: ForexPair[]) {
  const db = getDb();
  const owner = await newUser(label);
  const repository = new ForexRepository(db, owner);
  await repository.saveKey("twelve_data", KEY_A, SECRET);
  await repository.setPairs(pairs);
  return { db, owner, repository };
}

describe("forex backfill and quota", () => {
  it("a sync of 10 stale pairs on Twelve Data sends 8 requests and reports 2 deferred by the minute quota", async () => {
    const pairs: ForexPair[] = [
      "EURUSD",
      "GBPUSD",
      "USDJPY",
      "AUDUSD",
      "USDCAD",
      "USDCHF",
      "EURJPY",
      "USDBRL",
      "NZDUSD",
      "EURGBP",
    ];
    const { db, owner, repository } = await twelveDataUser("ten-pairs", pairs);
    const stale = new Date("2026-12-02T19:00:00Z");
    for (const pair of pairs) {
      await repository.upsertHourlyBars("twelve_data", pair, hourlyRows(pair, [stale], hourPrice));
    }
    const fetchImpl = fakeTwelveData(NOW, new Date("2020-01-01T00:00:00Z"));

    const result = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });

    expect(fetchImpl).toHaveBeenCalledTimes(8);
    expect(await repository.creditsUsedToday("twelve_data", NOW)).toBe(8);
    if (result.status !== "ok") throw new Error("expected a refresh");
    const deferred = result.pairs.filter((entry) => entry.outcome === "deferred");
    expect(deferred.map((entry) => [entry.pair, entry.deferred])).toEqual([
      ["NZDUSD", "quota_minute"],
      ["EURGBP", "quota_minute"],
    ]);
    expect(result.pairs.filter((entry) => entry.outcome === "updated")).toHaveLength(8);
    expect(result.retryAfterSeconds).toBe(60);
  });

  it("a backfill completes in 3 requests per pair", async () => {
    const { db, owner, repository } = await twelveDataUser("backfill", ["EURUSD"]);
    const fetchImpl = fakeTwelveData(NOW, new Date("2020-01-01T00:00:00Z"));

    const results = [];
    for (let run = 0; run < 4; run += 1) {
      results.push(await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET }));
    }

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const asked = fetchImpl.mock.calls.map(([input]) => requestUrl(input).searchParams);
    expect(asked.map((params) => params.has("start_date"))).toEqual([false, true, true]);
    expect(
      results.map((result) => (result.status === "ok" ? result.pairs[0]?.history : null)),
    ).toEqual([
      { months: 9, complete: false },
      { months: 19, complete: false },
      { months: 24, complete: true },
      { months: 24, complete: true },
    ]);
    const [coverage] = await repository.coverage("twelve_data");
    expect(coverage?.first).toEqual(new Date("2024-12-02T23:00:00Z"));
    const expected = tradingHours(
      new Date("2024-12-02T23:00:00Z"),
      new Date("2026-12-02T21:00:00Z"),
    );
    expect(coverage?.bars).toBe(expected.length);
  });

  it("a pair 400 days behind is caught up with no hole and no cached hour deleted", async () => {
    const { db, owner, repository } = await twelveDataUser("catch-up", ["EURUSD"]);
    const seeded = tradingHours(
      new Date(NOW.getTime() - 405 * DAY_MS),
      new Date(NOW.getTime() - 400 * DAY_MS),
    );
    const seededPrice = () => "1.50000";
    await repository.upsertHourlyBars(
      "twelve_data",
      "EURUSD",
      hourlyRows("EURUSD", seeded, seededPrice),
    );
    // The provider holds nothing before the cache's oldest hour: the backfill page finds no bar.
    const fetchImpl = fakeTwelveData(NOW, new Date(NOW.getTime() - 403 * DAY_MS));

    for (let run = 0; run < 3; run += 1) {
      await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });
    }

    const first = seeded[0];
    if (!first) throw new Error("test setup: no seeded hour");
    const cached = await repository.hourlyBars("twelve_data", "EURUSD");
    const expected = tradingHours(first, new Date("2026-12-02T21:00:00Z"));
    expect(cached.map((row) => row.time)).toEqual(expected.map((open) => open.toISOString()));
    const byTime = new Map(cached.map((row) => [row.time, row.mid.close]));
    for (const open of seeded.slice(0, -1)) expect(byTime.get(open.toISOString())).toBe("1.50000");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(await repository.pairStates("twelve_data", ["EURUSD"])).toEqual([
      expect.objectContaining({ exhausted: true }),
    ]);
  });

  it("a backfill against a provider with less history than the cap completes and stops asking", async () => {
    const { db, owner } = await twelveDataUser("short-provider", ["EURUSD"]);
    const earliest = tradingHours(new Date(NOW.getTime() - 400 * DAY_MS), NOW)[0];
    if (!earliest) throw new Error("test setup: no provider hour");
    const fetchImpl = fakeTwelveData(NOW, earliest);

    const results = [];
    for (let run = 0; run < 4; run += 1) {
      results.push(await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET }));
    }

    const history = results.map((result) =>
      result.status === "ok" ? result.pairs[0]?.history : null,
    );
    expect(history[2]).toEqual({ months: 13, complete: true });
    expect(history[3]).toEqual({ months: 13, complete: true });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const [state] = await db
      .select()
      .from(forexBackfillState)
      .where(eq(forexBackfillState.userId, owner.id));
    const window = fetchImpl.mock.calls.at(-1)?.[0];
    expect(state?.exhaustedBefore).toEqual(
      new Date(`${requestUrl(window).searchParams.get("start_date") ?? ""}Z`),
    );
  });

  it("a forward window the provider cannot fill restarts the pair, which is then fetched as new", async () => {
    const { db, owner, repository } = await twelveDataUser("restart-empty", ["EURUSD"]);
    const seeded = tradingHours(
      new Date(NOW.getTime() - 405 * DAY_MS),
      new Date(NOW.getTime() - 400 * DAY_MS),
    );
    await repository.upsertHourlyBars(
      "twelve_data",
      "EURUSD",
      hourlyRows("EURUSD", seeded, hourPrice),
    );
    const fetchImpl = fakeTwelveData(NOW, new Date(NOW.getTime() - 50 * DAY_MS));

    const first = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });

    if (first.status !== "ok") throw new Error("expected a refresh");
    expect(first.pairs[0]).toMatchObject({ deferred: "history_restarted", outcome: "deferred" });
    expect(await repository.hourlyBars("twelve_data", "EURUSD")).toEqual([]);
    expect(await repository.pairStates("twelve_data", ["EURUSD"])).toEqual([
      { pair: "EURUSD", latestBar: null, oldestBar: null, exhausted: false },
    ]);

    fetchImpl.mockClear();
    await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });
    const asked = requestUrl(fetchImpl.mock.calls[0]?.[0]).searchParams;
    expect(asked.has("start_date")).toBe(false);
    expect(asked.get("outputsize")).toBe("5000");
    expect((await repository.hourlyBars("twelve_data", "EURUSD")).length).toBeGreaterThan(0);
  });

  it("a forward window whose answer starts later keeps a cache with no hole from its first hour", async () => {
    const { db, owner, repository } = await twelveDataUser("restart-later", ["EURUSD"]);
    const seeded = tradingHours(
      new Date(NOW.getTime() - 405 * DAY_MS),
      new Date(NOW.getTime() - 400 * DAY_MS),
    );
    await repository.upsertHourlyBars(
      "twelve_data",
      "EURUSD",
      hourlyRows("EURUSD", seeded, () => "1.50000"),
    );
    const providerFirst = tradingHours(new Date(NOW.getTime() - 300 * DAY_MS), NOW)[0];
    if (!providerFirst) throw new Error("test setup: no provider hour");
    const fetchImpl = fakeTwelveData(NOW, providerFirst);

    const result = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });

    if (result.status !== "ok") throw new Error("expected a refresh");
    expect(result.pairs[0]?.deferred).toBe("history_restarted");
    const cached = await repository.hourlyBars("twelve_data", "EURUSD");
    const last = cached.at(-1);
    if (!last) throw new Error("expected cached hours");
    expect(cached.map((row) => row.time)).toEqual(
      tradingHours(providerFirst, new Date(last.time)).map((open) => open.toISOString()),
    );
    expect(cached.some((row) => row.mid.close === "1.50000")).toBe(false);
  });

  it("a newest request that brings no new bar deletes nothing", async () => {
    const { db, owner, repository } = await twelveDataUser("newest-empty", ["EURUSD"]);
    const seeded = tradingHours(new Date("2026-12-02T10:00:00Z"), new Date("2026-12-02T19:00:00Z"));
    await repository.upsertHourlyBars(
      "twelve_data",
      "EURUSD",
      hourlyRows("EURUSD", seeded, hourPrice),
    );
    const fetchImpl = fakeTwelveData(NOW, new Date(NOW.getTime() + DAY_MS));

    const result = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });

    if (result.status !== "ok") throw new Error("expected a refresh");
    expect(result.pairs[0]?.deferred).not.toBe("history_restarted");
    expect(await repository.hourlyBars("twelve_data", "EURUSD")).toHaveLength(seeded.length);
  });

  it("a provider 429 defers the pair and asks to retry in a minute", async () => {
    const { db, owner, repository } = await twelveDataUser("provider-429", ["EURUSD"]);
    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-02T19:00:00.000Z", "1.08"),
    ]);
    const fetchImpl = vi.fn<typeof fetch>(() =>
      Promise.resolve(
        Response.json(fixture("twelve-data/fixtures/minute-credits-exhausted.json"), {
          status: 429,
        }),
      ),
    );

    const result = await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });

    if (result.status !== "ok") throw new Error("expected a refresh");
    expect(result.pairs[0]).toMatchObject({
      deferred: "provider_rate_limited",
      outcome: "deferred",
    });
    expect(result.retryAfterSeconds).toBe(60);
  });

  it("an overlapping fetch rewrites the newest cached hour", async () => {
    const { db, owner, repository } = await twelveDataUser("overlap", ["EURUSD"]);
    const newest = new Date("2026-12-02T19:00:00Z");
    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      bar(newest.toISOString(), "1.50000"),
    ]);
    const fetchImpl = fakeTwelveData(NOW, new Date("2026-12-02T12:00:00Z"));

    await refreshForexData(db, owner, { fetchImpl, now: NOW, secret: SECRET });

    const cached = await repository.hourlyBars("twelve_data", "EURUSD");
    const rewritten = cached.find((row) => row.time === newest.toISOString());
    expect(rewritten?.mid.close).toBe(hourPrice(newest));
    expect(rewritten?.mid.close).not.toBe("1.50000");
  });

  it("user A never reads, marks or purges user B's backfill state", async () => {
    const db = getDb();
    const userA = await newUser("backfill-a");
    const userB = await newUser("backfill-b");
    const repoB = new ForexRepository(db, userB);
    await repoB.upsertHourlyBars("twelve_data", "EURUSD", [
      bar("2026-12-01T20:00:00.000Z", "1.08"),
    ]);
    await repoB.markExhausted("twelve_data", "EURUSD", new Date("2026-12-01T20:00:00Z"), NOW);

    const repoA = new ForexRepository(db, userA);
    expect(await repoA.pairStates("twelve_data", ["EURUSD"])).toEqual([
      { pair: "EURUSD", latestBar: null, oldestBar: null, exhausted: false },
    ]);
    await repoA.markExhausted("twelve_data", "GBPUSD", NOW, NOW);
    await repoA.setPairs(["GBPUSD"]);
    await repoA.removeKey("twelve_data");
    await repoA.saveKey("twelve_data", KEY_A, SECRET);

    expect(await repoB.pairStates("twelve_data", ["EURUSD"])).toEqual([
      expect.objectContaining({ pair: "EURUSD", exhausted: true }),
    ]);
    expect(
      await db.select().from(forexBackfillState).where(eq(forexBackfillState.userId, userB.id)),
    ).toHaveLength(1);
  });

  it("the backfill state goes with the key and with the pair", async () => {
    const { db, owner, repository } = await twelveDataUser("backfill-purge", ["EURUSD", "GBPUSD"]);
    await repository.markExhausted("twelve_data", "EURUSD", NOW, NOW);
    await repository.markExhausted("twelve_data", "GBPUSD", NOW, NOW);
    const states = () =>
      db
        .select({ pair: forexBackfillState.pair })
        .from(forexBackfillState)
        .where(eq(forexBackfillState.userId, owner.id));

    await repository.setPairs(["EURUSD"]);
    expect(await states()).toEqual([{ pair: "EURUSD" }]);

    await repository.saveKey("twelve_data", KEY_B, SECRET);
    expect(await states()).toEqual([]);

    await repository.markExhausted("twelve_data", "EURUSD", NOW, NOW);
    await repository.removeKey("twelve_data");
    expect(await states()).toEqual([]);
  });
});
