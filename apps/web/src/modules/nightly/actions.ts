"use server";

import { getDb } from "@/db/client";
import { recordAccess } from "@/modules/audit";
import { isOwner } from "@/modules/auth";
import type { ReadChartsOutcome } from "@/modules/chart-readings";
import type { FundamentalsSnapshotOutcome } from "@/modules/fundamentals";
import { isOffCriticalPathSource } from "@/modules/market-data";
import type { RelativeStrengthOutcome } from "@/modules/relative-strength";

import { runNightlyJobRecorded } from "./recorded-run";
import { sourceRunStatus } from "./report";
import { manualTriggerInputSchema } from "./validation";

export interface SourceStatusSummary {
  source: string;
  status: "ok" | "skipped" | "pending" | "failed";
}

// A redacted view of NightlyJobOutcome for the browser: the full outcome
// (other users' decisionId values, raw provider error strings) is for the
// cron response and its own logs only, never sent to a client (#51 review).
export interface TriggerNightlyJobSummary {
  ok: boolean;
  session: string | null;
  sources: SourceStatusSummary[];
  signalsWritten: number | null;
  decisionsScored: number;
  analysesScored: number;
  fundamentals: Pick<FundamentalsSnapshotOutcome, "status" | "companies" | "computed"> | null;
  relativeStrength: Pick<RelativeStrengthOutcome, "status" | "compared" | "ranked"> | null;
  radar: { read: number; universe: number; matches: number } | null;
  chartReadings: Pick<ReadChartsOutcome, "readThisRun" | "pending" | "outcomes"> | null;
  evaluationErrorCount: number;
  scoringErrorCount: number;
}

export type TriggerNightlyJobResult =
  | { status: "forbidden" }
  | { status: "invalid_input" }
  | { status: "busy" }
  | { status: "ok"; summary: TriggerNightlyJobSummary };

// True for anything a clean, complete run cannot produce: a failed retention
// purge, work the in-run deadline pushed to the
// next run (evaluation.strategiesDeferred/usersSkipped,
// scoring.usersSkipped/decisionsSkipped, the same for analysisScoring), a failed iv_index (kept out of
// `ok`, docs/adr/0054) or an evaluated session left without its IV index.
// So is a stored index level that differed from B3's: it is already overwritten, but something
// else wrote it or B3 revised it (docs/adr/0062).
// None of these flip `outcome.ok` or the summary's error counts, so without
// this check they would silently stop showing up anywhere but the cron's
// own logs. iv_index's `deferred` is not trouble: the backfill defers
// sessions every night until it drains (#264), and neither is instruments', which reads the
// newest session first and leaves older ones for later runs (ADR-0017). Any other source's is: sgs
// defers only when Bacen ate its start budget (#298), and so does ptax,
// which has no nightly-draining backfill queue (its first gap's cumulative
// fetch brings in all of history at once, docs/adr/0061). cvm_filings' is
// not either: it is the least urgent source and the asset page shows its
// freshness (docs/adr/0060); nor is cvm_fundamentals', which nothing reads
// yet and whose files left unread are read by the next run (docs/adr/0083).
// A sentiment step that threw is trouble; one that ran out of time, was
// rate limited or spent its provider's daily budget is not (docs/adr/0065).
// Nor is a fundamentals snapshot the deadline left unstarted or a newer
// stored one superseded; one that failed is (docs/adr/0087).
function hasUnsurfacedTrouble(outcome: Awaited<ReturnType<typeof runNightlyJobRecorded>>): boolean {
  if (
    outcome.sources.some(
      (source) =>
        source.error !== undefined ||
        source.newestSessionComputed === false ||
        source.correctedRows !== undefined ||
        (!isOffCriticalPathSource(source.source) &&
          source.source !== "instruments" &&
          source.deferred !== undefined),
    )
  ) {
    return true;
  }
  if (
    !outcome.accessLogPurge.ok ||
    !outcome.unverifiedAccountPurge.ok ||
    !outcome.sessionPurge.ok ||
    !outcome.nightlyRunPurge.ok
  ) {
    return true;
  }
  const { sentiment } = outcome;
  if (
    sentiment.labels.status === "failed" ||
    sentiment.newsTone.status === "failed" ||
    sentiment.provider.status === "failed"
  ) {
    return true;
  }
  if (
    outcome.evaluation !== null &&
    (outcome.evaluation.strategiesDeferred > 0 || outcome.evaluation.usersSkipped > 0)
  ) {
    return true;
  }
  if (outcome.radar !== null && (outcome.radar.status === "failed" || outcome.radar.errors > 0)) {
    return true;
  }
  if (
    outcome.chartReadings !== null &&
    (outcome.chartReadings.status === "failed" || outcome.chartReadings.errors > 0)
  ) {
    return true;
  }
  if (outcome.relativeStrength?.status === "failed") {
    return true;
  }
  if (outcome.fundamentals?.status === "failed") {
    return true;
  }
  return (
    outcome.scoring.usersSkipped > 0 ||
    outcome.scoring.decisionsSkipped > 0 ||
    outcome.analysisScoring.usersSkipped > 0 ||
    outcome.analysisScoring.analysesSkipped > 0
  );
}

