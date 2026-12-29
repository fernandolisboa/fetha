import { z } from "zod";

import { safeDbErrorMessage } from "@/db/pg-error";
import { fundamentalsSnapshotErrors } from "@/modules/fundamentals";
import type { SourceOutcome } from "@/modules/market-data";
import { relativeStrengthErrors, relativeStrengthStatuses } from "@/modules/relative-strength";
import { providerFailureReasonSchema } from "@/modules/sentiment/client";

import type { NightlyJobOutcome } from "./run-nightly-job";

const purgeReportSchema = z.union([
  z.object({ ok: z.literal(true), deleted: z.number().int().nonnegative() }),
  z.object({ ok: z.literal(false) }),
]);

const sourceReportSchema = z.object({
  source: z.string(),
  status: z.enum(["ok", "skipped", "pending", "failed"]),
  rowCount: z.number().int().nonnegative(),
  skippedRows: z.number().int().nonnegative().optional(),
  correctedRows: z.number().int().positive().optional(),
  deferred: z.number().int().nonnegative().optional(),
  newestSessionComputed: z.boolean().optional(),
  error: z.string().optional(),
});

const evaluationReportSchema = z.object({
  signalsWritten: z.number().int().nonnegative(),
  strategiesDeferred: z.number().int().nonnegative(),
  usersSkipped: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
});

const scoringReportSchema = z.object({
  decisionsScored: z.number().int().nonnegative(),
  usersSkipped: z.number().int().nonnegative(),
  decisionsSkipped: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
});

const analysisScoringReportSchema = z.object({
  analysesScored: z.number().int().nonnegative(),
  usersSkipped: z.number().int().nonnegative(),
  analysesSkipped: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
});

const suggestionScoringReportSchema = z.object({
  scored: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
});

const researchScoringReportSchema = z.object({
  scored: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
});

const planSignalScoringReportSchema = z.object({
  usersEvaluated: z.number().int().nonnegative(),
  usersSkipped: z.number().int().nonnegative(),
  signalsWritten: z.number().int().nonnegative(),
  signalsCleared: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
});

const rebalancesReportSchema = z.object({
  portfoliosEvaluated: z.number().int().nonnegative(),
  portfoliosSkipped: z.number().int().nonnegative(),
  proposalsWritten: z.number().int().nonnegative(),
  empty: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
});

const sentimentReportSchema = z.object({
  labels: z.object({
    status: z.enum(["off", "ran", "failed"]),
    labelled: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
    unreadable: z.number().int().nonnegative(),
    retryLater: z.number().int().nonnegative(),
    deferred: z.number().int().nonnegative(),
  }),
  // Absent from runs recorded from #517 on, which retired GDELT.
  newsTone: z
    .object({
      status: z.enum(["ran", "rate_limited", "failed"]),
      refreshed: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
      deferred: z.number().int().nonnegative(),
    })
    .optional(),
  provider: z.object({
    status: z.enum(["off", "ran", "budget_spent", "rate_limited", "failed"]),
    refreshed: z.number().int().nonnegative(),
    articles: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    deferred: z.number().int().nonnegative(),
    // Absent from runs recorded before #517.
    reasons: z.record(providerFailureReasonSchema, z.number().int().positive()).optional(),
  }),
});

const fundamentalsReportSchema = z.object({
  status: z.enum(["ok", "deadline", "superseded", "failed"]),
  companies: z.number().int().nonnegative(),
  computed: z.number().int().nonnegative(),
  error: z.enum(fundamentalsSnapshotErrors).nullable(),
});

const relativeStrengthReportSchema = z.object({
  status: z.enum(relativeStrengthStatuses),
  compared: z.number().int().nonnegative(),
  ranked: z.number().int().nonnegative(),
  error: z.enum(relativeStrengthErrors).nullable(),
});

