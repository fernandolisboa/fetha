import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/modules/auth";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";

import {
  enforceForexSummaryRateLimit,
  ForexSummaryRateLimitExceededError,
} from "./enforce-forex-summary-rate-limit";
import { forexSummaryRateLimit } from "./schema";

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-enforce-forex-summary-rate-limit-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Rate Limit Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

describe("enforceForexSummaryRateLimit", () => {
  it("admits exactly 24 calls in the window and refuses the 25th", async () => {
    const owner = await newUser("exhausted");
    const now = new Date("2026-12-03T12:00:00Z");

    for (let attempt = 0; attempt < 24; attempt += 1) {
      await enforceForexSummaryRateLimit(getDb(), owner, now);
    }

    await expect(enforceForexSummaryRateLimit(getDb(), owner, now)).rejects.toBeInstanceOf(
      ForexSummaryRateLimitExceededError,
    );
  });

  it("resets the window 10 minutes after the first call in it", async () => {
    const owner = await newUser("reset");
    const start = new Date("2026-12-03T12:00:00Z");

    for (let attempt = 0; attempt < 24; attempt += 1) {
      await enforceForexSummaryRateLimit(getDb(), owner, start);
    }
    await expect(enforceForexSummaryRateLimit(getDb(), owner, start)).rejects.toBeInstanceOf(
      ForexSummaryRateLimitExceededError,
    );

    const afterWindow = new Date(start.getTime() + 600_000);
    await expect(
      enforceForexSummaryRateLimit(getDb(), owner, afterWindow),
    ).resolves.toBeUndefined();
  });

  it("admits exactly 24 of 25 concurrent calls", async () => {
    const owner = await newUser("concurrent-exhausted");
    const now = new Date("2026-12-03T12:00:00Z");

    const results = await Promise.allSettled(
      Array.from({ length: 25 }, () => enforceForexSummaryRateLimit(getDb(), owner, now)),
    );

    const admitted = results.filter((result) => result.status === "fulfilled");
    const refused = results.filter(
      (result) =>
        result.status === "rejected" && result.reason instanceof ForexSummaryRateLimitExceededError,
    );
    expect(admitted).toHaveLength(24);
    expect(refused).toHaveLength(1);
  });

  it("counts both of two concurrent first-ever calls, never losing one to the insert race", async () => {
    const owner = await newUser("concurrent-first");
    const now = new Date("2026-12-03T12:00:00Z");

    const results = await Promise.allSettled([
      enforceForexSummaryRateLimit(getDb(), owner, now),
      enforceForexSummaryRateLimit(getDb(), owner, now),
    ]);

    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    const rows = await getDb()
      .select()
      .from(forexSummaryRateLimit)
      .where(eq(forexSummaryRateLimit.userId, owner.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.count).toBe(2);
  });

  it("never lets user A's exhausted bucket block user B", async () => {
    const ownerA = await newUser("isolation-a");
    const ownerB = await newUser("isolation-b");
    const now = new Date("2026-12-03T12:00:00Z");

    for (let attempt = 0; attempt < 24; attempt += 1) {
      await enforceForexSummaryRateLimit(getDb(), ownerA, now);
    }
    await expect(enforceForexSummaryRateLimit(getDb(), ownerA, now)).rejects.toBeInstanceOf(
      ForexSummaryRateLimitExceededError,
    );

    await expect(enforceForexSummaryRateLimit(getDb(), ownerB, now)).resolves.toBeUndefined();
  });
});
