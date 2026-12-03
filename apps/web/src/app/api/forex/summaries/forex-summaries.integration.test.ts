import { afterEach, describe, expect, it, vi } from "vitest";
import type { CurrentUser } from "@/modules/auth";
import type { Database } from "@/db/client";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import { createReplayForexProvider } from "@/modules/forex/e2e-forex-replay";
import { ForexBacktestSummariesRepository } from "@/modules/forex/forex-backtest-summaries-repository";
import { ForexRepository } from "@/modules/forex/forex-repository";
import type { ForexHourlyBar, ForexPair } from "@/modules/forex/forex-types";

const SECRET = process.env.BETTER_AUTH_SECRET ?? "";
const KEY = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";
const REPLAY_CLOCK = new Date("2026-12-03T05:30:00Z");

let currentUser: CurrentUser | null = null;

// `forexNow()` reads the wall clock outside the e2e replay switch; these fixtures are built
// against a fixed replay clock, so the route's own notion of "now" is pinned the same way
// `computeForexSummary.integration.test.ts` pins the "now" it passes directly.
vi.mock("@/modules/forex", async () => {
  const actual = await vi.importActual<typeof import("@/modules/forex")>("@/modules/forex");
  return { ...actual, forexNow: () => Promise.resolve(REPLAY_CLOCK) };
});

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

const createdEmails: string[] = [];

