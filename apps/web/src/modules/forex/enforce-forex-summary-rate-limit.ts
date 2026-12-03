import { and, eq, lt, sql } from "drizzle-orm";

import type { Database } from "@/db/client";
import type { CurrentUser } from "@/modules/auth";

import { forexSummaryRateLimit } from "./schema";

// docs/adr/0090 section 5, "Rate limits and durations": 24 requests per 10 minutes, enough for
// the default list's worst click, bounds a user to about 245 s of engine CPU per 10 minutes
// whether the requests come one after another or at once.
export const FOREX_SUMMARY_RATE_LIMIT = { windowSeconds: 600, max: 24 } as const;

export class ForexSummaryRateLimitExceededError extends Error {
  constructor() {
    super("forex_summary_rate_limited");
    this.name = "ForexSummaryRateLimitExceededError";
  }
}

// Bounds retry storms the same way `enforceAccountRateLimit` does; a losing concurrent writer
// retries under the row its own write just revealed instead of either being admitted uncounted
// or rejected on data it never actually read.
const MAX_ATTEMPTS = 10;

async function readRow(db: Database, userId: string) {
  return (
    await db
      .select()
      .from(forexSummaryRateLimit)
      .where(eq(forexSummaryRateLimit.userId, userId))
      .limit(1)
  )[0];
}

// `enforceAccountRateLimit`'s own shared bucket cannot host this one (schema.ts's note on
// `forexSummaryRateLimit`): this is the same guarded read-then-conditional-write shape, one row
// per user, kept forever rather than purged (bounded by the number of users, never by time).
// Called before the slow engine work, never around it: no transaction and no advisory lock span
// the summary run this bounds (ADR-0090 section 5, "No per-user lock").
export async function enforceForexSummaryRateLimit(
  db: Database,
  user: CurrentUser,
  now: Date,
  attempt = 0,
): Promise<void> {
  if (attempt >= MAX_ATTEMPTS) {
    throw new ForexSummaryRateLimitExceededError();
  }

  const windowMs = FOREX_SUMMARY_RATE_LIMIT.windowSeconds * 1000;
  const nowMs = now.getTime();
  const existing = await readRow(db, user.id);

  if (!existing) {
    try {
      await db
        .insert(forexSummaryRateLimit)
        .values({ userId: user.id, windowStart: now, count: 1 });
      return;
    } catch (error) {
      if (!(await readRow(db, user.id))) {
        throw error;
      }
      return enforceForexSummaryRateLimit(db, user, now, attempt + 1);
    }
  }

  if (nowMs - existing.windowStart.getTime() >= windowMs) {
    const reset = await db
      .update(forexSummaryRateLimit)
      .set({ windowStart: now, count: 1 })
      .where(
        and(
          eq(forexSummaryRateLimit.userId, user.id),
          eq(forexSummaryRateLimit.windowStart, existing.windowStart),
        ),
      )
      .returning({ userId: forexSummaryRateLimit.userId });
    if (reset.length > 0) return;
    return enforceForexSummaryRateLimit(db, user, now, attempt + 1);
  }

  const updated = await db
    .update(forexSummaryRateLimit)
    .set({ count: sql`${forexSummaryRateLimit.count} + 1` })
    .where(
      and(
        eq(forexSummaryRateLimit.userId, user.id),
        eq(forexSummaryRateLimit.windowStart, existing.windowStart),
        lt(forexSummaryRateLimit.count, FOREX_SUMMARY_RATE_LIMIT.max),
      ),
    )
    .returning({ userId: forexSummaryRateLimit.userId });

  if (updated.length > 0) return;

  const fresh = await readRow(db, user.id);
  if (!fresh || nowMs - fresh.windowStart.getTime() >= windowMs) {
    return enforceForexSummaryRateLimit(db, user, now, attempt + 1);
  }
  throw new ForexSummaryRateLimitExceededError();
}
