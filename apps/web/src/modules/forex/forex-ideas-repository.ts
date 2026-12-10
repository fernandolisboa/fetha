import { and, desc, eq, inArray, isNull, lte, sql, type SQL } from "drizzle-orm";
import type { ForexPair, Instant, SessionDate } from "@fetha/contracts";
import {
  forexEntrySignalSchema,
  forexOperationPricingSchema,
  forexSimulatedOperationSchema,
} from "@fetha/contracts";
import type { ForexEntrySignal, ForexOperationPricing } from "@fetha/engine";

import type { Database, Transaction } from "@/db/client";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import {
  forexIdeaSettingsSnapshotSchema,
  forexIdeaSignalBarSchema,
  forexBrlRiskSnapshotSchema,
  type ForexBrlRiskSnapshot,
  type ForexIdeaSettingsSnapshot,
  type ForexIdeaSignalBarStored,
} from "./forex-idea-snapshot";
import type { ForexIdeaTimeLimit } from "./find-forex-ideas";
import type { ForexSource, ForexTimeframe } from "./forex-types";
import { forexIdeaScores, forexIdeas } from "./schema";
import type { ScoreForexIdeaResult } from "./score-forex-idea";

export type ForexIdeaSide = "buy" | "sell";

// docs/adr/0090 section 12: the full snapshot stored with one idea, everything a card redraws it
// from and everything scoring (section 9) reads besides the cache.
export type NewForexIdea = {
  strategyId: string;
  definition: unknown;
  definitionDigest: string;
  pair: ForexPair;
  timeframe: ForexTimeframe;
  side: ForexIdeaSide;
  signalAt: Instant;
  signalSession: SessionDate;
  signalBar: ForexIdeaSignalBarStored;
  source: ForexSource;
  settings: ForexIdeaSettingsSnapshot;
  signal: ForexEntrySignal;
  pricing: ForexOperationPricing;
  pricingBrl: ForexBrlRiskSnapshot;
  timeLimit: ForexIdeaTimeLimit;
  engineVersion: string;
};

export type StoredForexIdeaRow = {
  id: string;
  strategyId: string;
  definition: unknown;
  definitionDigest: string;
  pair: ForexPair;
  timeframe: ForexTimeframe;
  side: ForexIdeaSide;
  signalAt: Instant;
  signalSession: SessionDate;
  signalBar: ForexIdeaSignalBarStored;
  source: ForexSource;
  settings: ForexIdeaSettingsSnapshot;
  signal: ForexEntrySignal;
  pricing: ForexOperationPricing;
  pricingBrl: ForexBrlRiskSnapshot;
  timeLimit: ForexIdeaTimeLimit;
  engineVersion: string;
  createdAt: Date;
};

export type StoreForexIdeaResult =
  | { status: "stored"; idea: StoredForexIdeaRow }
  | { status: "already_open"; idea: StoredForexIdeaRow }
  | { status: "unreadable" };

export type ForexIdeaRecordRow = {
  strategyId: string;
  currency: string;
  scored: number;
  closedByReason: Record<string, number>;
  notFilled: number;
  unscorable: number;
  pnlMinorSum: number;
  pnlMinorAverage: number | null;
};

export type ForexGroupRecordRow = {
  group: string;
  currency: string;
  scored: number;
  closedByReason: Record<string, number>;
  notFilled: number;
  unscorable: number;
  pnlMinorSum: number;
  pnlMinorAverage: number | null;
};

// Postgres returns `bigint` as text through the driver; a pnl figure stays well under
// `Number.MAX_SAFE_INTEGER` (money in centavos-scale integer minor units), so a cast past that
// bound signals a data problem worth surfacing rather than hiding.
function safeIntegerFromBigintText(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`forex idea record: pnl figure ${value} is outside the safe integer range`);
  }
  return parsed;
}

function toSignalBar(row: typeof forexIdeas.$inferSelect): ForexIdeaSignalBarStored | null {
  const parsed = forexIdeaSignalBarSchema.safeParse(row.signalBar);
  return parsed.success ? parsed.data : null;
}

