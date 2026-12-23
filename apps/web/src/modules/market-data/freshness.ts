import { sessionDateSchema, type SessionDate } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { ingestionSourceValues, type IngestionSource } from "./schema";

import { latestSessionOnOrBefore, recentSessions } from "./repositories/calendar-repository";
import {
  findSucceededRun,
  latestRunPerSource,
  newestSucceededSession,
} from "./repositories/ingestion-run-repository";

const RECENT_SESSION_WINDOW = 10;
// B3 serves the registry for the last 21 sessions, so this window recovers a session missed for
// up to a month and never asks for one that is gone, which would fail every night (ADR-0017).
const INSTRUMENTS_SESSION_WINDOW = 20;

function windowOf(source: IngestionSource): number {
  return source === "instruments" ? INSTRUMENTS_SESSION_WINDOW : RECENT_SESSION_WINDOW;
}

export interface SourceFreshness {
  source: IngestionSource;
  status: "running" | "succeeded" | "failed";
  session: string;
  finishedAt: Date | null;
}

// Market-data's public freshness surface (CONTEXT.md "exposes"): the last
// trading session on or before `at`, and the last ingestion run recorded per
// source. The market bar (#13) reads both.
export async function latestSession(db: Database, at: Date = new Date()): Promise<string | null> {
  const session = await latestSessionOnOrBefore(db, at);
  return session?.date ?? null;
}

// The newest session whose daily prices are in, which trails `latestSession` from the close until
// the nightly run. A later re-run of an older session does not move it back.
export async function latestIngestedSession(db: Database): Promise<string | null> {
  return (await newestSucceededSession(db, "cotahist")) ?? null;
}

// The newest session B3's instruments registry was read for, when it trails `session`: a series
// listed since then has prices but no known underlying, so nothing built on `option_series` can
// see it. Null when the registry is up to date with `session`, or was never read.
export async function optionRegistryBehindSince(
  db: Database,
  session: SessionDate,
): Promise<SessionDate | null> {
  const registrySession = await newestSucceededSession(db, "instruments");
  return registrySession !== undefined && registrySession < session
    ? sessionDateSchema.parse(registrySession)
    : null;
}

export async function freshness(db: Database): Promise<SourceFreshness[]> {
  const runs = await latestRunPerSource(db);
  return runs.map((run) => ({
    source: run.source,
    status: run.status,
    session: run.session,
    finishedAt: run.finishedAt,
  }));
}

// Sessions among the source's window of sessions closed on/before `at` with no
// succeeded ingestion run for it; empty when fully caught up.
export async function gaps(
  db: Database,
  source: IngestionSource,
  at: Date = new Date(),
): Promise<string[]> {
  const sessions = await recentSessions(db, at, windowOf(source));
  const result: string[] = [];
  for (const session of sessions) {
    const run = await findSucceededRun(db, source, session.date);
    if (!run) {
      result.push(session.date);
    }
  }
  return result;
}

type SessionBoundSource = Exclude<IngestionSource, "calendar">;

// "calendar" is excluded: its natural key is a once-a-year marker session,
// not one of the trading sessions this window scans.
const SESSION_BOUND_SOURCES = ingestionSourceValues.filter(
  (source): source is SessionBoundSource => source !== "calendar",
);

export async function allGaps(
  db: Database,
  at: Date = new Date(),
): Promise<Record<SessionBoundSource, string[]>> {
  const entries = await Promise.all(
    SESSION_BOUND_SOURCES.map(async (source) => [source, await gaps(db, source, at)] as const),
  );
  return Object.fromEntries(entries) as Record<SessionBoundSource, string[]>;
}
