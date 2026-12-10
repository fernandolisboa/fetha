import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { computeForexSummary } from "./compute-forex-summary";
import { createReplayForexProvider } from "./e2e-forex-replay";
import { ForexBacktestSummariesRepository } from "./forex-backtest-summaries-repository";
import { ForexRepository } from "./forex-repository";
import type { ForexHourlyBar, ForexPair } from "./forex-types";

const SECRET = process.env.BETTER_AUTH_SECRET ?? "";
const KEY = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";
const clock = new Date("2026-12-03T05:30:00Z");
const now = new Date("2026-12-02T22:00:00Z");

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-compute-forex-summary-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Compute Forex Summary Test",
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

async function readyUser(
  label: string,
): Promise<{ owner: CurrentUser; repository: ForexRepository }> {
  const owner = await newUser(label);
  const repository = new ForexRepository(getDb(), owner);
  await repository.saveKey("twelve_data", KEY, SECRET);
  await repository.setPairs(["EURUSD"]);
  await repository.upsertHourlyBars("twelve_data", "EURUSD", await replayHours("EURUSD", 5000));
  return { owner, repository };
}

describe("computeForexSummary", () => {
  it("refuses spread_missing before loading anything", async () => {
    const { owner, repository } = await readyUser("spread-missing");
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      enabledStrategies: ["fx-trend-sma-50-200"],
    });

    const result = await computeForexSummary(owner, "fx-trend-sma-50-200", "EURUSD", now);

    expect(result.status).toBe("spread_missing");
  });

  it("refuses history_incomplete when the pair's backfill is not yet complete", async () => {
    const { owner, repository } = await readyUser("history-incomplete");
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });

    const result = await computeForexSummary(owner, "fx-trend-sma-50-200", "EURUSD", now);

    expect(result.status).toBe("history_incomplete");
  });

  it("computes and stores a summary once the pair's backfill is complete, then reuses it within 5 sessions", async () => {
    const { owner, repository } = await readyUser("reuse");
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });
    await repository.markExhausted("twelve_data", "EURUSD", new Date("2020-01-01T00:00:00Z"), now);

    const first = await computeForexSummary(owner, "fx-trend-sma-50-200", "EURUSD", now);
    if (first.status !== "ok") throw new Error(`expected ok, got ${first.status}`);
    expect(first.recomputed).toBe(true);

    const second = await computeForexSummary(owner, "fx-trend-sma-50-200", "EURUSD", now);
    if (second.status !== "ok") throw new Error(`expected ok, got ${second.status}`);
    expect(second.recomputed).toBe(false);
    expect(second.summary.computedAt.getTime()).toBe(first.summary.computedAt.getTime());

    const stored = await new ForexBacktestSummariesRepository(getDb(), owner).read(
      "fx-trend-sma-50-200",
      "EURUSD",
    );
    expect(stored?.computedAt.getTime()).toBe(first.summary.computedAt.getTime());
  });

  it("recomputes when the settings digest changes (a capital change)", async () => {
    const { owner, repository } = await readyUser("recompute-on-change");
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });
    await repository.markExhausted("twelve_data", "EURUSD", new Date("2020-01-01T00:00:00Z"), now);

    const first = await computeForexSummary(owner, "fx-trend-sma-50-200", "EURUSD", now);
    if (first.status !== "ok") throw new Error(`expected ok, got ${first.status}`);

    await repository.updateStudySettings({ capitalMinor: 2_000_000 });
    const second = await computeForexSummary(owner, "fx-trend-sma-50-200", "EURUSD", now);

    if (second.status !== "ok") throw new Error(`expected ok, got ${second.status}`);
    expect(second.recomputed).toBe(true);
    expect(second.summary.computedAt.getTime()).toBeGreaterThanOrEqual(
      first.summary.computedAt.getTime(),
    );
    expect(second.summary.summary.config.capitalMinor).toBe(2_000_000);
  });
});