// jsonb is validated on read like every other forex snapshot (docs/adr/0090 section 12): a row an
// older shape wrote, or one a narrowed schema can no longer parse, is dropped from the screen
// rather than drawn wrong.
export function toStoredForexIdea(row: typeof forexIdeas.$inferSelect): StoredForexIdeaRow | null {
  const settings = forexIdeaSettingsSnapshotSchema.safeParse(row.settings);
  const signal = forexEntrySignalSchema.safeParse(row.signal);
  const pricing = forexOperationPricingSchema.safeParse(row.pricing);
  const pricingBrl = forexBrlRiskSnapshotSchema.safeParse(row.pricingBrl);
  const signalBar = toSignalBar(row);
  if (
    !settings.success ||
    !signal.success ||
    !pricing.success ||
    !pricingBrl.success ||
    signalBar === null
  ) {
    return null;
  }
  return {
    id: row.id,
    strategyId: row.strategyId,
    definition: row.definition,
    definitionDigest: row.definitionDigest,
    pair: row.pair,
    timeframe: row.timeframe as ForexTimeframe,
    side: row.side as ForexIdeaSide,
    signalAt: row.signalAt.toISOString(),
    signalSession: row.signalSession,
    signalBar,
    source: row.source as ForexSource,
    settings: settings.data,
    // `.data` would re-type these through the contracts envelope's own inferred shape (plain
    // `string` for a note's `code`, for instance); the engine-typed column value is returned
    // instead, exactly as `research-repository.ts`'s `toStoredIdea` does for its own `reading` —
    // the zod parse above is only the gate that decides whether this row still parses at all.
    signal: row.signal,
    pricing: row.pricing,
    pricingBrl: pricingBrl.data,
    timeLimit: {
      bars: row.timeLimitBars,
      endSession: row.timeLimitEndSession,
      endAt: row.timeLimitEndAt.toISOString(),
    },
    engineVersion: row.engineVersion,
    createdAt: row.createdAt,
  };
}

// docs/adr/0090 sections 8 and 12: ideas and their scores, append-only (the database triggers are
// the invariant; this repository only ever inserts), read and written only through the session
// user.
export class ForexIdeasRepository extends UserScopedRepository {
  // The check-then-insert and the open-idea rule run in one transaction under the advisory lock
  // `forex-ideas:<user>` (section 8): two concurrent clicks on the same bar can never both decide
  // "no open idea yet" and insert twice, and the unique key backs it at the database level too.
  async storeIfNew(idea: NewForexIdea): Promise<StoreForexIdeaResult> {
    // Validated on write, as on read (section 12): a caller that ever builds a `NewForexIdea`
    // from something other than a fresh engine result fails loudly here, before a bad row lands.
    forexEntrySignalSchema.parse(idea.signal);
    forexOperationPricingSchema.parse(idea.pricing);
    forexIdeaSettingsSnapshotSchema.parse(idea.settings);
    forexBrlRiskSnapshotSchema.parse(idea.pricingBrl);
    forexIdeaSignalBarSchema.parse(idea.signalBar);
    return this.db.transaction(async (tx) => {
      await this.lockUserScope(tx, "forex-ideas");

      const [existingBySignal] = await tx
        .select()
        .from(forexIdeas)
        .where(
          and(
            eq(forexIdeas.userId, this.userId),
            eq(forexIdeas.strategyId, idea.strategyId),
            eq(forexIdeas.pair, idea.pair),
            eq(forexIdeas.side, idea.side),
            eq(forexIdeas.signalAt, new Date(idea.signalAt)),
          ),
        )
        .limit(1);
      if (existingBySignal !== undefined) {
        const stored = toStoredForexIdea(existingBySignal);
        // An older shape this schema can no longer parse (section 12's own rule for reads):
        // dropped rather than thrown, so one bad row never fails the whole click.
        if (stored === null) return { status: "unreadable" };
        return { status: "already_open", idea: stored };
      }

      const openIdea = await this.openIdeaFor(tx, idea.strategyId, idea.pair, idea.side);
      if (openIdea !== null) return { status: "already_open", idea: openIdea };

      const [row] = await tx
        .insert(forexIdeas)
        .values({
          userId: this.userId,
          strategyId: idea.strategyId,
          definition: idea.definition,
          definitionDigest: idea.definitionDigest,
          pair: idea.pair,
          timeframe: idea.timeframe,
          side: idea.side,
          signalAt: new Date(idea.signalAt),
          signalSession: idea.signalSession,
          signalBar: idea.signalBar,
          source: idea.source,
          settings: idea.settings,
          signal: idea.signal,
          pricing: idea.pricing,
          pricingBrl: idea.pricingBrl,
          timeLimitBars: idea.timeLimit.bars,
          timeLimitEndSession: idea.timeLimit.endSession,
          timeLimitEndAt: new Date(idea.timeLimit.endAt),
          engineVersion: idea.engineVersion,
        })
        .returning();
      const stored = row === undefined ? null : toStoredForexIdea(row);
      if (stored === null) throw new Error("storeIfNew: the idea just inserted failed to parse");
      return { status: "stored", idea: stored };
    });
  }

