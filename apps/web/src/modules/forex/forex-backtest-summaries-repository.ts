import { and, eq } from "drizzle-orm";
import type { ForexBacktestSummary, ForexPair } from "@fetha/contracts";
import { forexBacktestSummarySchema } from "@fetha/contracts";

import { UserScopedRepository } from "@/lib/user-scoped-repository";

import type { ForexSource } from "./forex-types";
import { forexBacktestSummaries } from "./schema";

export type NewForexBacktestSummary = {
  strategyId: string;
  pair: ForexPair;
  source: ForexSource;
  definitionDigest: string;
  settingsDigest: string;
  summary: ForexBacktestSummary;
  engineVersion: string;
};

export type StoredForexBacktestSummary = {
  strategyId: string;
  pair: ForexPair;
  source: ForexSource;
  definitionDigest: string;
  settingsDigest: string;
  summary: ForexBacktestSummary;
  engineVersion: string;
  computedAt: Date;
};

// jsonb is validated on read like every other forex snapshot (docs/adr/0090 section 12): a row
// an older or narrower schema can no longer parse is dropped from the screen rather than drawn
// wrong, and recomputed as if it were absent.
function toStoredForexBacktestSummary(
  row: typeof forexBacktestSummaries.$inferSelect,
): StoredForexBacktestSummary | null {
  const parsed = forexBacktestSummarySchema.safeParse(row.summary);
  if (!parsed.success) return null;
  return {
    strategyId: row.strategyId,
    pair: row.pair,
    source: row.source as ForexSource,
    definitionDigest: row.definitionDigest,
    settingsDigest: row.settingsDigest,
    summary: parsed.data,
    engineVersion: row.engineVersion,
    computedAt: row.computedAt,
  };
}

// docs/adr/0090 section 10 and 12: one row per user, strategy and pair, replaced when
// recomputed, read and written only through the session user. Purged with the user's key or a
// removed pair in `ForexRepository`, alongside `forex_backfill_state` (section 12's table).
export class ForexBacktestSummariesRepository extends UserScopedRepository {
  async read(strategyId: string, pair: ForexPair): Promise<StoredForexBacktestSummary | null> {
    const [row] = await this.db
      .select()
      .from(forexBacktestSummaries)
      .where(
        and(
          eq(forexBacktestSummaries.userId, this.userId),
          eq(forexBacktestSummaries.strategyId, strategyId),
          eq(forexBacktestSummaries.pair, pair),
        ),
      )
      .limit(1);
    return row === undefined ? null : toStoredForexBacktestSummary(row);
  }

  async readAll(): Promise<StoredForexBacktestSummary[]> {
    const rows = await this.db
      .select()
      .from(forexBacktestSummaries)
      .where(eq(forexBacktestSummaries.userId, this.userId));
    return rows.flatMap((row) => toStoredForexBacktestSummary(row) ?? []);
  }

  async upsert(input: NewForexBacktestSummary, now: Date): Promise<StoredForexBacktestSummary> {
    // Validated on write, as on read (section 12's "validated twice").
    forexBacktestSummarySchema.parse(input.summary);
    const values = {
      userId: this.userId,
      strategyId: input.strategyId,
      pair: input.pair,
      source: input.source,
      definitionDigest: input.definitionDigest,
      settingsDigest: input.settingsDigest,
      periodFrom: input.summary.period.from,
      periodTo: input.summary.period.to,
      dataThrough: new Date(input.summary.dataThrough),
      summary: input.summary,
      engineVersion: input.engineVersion,
      computedAt: now,
    };
    const [row] = await this.db
      .insert(forexBacktestSummaries)
      .values(values)
      .onConflictDoUpdate({
        target: [
          forexBacktestSummaries.userId,
          forexBacktestSummaries.strategyId,
          forexBacktestSummaries.pair,
        ],
        set: values,
      })
      .returning();
    const stored = row === undefined ? null : toStoredForexBacktestSummary(row);
    if (stored === null) throw new Error("upsert: the summary just written failed to parse");
    return stored;
  }
}