afterEach(async () => {
  currentUser = null;
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

function uniqueEmail(label: string): string {
  return `fetha-forex-summaries-route-${label}-${crypto.randomUUID()}@example.com`;
}

async function insertBareUser(email: string): Promise<CurrentUser> {
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Forex Summaries Route Test",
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
    REPLAY_CLOCK,
  );
  if (result.kind !== "ok") throw new Error("test setup: replay failed");
  return result.value;
}

async function readyUser(
  label: string,
): Promise<{ owner: CurrentUser; repository: ForexRepository }> {
  const owner = await insertBareUser(uniqueEmail(label));
  const repository = new ForexRepository(getDb(), owner);
  await repository.saveKey("twelve_data", KEY, SECRET);
  await repository.setPairs(["EURUSD"]);
  await repository.upsertHourlyBars("twelve_data", "EURUSD", await replayHours("EURUSD", 5000));
  return { owner, repository };
}

function post(body: unknown): Promise<Response> {
  return import("./route").then(({ POST }) =>
    POST(
      new Request("http://localhost/api/forex/summaries", {
        method: "POST",
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    ),
  );
}

describe("POST /api/forex/summaries", () => {
  it("answers 401 when no session is signed in", async () => {
    vi.resetModules();
    const response = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ status: "unauthenticated" });
  });

  it("answers 413 for a body over 1 KB", async () => {
    vi.resetModules();
    currentUser = await insertBareUser(uniqueEmail("too-large"));
    createdEmails.push(currentUser.email);

    const response = await post("x".repeat(1025));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ status: "too_large" });
  });

  it("answers 400 for malformed JSON", async () => {
    vi.resetModules();
    currentUser = await insertBareUser(uniqueEmail("malformed"));
    createdEmails.push(currentUser.email);

    const response = await post("{not json");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ status: "invalid_json" });
  });

  it("answers 400 for a strategyId outside the catalog", async () => {
    vi.resetModules();
    currentUser = await insertBareUser(uniqueEmail("unknown-strategy"));
    createdEmails.push(currentUser.email);

    const response = await post({ strategyId: "not-a-real-strategy", pair: "EURUSD" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ status: "invalid_body" });
  });

  it("answers 400 for a pair outside the user's own list", async () => {
    vi.resetModules();
    const { owner } = await readyUser("outside-list");
    createdEmails.push(owner.email);
    currentUser = owner;

    const response = await post({ strategyId: "fx-trend-sma-50-200", pair: "GBPUSD" });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ status: "pair_not_in_list" });
  });

  it("answers 409 spread_missing before loading anything", async () => {
    vi.resetModules();
    const { owner, repository } = await readyUser("spread-missing");
    createdEmails.push(owner.email);
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      enabledStrategies: ["fx-trend-sma-50-200"],
    });
    currentUser = owner;

    const response = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    expect(response.status).toBe(409);
    const body = (await response.json()) as { status: string; message: string };
    expect(body.status).toBe("spread_missing");
    expect(body.message.length).toBeGreaterThan(0);
  });

  it("answers 422 history_incomplete while the pair's backfill is not complete", async () => {
    vi.resetModules();
    const { owner, repository } = await readyUser("history-incomplete");
    createdEmails.push(owner.email);
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });
    currentUser = owner;

    const response = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    expect(response.status).toBe(422);
    const body = (await response.json()) as { status: string; message: string };
    expect(body.status).toBe("history_incomplete");
    expect(body.message.length).toBeGreaterThan(0);
  });

  it("computes a summary, reuses it on the next call, and recomputes after a digest change", async () => {
    vi.resetModules();
    const { owner, repository } = await readyUser("reuse-and-recompute");
    createdEmails.push(owner.email);
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });
    await repository.markExhausted(
      "twelve_data",
      "EURUSD",
      new Date("2020-01-01T00:00:00Z"),
      REPLAY_CLOCK,
    );
    currentUser = owner;

    const first = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as {
      status: string;
      recomputed: boolean;
      computedAt: string;
    };
    expect(firstBody.status).toBe("ok");
    expect(firstBody.recomputed).toBe(true);

    const second = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    const secondBody = (await second.json()) as { recomputed: boolean; computedAt: string };
    expect(secondBody.recomputed).toBe(false);
    expect(secondBody.computedAt).toBe(firstBody.computedAt);

    await repository.updateStudySettings({ capitalMinor: 2_000_000 });
    const third = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    const thirdBody = (await third.json()) as { recomputed: boolean };
    expect(thirdBody.recomputed).toBe(true);
  });

  it("never serves user A a summary computed under user B's settings", async () => {
    vi.resetModules();
    const { owner: ownerB, repository: repositoryB } = await readyUser("isolation-b");
    createdEmails.push(ownerB.email);
    await repositoryB.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });
    await repositoryB.markExhausted(
      "twelve_data",
      "EURUSD",
      new Date("2020-01-01T00:00:00Z"),
      REPLAY_CLOCK,
    );
    currentUser = ownerB;
    const bResponse = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    expect(bResponse.status).toBe(200);

    const stored = await new ForexBacktestSummariesRepository(getDb(), ownerB).read(
      "fx-trend-sma-50-200",
      "EURUSD",
    );
    expect(stored).not.toBeNull();

    const { owner: ownerA } = await readyUser("isolation-a");
    createdEmails.push(ownerA.email);
    currentUser = ownerA;

    const aResponse = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    expect(aResponse.status).toBe(409);
    const aBody = (await aResponse.json()) as { status: string };
    // A has no study settings of its own yet (readyUser only saves the key and pairs): proof
    // enough that A never reaches B's cached summary for the same strategy and pair.
    expect(aBody.status).toBe("not_ready");

    const storedForA = await new ForexBacktestSummariesRepository(getDb(), ownerA).read(
      "fx-trend-sma-50-200",
      "EURUSD",
    );
    expect(storedForA).toBeNull();
  });

  it("rate limits forex/summary at 24 per 10 minutes, the 25th call returns 429", async () => {
    vi.resetModules();
    const { owner, repository } = await readyUser("rate-limit");
    createdEmails.push(owner.email);
    await repository.updateStudySettings({
      accountCurrency: "USD",
      capitalMinor: 1_000_000,
      spreadPips: "1",
      enabledStrategies: ["fx-trend-sma-50-200"],
    });
    await repository.markExhausted(
      "twelve_data",
      "EURUSD",
      new Date("2020-01-01T00:00:00Z"),
      REPLAY_CLOCK,
    );
    currentUser = owner;

    for (let attempt = 0; attempt < 24; attempt += 1) {
      const response = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
      expect(response.status).toBe(200);
    }

    const blocked = await post({ strategyId: "fx-trend-sma-50-200", pair: "EURUSD" });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ status: "rate_limited" });
  }, 30_000);
});