  private async openIdeaFor(
    executor: Database | Transaction,
    strategyId: string,
    pair: ForexPair,
    side: ForexIdeaSide,
  ): Promise<StoredForexIdeaRow | null> {
    const [row] = await executor
      .select({ idea: forexIdeas })
      .from(forexIdeas)
      .leftJoin(forexIdeaScores, eq(forexIdeaScores.ideaId, forexIdeas.id))
      .where(
        and(
          eq(forexIdeas.userId, this.userId),
          eq(forexIdeas.strategyId, strategyId),
          eq(forexIdeas.pair, pair),
          eq(forexIdeas.side, side),
          isNull(forexIdeaScores.ideaId),
        ),
      )
      .orderBy(desc(forexIdeas.signalAt))
      .limit(1);
    return row === undefined ? null : toStoredForexIdea(row.idea);
  }

  // Every idea with no score row yet (open): the set `scoreDueForexIdeas` tries at each sync, and
  // the set the screen shows as "o sinal continua" or pending.
  async openIdeas(): Promise<StoredForexIdeaRow[]> {
    const rows = await this.db
      .select({ idea: forexIdeas })
      .from(forexIdeas)
      .leftJoin(forexIdeaScores, eq(forexIdeaScores.ideaId, forexIdeas.id))
      .where(and(eq(forexIdeas.userId, this.userId), isNull(forexIdeaScores.ideaId)))
      .orderBy(desc(forexIdeas.createdAt));
    return rows.flatMap((row) => toStoredForexIdea(row.idea) ?? []);
  }

  // The forex research facts loader's own read (docs/adr/0090 section 14): the session user's
  // own, still-unscored ideas among the given ids, in no particular order. An id that does not
  // exist, belongs to another user, or already has a score row (`forex_idea_scores`, the engine
  // already settled it) is silently absent from the result, never an error: asking for an opinion
  // on an idea the record already counts would double its weight for nothing.
  async byIds(ids: readonly string[]): Promise<StoredForexIdeaRow[]> {
    if (ids.length === 0) return [];
    const rows = await this.db
      .select({ idea: forexIdeas })
      .from(forexIdeas)
      .leftJoin(forexIdeaScores, eq(forexIdeaScores.ideaId, forexIdeas.id))
      .where(
        and(
          eq(forexIdeas.userId, this.userId),
          inArray(forexIdeas.id, ids),
          isNull(forexIdeaScores.ideaId),
        ),
      );
    return rows.flatMap((row) => toStoredForexIdea(row.idea) ?? []);
  }

  async newest(limit: number): Promise<StoredForexIdeaRow[]> {
    const rows = await this.db
      .select()
      .from(forexIdeas)
      .where(eq(forexIdeas.userId, this.userId))
      .orderBy(desc(forexIdeas.createdAt))
      .limit(limit);
    return rows.flatMap((row) => toStoredForexIdea(row) ?? []);
  }

