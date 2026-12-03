import { afterEach, describe, expect, it, vi } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { createReplayForexProvider } from "./e2e-forex-replay";
import { findMyForexIdeas } from "./find-my-forex-ideas";
import { ForexRepository } from "./forex-repository";
import type { ForexHourlyBar, ForexPair } from "./forex-types";

const SECRET = process.env.BETTER_AUTH_SECRET ?? "";
const KEY = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";
const until = new Date("2026-12-02T22:00:00Z");
const clock = new Date("2026-12-03T05:30:00Z");

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-find-my-forex-ideas-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Find My Forex Ideas Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

async function replayHours(pair: ForexPair, count: number): Promise<ForexHourlyBar[]> {
  const result = await createReplayForexProvider("twelve_data", KEY).hourlyBars(
    pair,
    { kind: "newest", count },
    clock,
  );
  if (result.kind !== "ok") throw new Error("test setup: replay failed");
  return result.value;
}

describe("findMyForexIdeas", () => {
  it("returns nothing without a saved key", async () => {
    const owner = await newUser("no-key");
    expect(await findMyForexIdeas(owner, until)).toEqual([]);
  });

  it("returns nothing without a capital set", async () => {
    const owner = await newUser("no-capital");
    await new ForexRepository(getDb(), owner).saveKey("twelve_data", KEY, SECRET);
    expect(await findMyForexIdeas(owner, until)).toEqual([]);
  });

  it("finds and prices a real signal for an enabled strategy on a pair with a spread", async () => {
    const owner = await newUser("idea");
    const repository = new ForexRepository(getDb(), owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    await repository.setPairs(["EURJPY", "USDJPY"]);
    await repository.upsertHourlyBars("twelve_data", "EURJPY", await replayHours("EURJPY", 5000));
    await repository.upsertHourlyBars("twelve_data", "USDJPY", await replayHours("USDJPY", 200));
    const settings = await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      riskFraction: "0.02",
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });
    expect(settings.status).toBe("ok");

    const results = await findMyForexIdeas(owner, until);

    const idea = results.find((result) => result.kind === "idea" && result.pair === "EURJPY");
    if (idea?.kind !== "idea") throw new Error("expected an EURJPY idea");
    expect(idea.strategyId).toBe("fx-trend-sma-50-200");
    expect(idea.signal.side).toBe("buy");
    expect(idea.brl.status).not.toBeUndefined();

    // The second pair in the list (USDJPY, used only as a conversion candidate above) gets its
    // own job too, with its own outcome; a stray result there is not an idea leaking in.
    expect(results.filter((result) => result.kind === "idea")).toHaveLength(1);
  });

  it("loads one view per pair/timeframe/account-currency, not one per enabled strategy", async () => {
    const owner = await newUser("memoised-view");
    const repository = new ForexRepository(getDb(), owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    await repository.setPairs(["EURJPY", "USDJPY"]);
    await repository.upsertHourlyBars("twelve_data", "EURJPY", await replayHours("EURJPY", 5000));
    await repository.upsertHourlyBars("twelve_data", "USDJPY", await replayHours("USDJPY", 200));
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      riskFraction: "0.02",
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });

    const hourlyBarsSpy = vi.spyOn(ForexRepository.prototype, "hourlyBars");
    await findMyForexIdeas(owner, until);
    const callsWithOneStrategy = hourlyBarsSpy.mock.calls.length;
    hourlyBarsSpy.mockClear();

    // `fx-trend-sma-50-200` and `fx-donchian-20-10` are both D1: with the same pair and account
    // currency, a second enabled strategy must read the cache no more than the first did.
    await repository.updateStudySettings({
      enabledStrategies: ["fx-trend-sma-50-200", "fx-donchian-20-10"],
    });
    await findMyForexIdeas(owner, until);
    const callsWithTwoStrategies = hourlyBarsSpy.mock.calls.length;
    hourlyBarsSpy.mockRestore();

    expect(callsWithTwoStrategies).toBe(callsWithOneStrategy);
  });

  it("never reads another user's bars, settings or keys", async () => {
    const owner = await newUser("mine");
    const other = await newUser("other");
    const ownerRepo = new ForexRepository(getDb(), owner);
    const otherRepo = new ForexRepository(getDb(), other);

    await otherRepo.saveKey("twelve_data", KEY, SECRET);
    await otherRepo.setPairs(["EURJPY", "USDJPY"]);
    await otherRepo.upsertHourlyBars("twelve_data", "EURJPY", await replayHours("EURJPY", 5000));
    await otherRepo.upsertHourlyBars("twelve_data", "USDJPY", await replayHours("USDJPY", 200));
    await otherRepo.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      riskFraction: "0.02",
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });

    // The owner shares the same pairs and strategy, with their own key and spread, but never
    // fetched any bar: if the orchestration read the other user's cache, EURJPY would come back
    // as an idea here too.
    await ownerRepo.saveKey("twelve_data", KEY, SECRET);
    await ownerRepo.setPairs(["EURJPY", "USDJPY"]);
    await ownerRepo.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      riskFraction: "0.02",
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });

    const results = await findMyForexIdeas(owner, until);
    expect(results.some((result) => result.kind === "idea")).toBe(false);
    expect(results.every((result) => result.kind === "awaiting_data")).toBe(true);
  });
});