const radarReportSchema = z.object({
  status: z.enum(["ok", "pending", "failed"]),
  universe: z.number().int().nonnegative(),
  readThisRun: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  matches: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  // Absent from runs recorded before #517.
  unchecked: z
    .array(
      z.object({
        reason: z.string().regex(/^(engine_error:|missing:)?[a-z0-9_]{1,40}$/),
        recipes: z.number().int().positive(),
        checks: z.number().int().positive(),
      }),
    )
    .optional(),
});

const chartReadingsReportSchema = z.object({
  status: z.enum(["ok", "pending", "failed"]),
  universe: z.number().int().nonnegative(),
  readThisRun: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  outcomes: z.enum(["stored", "kept", "pending", "failed"]),
  errorCount: z.number().int().nonnegative(),
});

// A completed run's report: every field is a count or a closed-vocabulary
// status, never an id, email or the raw error string evaluation/scoring
// themselves produce (those can carry a decisionId or an engine detail
// string) — only a source's own SourceOutcome.error survives, and it is
// already sanitized by safeDbErrorMessage before this module ever sees it.
const completedReportSchema = z.object({
  session: z.string().nullable(),
  okSessions: z.array(z.string()),
  sources: z.array(sourceReportSchema),
  accessLogPurge: purgeReportSchema,
  unverifiedAccountPurge: purgeReportSchema,
  sessionPurge: purgeReportSchema,
  nightlyRunPurge: purgeReportSchema,
  evaluation: evaluationReportSchema.nullable(),
  scoring: scoringReportSchema,
  analysisScoring: analysisScoringReportSchema,
  // Optional: runs stored before docs/adr/0067 have no such field.
  suggestionScoring: suggestionScoringReportSchema.optional(),
  // Optional: runs stored before docs/adr/0076 have no such field.
  researchScoring: researchScoringReportSchema.optional(),
  // Optional: runs stored before ticket #381 have no such field.
  planSignalScoring: planSignalScoringReportSchema.optional(),
  // Optional: runs stored before docs/adr/0093 have no such field.
  rebalances: rebalancesReportSchema.optional(),
  // Absent from runs recorded before #310.
  sentiment: sentimentReportSchema.optional(),
  // Absent from runs recorded before #409.
  fundamentals: fundamentalsReportSchema.nullable().optional(),
  // Absent from runs recorded before #491.
  relativeStrength: relativeStrengthReportSchema.nullable().optional(),
  radar: radarReportSchema.nullable(),
  // Absent from runs recorded before #454.
  chartReadings: chartReadingsReportSchema.nullable().optional(),
});

// A run that threw before it could produce a NightlyJobOutcome at all: the
// only thing worth keeping is a sanitized message, built the same way
// ingest.ts already sanitizes a source's own error (SQLSTATE plus
// constraint for a Postgres error, never driver text).
const thrownReportSchema = z.object({ error: z.string() });

export const nightlyRunReportSchema = z.union([completedReportSchema, thrownReportSchema]);

export type NightlyRunReport = z.infer<typeof nightlyRunReportSchema>;

export function sourceRunStatus(
  source: Pick<SourceOutcome, "skipped" | "pending" | "error">,
): "ok" | "skipped" | "pending" | "failed" {
  if (source.error !== undefined) {
    return "failed";
  }
  if (source.pending) {
    return "pending";
  }
  return source.skipped ? "skipped" : "ok";
}