function summarize(
  outcome: Awaited<ReturnType<typeof runNightlyJobRecorded>>,
): TriggerNightlyJobSummary {
  return {
    ok: outcome.ok,
    session: outcome.session,
    sources: outcome.sources.map((source) => ({
      source: source.source,
      status: sourceRunStatus(source),
    })),
    signalsWritten: outcome.evaluation ? outcome.evaluation.signalsWritten : null,
    decisionsScored: outcome.scoring.decisionsScored,
    analysesScored: outcome.analysisScoring.analysesScored,
    fundamentals: outcome.fundamentals
      ? {
          status: outcome.fundamentals.status,
          companies: outcome.fundamentals.companies,
          computed: outcome.fundamentals.computed,
        }
      : null,
    relativeStrength: outcome.relativeStrength
      ? {
          status: outcome.relativeStrength.status,
          compared: outcome.relativeStrength.compared,
          ranked: outcome.relativeStrength.ranked,
        }
      : null,
    radar: outcome.radar
      ? {
          read: outcome.radar.universe - outcome.radar.pending,
          universe: outcome.radar.universe,
          matches: outcome.radar.matches,
        }
      : null,
    chartReadings: outcome.chartReadings
      ? {
          readThisRun: outcome.chartReadings.readThisRun,
          pending: outcome.chartReadings.pending,
          outcomes: outcome.chartReadings.outcomes,
        }
      : null,
    evaluationErrorCount: outcome.evaluation ? outcome.evaluation.errors.length : 0,
    scoringErrorCount: outcome.scoring.errors.length + outcome.analysisScoring.errors.length,
  };
}

// Guards only the owner's own manual trigger, in-process: the cron route
// never goes through this action, so its own GET always runs regardless.
// This is a single-instance guard, not a cross-instance lock — a real
// Postgres advisory lock held across the whole purge/ingest/evaluate/score
// sequence would need one pinned connection for that entire span, which
// conflicts with this repo's own documented contract that each purge and
// ingest report their own outcome independently even when a later step
// throws (run-nightly-job.ts); wrapping the sequence in one transaction to
// hold that lock would silently change that contract instead of just
// gating who may start a run.
let nightlyJobInFlight = false;

// The owner's manual trigger (#51): a session-authenticated Server Action
// restricted to the OWNER_EMAILS allowlist, replacing the CRON_SECRET-gated
// POST the manual trigger used to be. The hidden UI on /configuracoes is
// never trusted on its own — this re-checks isOwner() itself, from the
// server's own session, on every call.
export async function triggerNightlyJobAction(input: unknown): Promise<TriggerNightlyJobResult> {
  if (!(await isOwner())) {
    return { status: "forbidden" };
  }

  const parsed = manualTriggerInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "invalid_input" };
  }

  if (nightlyJobInFlight) {
    return { status: "busy" };
  }

  nightlyJobInFlight = true;
  try {
    await recordAccess("nightly_triggered");
    const outcome = await runNightlyJobRecorded(getDb(), "manual", {
      session: parsed.data.session,
      backfillCvmFundamentals: true,
    });
    const summary = summarize(outcome);
    if (
      !outcome.ok ||
      summary.evaluationErrorCount > 0 ||
      summary.scoringErrorCount > 0 ||
      hasUnsurfacedTrouble(outcome)
    ) {
      // The redacted summary above is client-safe but not diagnosable; the
      // full outcome (raw provider/engine error strings, other users'
      // decisionId values) is logged server-side only, never returned.
      console.error("nightly job triggered manually with failures", outcome);
    }
    return { status: "ok", summary };
  } finally {
    nightlyJobInFlight = false;
  }
}