  // Idempotent (append-only, `idea_id` primary key): scoring the same idea twice in a race writes
  // only the first row, the second attempt silently no-ops.
  async writeScore(
    ideaId: string,
    result: ScoreForexIdeaResult & { kind: "closed" | "not_filled" | "unscorable" },
    engineVersion: string,
  ): Promise<void> {
    const base = {
      ideaId,
      userId: this.userId,
      engineVersion,
    };
    // Parsed only as the write-time gate (section 12's "validated twice"); the value stored below
    // is the engine's own, not the contracts envelope's re-typed `.data`.
    if (result.kind === "closed") forexSimulatedOperationSchema.parse(result.operation);
    const values =
      result.kind === "closed"
        ? {
            ...base,
            outcome: "closed" as const,
            closeReason: result.operation.closeReason,
            operation: result.operation,
            pnlMinor: result.operation.pnl.minorUnits,
            riskMinor: result.operation.risk.minorUnits,
            currency: result.operation.pnl.currency,
          }
        : result.kind === "not_filled"
          ? { ...base, outcome: "not_filled" as const, missedReason: result.reason }
          : { ...base, outcome: "unscorable" as const, unscorableReason: result.reason };
    await this.db.insert(forexIdeaScores).values(values).onConflictDoNothing({
      target: forexIdeaScores.ideaId,
    });
  }

  // docs/adr/0090 section 9's "the record": SQL aggregates of engine integers, per strategy and
  // account currency, from this user's own score rows only. "Scored" counts closed and not-filled
  // ideas, never unscorable ones (section 9: "kept out of every figure"); the average uses
  // Postgres's own `round()` on `numeric` (half away from zero), not a JS float division.
  async record(): Promise<ForexIdeaRecordRow[]> {
    return this.recordWhere();
  }

  // docs/adr/0090 section 14's "the strategy's record so far": the same aggregates as `record()`,
  // over only the score rows scored at or before `cutoff` (an idea's own `signal_at`), so a
  // forex research verdict never reads a scoring result the idea's own signal came before.
  async recordAt(cutoff: Date): Promise<ForexIdeaRecordRow[]> {
    return this.recordWhere(lte(forexIdeaScores.scoredAt, cutoff));
  }

  private async recordWhere(extra?: SQL): Promise<ForexIdeaRecordRow[]> {
    const currencyExpr = scoreCurrencyExpr();
    const rows = await this.db
      .select({
        strategyId: forexIdeas.strategyId,
        currency: sql<string>`${currencyExpr}`,
        ...scoreMetricColumns(),
      })
      .from(forexIdeaScores)
      .innerJoin(
        forexIdeas,
        and(eq(forexIdeas.id, forexIdeaScores.ideaId), eq(forexIdeas.userId, this.userId)),
      )
      .where(
        extra === undefined
          ? eq(forexIdeaScores.userId, this.userId)
          : and(eq(forexIdeaScores.userId, this.userId), extra),
      )
      .groupBy(forexIdeas.strategyId, currencyExpr)
      .orderBy(forexIdeas.strategyId);

    return rows.map((row) => ({
      strategyId: row.strategyId,
      currency: row.currency,
      ...scoreMetricsFromRow(row),
    }));
  }

  // The same aggregate columns as `recordWhere()` (`scoreMetricColumns()`/`scoreCurrencyExpr()`,
  // shared below), grouped by a caller-given key per idea instead of by strategy id
  // (docs/adr/0090 section 14's per-verdict record: `decisions` groups by each idea's own latest
  // verdict, never by reaching into this module's schema itself). The query shape itself still
  // differs from `recordWhere()`'s: the grouping key here comes from a derived table built with
  // `unnest()` rather than a repeated SQL expression, because Postgres's `GROUP BY` validation
  // checks expression identity against the exact parameter placeholders used, and Drizzle binds
  // each interpolation of the same `sql` fragment to fresh placeholders — a `case` expression
  // selected once and grouped-by again is therefore two *different* parameterized expressions as
  // far as Postgres is concerned, and it rejects the query (`idea_id` must appear in the `GROUP
  // BY` clause). An idea id the map does not mention is simply not counted; an empty map skips
  // the query.
  async recordByGroup(groups: ReadonlyMap<string, string>): Promise<ForexGroupRecordRow[]> {
    if (groups.size === 0) return [];
    const pairs = [...groups.entries()];
    const ideaIdsArray = sql.join(
      pairs.map(([ideaId]) => sql`${ideaId}`),
      sql`, `,
    );
    const groupsArray = sql.join(
      pairs.map(([, group]) => sql`${group}`),
      sql`, `,
    );
    const currencyExpr = scoreCurrencyExpr();
    const metrics = scoreMetricColumns();

    const result = await this.db.execute<{
      group: string;
      currency: string;
      scored: number;
      notFilled: number;
      unscorable: number;
      stop: number;
      target: number;
      condition: number;
      time: number;
      stopOut: number;
      pnlMinorSum: string;
      pnlMinorAverage: string | null;
    }>(sql`
      select
        grp."group" as "group",
        ${currencyExpr} as currency,
        ${metrics.scored} as "scored",
        ${metrics.notFilled} as "notFilled",
        ${metrics.unscorable} as "unscorable",
        ${metrics.stop} as "stop",
        ${metrics.target} as "target",
        ${metrics.condition} as "condition",
        ${metrics.time} as "time",
        ${metrics.stopOut} as "stopOut",
        ${metrics.pnlMinorSum} as "pnlMinorSum",
        ${metrics.pnlMinorAverage} as "pnlMinorAverage"
      from unnest(array[${ideaIdsArray}]::text[], array[${groupsArray}]::text[]) as grp(idea_id, "group")
      inner join ${forexIdeaScores}
        on ${forexIdeaScores.ideaId} = grp.idea_id and ${forexIdeaScores.userId} = ${this.userId}
      inner join ${forexIdeas}
        on ${forexIdeas.id} = grp.idea_id and ${forexIdeas.userId} = ${this.userId}
      group by grp."group", ${currencyExpr}
      order by grp."group"
    `);

    return result.rows.map((row) => ({
      group: row.group,
      currency: row.currency,
      ...scoreMetricsFromRow(row),
    }));
  }
}