export function buildNightlyRunReport(outcome: NightlyJobOutcome): NightlyRunReport {
  return {
    session: outcome.session,
    okSessions: outcome.okSessions,
    sources: outcome.sources.map((source) => ({
      source: source.source,
      status: sourceRunStatus(source),
      rowCount: source.rowCount,
      ...(source.skippedRows !== undefined ? { skippedRows: source.skippedRows } : {}),
      ...(source.correctedRows !== undefined ? { correctedRows: source.correctedRows } : {}),
      ...(source.deferred !== undefined ? { deferred: source.deferred } : {}),
      ...(source.newestSessionComputed !== undefined
        ? { newestSessionComputed: source.newestSessionComputed }
        : {}),
      ...(source.error !== undefined ? { error: source.error } : {}),
    })),
    accessLogPurge: outcome.accessLogPurge,
    unverifiedAccountPurge: outcome.unverifiedAccountPurge,
    sessionPurge: outcome.sessionPurge,
    nightlyRunPurge: outcome.nightlyRunPurge,
    evaluation: outcome.evaluation
      ? {
          signalsWritten: outcome.evaluation.signalsWritten,
          strategiesDeferred: outcome.evaluation.strategiesDeferred,
          usersSkipped: outcome.evaluation.usersSkipped,
          errorCount: outcome.evaluation.errors.length,
        }
      : null,
    scoring: {
      decisionsScored: outcome.scoring.decisionsScored,
      usersSkipped: outcome.scoring.usersSkipped,
      decisionsSkipped: outcome.scoring.decisionsSkipped,
      errorCount: outcome.scoring.errors.length,
    },
    analysisScoring: {
      analysesScored: outcome.analysisScoring.analysesScored,
      usersSkipped: outcome.analysisScoring.usersSkipped,
      analysesSkipped: outcome.analysisScoring.analysesSkipped,
      errorCount: outcome.analysisScoring.errors.length,
    },
    suggestionScoring: {
      scored: outcome.suggestionScoring.scored,
      skipped: outcome.suggestionScoring.skipped,
      errorCount: outcome.suggestionScoring.errors,
    },
    researchScoring: {
      scored: outcome.researchScoring.scored,
      skipped: outcome.researchScoring.skipped,
      errorCount: outcome.researchScoring.errors,
    },
    planSignalScoring: {
      usersEvaluated: outcome.planSignalScoring.usersEvaluated,
      usersSkipped: outcome.planSignalScoring.usersSkipped,
      signalsWritten: outcome.planSignalScoring.signalsWritten,
      signalsCleared: outcome.planSignalScoring.signalsCleared,
      errorCount: outcome.planSignalScoring.errors,
    },
    rebalances: {
      portfoliosEvaluated: outcome.rebalances.portfoliosEvaluated,
      portfoliosSkipped: outcome.rebalances.portfoliosSkipped,
      proposalsWritten: outcome.rebalances.proposalsWritten,
      empty: outcome.rebalances.empty,
      errorCount: outcome.rebalances.errors,
    },
    sentiment: {
      labels: { ...outcome.sentiment.labels },
      provider: { ...outcome.sentiment.provider },
    },
    fundamentals: outcome.fundamentals
      ? {
          status: outcome.fundamentals.status,
          companies: outcome.fundamentals.companies,
          computed: outcome.fundamentals.computed,
          error: outcome.fundamentals.error,
        }
      : null,
    relativeStrength: outcome.relativeStrength
      ? {
          status: outcome.relativeStrength.status,
          compared: outcome.relativeStrength.compared,
          ranked: outcome.relativeStrength.ranked,
          error: outcome.relativeStrength.error,
        }
      : null,
    radar: outcome.radar
      ? {
          status: outcome.radar.status,
          universe: outcome.radar.universe,
          readThisRun: outcome.radar.readThisRun,
          pending: outcome.radar.pending,
          matches: outcome.radar.matches,
          errorCount: outcome.radar.errors,
          unchecked: outcome.radar.unchecked,
        }
      : null,
    chartReadings: outcome.chartReadings
      ? {
          status: outcome.chartReadings.status,
          universe: outcome.chartReadings.universe,
          readThisRun: outcome.chartReadings.readThisRun,
          pending: outcome.chartReadings.pending,
          outcomes: outcome.chartReadings.outcomes,
          errorCount: outcome.chartReadings.errors,
        }
      : null,
  };
}

export function buildThrownNightlyRunReport(error: unknown): NightlyRunReport {
  return { error: safeDbErrorMessage(error) };
}
