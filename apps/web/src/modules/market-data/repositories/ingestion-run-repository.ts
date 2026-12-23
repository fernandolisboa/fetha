import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";

import type { Database } from "@/db/client";
import type { IngestionSource, IngestionStatus } from "../schema";
import { ingestionRuns } from "../schema";

const RULE_VERSIONS: Partial<Record<IngestionSource, number>> = { iv_index: 2 };

export function ruleVersionOf(source: IngestionSource): number {
  return RULE_VERSIONS[source] ?? 1;
}

export interface IngestionRun {
  id: string;
  source: IngestionSource;
  session: string;
  status: IngestionStatus;
  startedAt: Date;
  finishedAt: Date | null;
  rowCount: number | null;
  error: string | null;
}

export async function findSucceededRun(
  db: Database,
  source: IngestionSource,
  session: string,
): Promise<IngestionRun | undefined> {
  const [row] = await db
    .select()
    .from(ingestionRuns)
    .where(
      and(
        eq(ingestionRuns.source, source),
        eq(ingestionRuns.session, session),
        eq(ingestionRuns.status, "succeeded"),
      ),
    )
    .limit(1);
  return row;
}

export async function newestSucceededSession(
  db: Database,
  source: IngestionSource,
): Promise<string | undefined> {
  const [row] = await db
    .select({ session: ingestionRuns.session })
    .from(ingestionRuns)
    .where(and(eq(ingestionRuns.source, source), eq(ingestionRuns.status, "succeeded")))
    .orderBy(desc(ingestionRuns.session))
    .limit(1);
  return row?.session;
}

export async function startRun(
  db: Database,
  source: IngestionSource,
  session: string,
  startedAt: Date = new Date(),
): Promise<string> {
  const [row] = await db
    .insert(ingestionRuns)
    .values({
      source,
      session,
      status: "running",
      startedAt,
      ruleVersion: ruleVersionOf(source),
    })
    .returning({ id: ingestionRuns.id });
  if (!row) {
    throw new Error("failed to start ingestion run");
  }
  return row.id;
}

export async function finishRun(
  db: Database,
  id: string,
  outcome: { status: "succeeded"; rowCount: number } | { status: "failed"; error: string },
  finishedAt: Date = new Date(),
): Promise<void> {
  await db
    .update(ingestionRuns)
    .set({
      status: outcome.status,
      finishedAt,
      rowCount: outcome.status === "succeeded" ? outcome.rowCount : null,
      error: outcome.status === "failed" ? outcome.error : null,
    })
    .where(eq(ingestionRuns.id, id));
}

// A "running" row whose start is older than the route's maxDuration can only
// mean the previous invocation crashed or was killed by the platform without
// ever reaching finishRun; left as "running" it would wrongly block every
// later retry from ever attempting that (source, session) again.
export async function reapStaleRunningRuns(
  db: Database,
  source: IngestionSource,
  cutoff: Date,
): Promise<void> {
  await db
    .update(ingestionRuns)
    .set({
      status: "failed",
      finishedAt: sql`now()`,
      error: "reaped: running longer than maxDuration",
    })
    .where(
      and(
        eq(ingestionRuns.source, source),
        eq(ingestionRuns.status, "running"),
        lt(ingestionRuns.startedAt, cutoff),
      ),
    );
}

// A run's own `running` row is discarded, not marked "failed", when a
// concurrent invocation already committed a `succeeded` row for the same
// (source, session): the work was superseded, not lost or broken, and
// marking it "failed" would misreport a benign race as an ingestion failure.
export async function deleteRun(db: Database, id: string): Promise<void> {
  await db.delete(ingestionRuns).where(eq(ingestionRuns.id, id));
}

// Every session where every source in `requiredSources` has succeeded but
// `missingSource` has not, newest first: the backfill list for a source added
// after its requirements already had history (docs/adr/0054's iv_index,
// requiring both cotahist and instruments, backfilled against their own
// succeeded sessions), so the full history fills in over successive nightly
// runs rather than a one-off script.
export async function succeededSessionsMissingRun(
  db: Database,
  requiredSources: readonly IngestionSource[],
  missingSource: IngestionSource,
): Promise<string[]> {
  if (requiredSources.length === 0) {
    return [];
  }

  const [requiredSets, missingSet] = await Promise.all([
    Promise.all(requiredSources.map((source) => succeededSessionSet(db, source))),
    succeededSessionSet(db, missingSource),
  ]);

  const [firstSet, ...restSets] = requiredSets;
  const sessions = [...(firstSet ?? new Set<string>())].filter(
    (session) => restSets.every((set) => set.has(session)) && !missingSet.has(session),
  );
  return sessions.sort().reverse();
}

export async function deleteSucceededRuns(
  db: Database,
  source: IngestionSource,
  sessions: readonly string[],
): Promise<void> {
  if (sessions.length === 0) {
    return;
  }
  await db
    .delete(ingestionRuns)
    .where(
      and(
        eq(ingestionRuns.source, source),
        eq(ingestionRuns.status, "succeeded"),
        inArray(ingestionRuns.session, [...sessions]),
      ),
    );
}

// A migration cannot do this once: the previous deployment can still run after it and mark a
// session succeeded under the old rule (ADR-0054, #484).
export async function deleteSucceededRunsOfOlderRules(
  db: Database,
  source: IngestionSource,
): Promise<void> {
  await db
    .delete(ingestionRuns)
    .where(
      and(
        eq(ingestionRuns.source, source),
        eq(ingestionRuns.status, "succeeded"),
        lt(ingestionRuns.ruleVersion, ruleVersionOf(source)),
      ),
    );
}

async function succeededSessionSet(db: Database, source: IngestionSource): Promise<Set<string>> {
  const rows = await db
    .select({ session: ingestionRuns.session })
    .from(ingestionRuns)
    .where(and(eq(ingestionRuns.source, source), eq(ingestionRuns.status, "succeeded")));
  return new Set(rows.map((row) => row.session));
}

export async function latestRunPerSource(db: Database): Promise<IngestionRun[]> {
  const rows = await db.select().from(ingestionRuns).orderBy(desc(ingestionRuns.startedAt));
  const latestBySource = new Map<IngestionSource, IngestionRun>();
  for (const row of rows) {
    if (!latestBySource.has(row.source)) {
      latestBySource.set(row.source, row);
    }
  }
  return [...latestBySource.values()];
}