function scoreCurrencyExpr(): SQL {
  return sql`coalesce(${forexIdeaScores.currency}, ${forexIdeas.settings} -> 'account' ->> 'currency')`;
}

// The aggregate columns `recordWhere()` and `recordByGroup()` both select, over whatever grouping
// key and filter each builds around them: "scored" counts closed and not-filled ideas, never
// unscorable ones; the average uses Postgres's own `round()` on `numeric` (half away from zero),
// not a JS float division.
function scoreMetricColumns() {
  const closedCount = (reason: string) =>
    sql<number>`count(*) filter (where ${forexIdeaScores.outcome} = 'closed' and ${forexIdeaScores.closeReason} = ${reason})::int`;
  return {
    scored: sql<number>`count(*) filter (where ${forexIdeaScores.outcome} <> 'unscorable')::int`,
    notFilled: sql<number>`count(*) filter (where ${forexIdeaScores.outcome} = 'not_filled')::int`,
    unscorable: sql<number>`count(*) filter (where ${forexIdeaScores.outcome} = 'unscorable')::int`,
    stop: closedCount("stop"),
    target: closedCount("target"),
    // `scoringDefinition` (scoring-definition.ts) rewrites every `opposite_signal` exit into a
    // `condition` one before the engine ever runs: a scored close never carries the
    // `opposite_signal` reason, so this is "regra de saída" (an exit rule's own condition) for
    // both, with no separate, always-zero bucket.
    condition: closedCount("condition"),
    time: closedCount("time"),
    stopOut: closedCount("stop_out"),
    pnlMinorSum: sql<string>`coalesce(sum(${forexIdeaScores.pnlMinor}) filter (where ${forexIdeaScores.outcome} = 'closed'), 0)::bigint`,
    pnlMinorAverage: sql<
      string | null
    >`round(avg(${forexIdeaScores.pnlMinor}) filter (where ${forexIdeaScores.outcome} = 'closed'))::bigint`,
  };
}

function scoreMetricsFromRow(row: {
  scored: number;
  notFilled: number;
  unscorable: number;
  stop: number;
  target: number;
  condition: number;
  time: number;
  stopOut: number;
  pnlMinorSum: string;
  pnlMinorAverage: string | null;
}): Pick<
  ForexIdeaRecordRow,
  "scored" | "notFilled" | "unscorable" | "closedByReason" | "pnlMinorSum" | "pnlMinorAverage"
> {
  return {
    scored: row.scored,
    notFilled: row.notFilled,
    unscorable: row.unscorable,
    closedByReason: {
      stop: row.stop,
      target: row.target,
      condition: row.condition,
      time: row.time,
      stop_out: row.stopOut,
    },
    pnlMinorSum: safeIntegerFromBigintText(row.pnlMinorSum) ?? 0,
    pnlMinorAverage: safeIntegerFromBigintText(row.pnlMinorAverage),
  };
}
