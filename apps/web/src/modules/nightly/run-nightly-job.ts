import type { Database } from "@/db/client";
import type { AccessLogPurgeOutcome } from "@/modules/audit";
import type { ExpiredSessionPurgeOutcome, UnverifiedAccountPurgeOutcome } from "@/modules/auth";
import type { EvaluateSignalsOutcome } from "@/modules/strategies";
import type {
  ScoreAnalysesOutcome,
  ScoreDecisionsOutcome,
  ScoreResearchOutcome,
} from "@/modules/decisions";
import type { FundamentalsSnapshotOutcome } from "@/modules/fundamentals";
import type { IngestOutcome, SourceOutcome } from "@/modules/market-data";
import type { RadarScanOutcome, ScoreSuggestionsOutcome } from "@/modules/radar";
import type { EvaluatePlanSignalsOutcome } from "@/modules/plans";
import type { EvaluateRebalancesOutcome } from "@/modules/portfolio";
import type { RelativeStrengthOutcome } from "@/modules/relative-strength";

import { purgeExpiredAccessLog } from "@/modules/audit";
import {
  purgeExpiredSessions,
  purgeUnverifiedAccounts,
  readE2EInstrumentsRecordingsDirectory,
} from "@/modules/auth";
import { readCharts, type ReadChartsOutcome } from "@/modules/chart-readings";
import { scoreDueAnalyses, scoreDueDecisions, scoreDueResearch } from "@/modules/decisions";
import { computeFundamentalsSnapshot } from "@/modules/fundamentals";
import { continueIvIndexBackfill, ingest, type IngestOptions } from "@/modules/market-data";
import { evaluatePlanSignals } from "@/modules/plans";
import { evaluateRebalances, heldTickersOfAnyUser } from "@/modules/portfolio";
import { scanRadar, scoreDueSuggestions } from "@/modules/radar";
import { computeRelativeStrength } from "@/modules/relative-strength";
import { runSentimentJob, type SentimentJobOutcome } from "@/modules/sentiment";
import { evaluateSignalsForSession } from "@/modules/strategies";
import { watchedTickersOfAnyUser } from "@/modules/watchlist";

import { purgeExpiredNightlyRuns, type NightlyRunPurgeOutcome } from "./nightly-runs-repository";

export interface NightlyJobOptions {
  session?: string;
  // The owner's manual trigger backfills one past year of CVM statements
  // per run (docs/adr/0083); the cron never does.
  backfillCvmFundamentals?: boolean;
}

export interface NightlyJobOutcome {
  ok: boolean;
  session: string | null;
  okSessions: string[];
  sources: SourceOutcome[];
  evaluation: EvaluateSignalsOutcome | null;
  scoring: ScoreDecisionsOutcome;
  analysisScoring: ScoreAnalysesOutcome;
  suggestionScoring: ScoreSuggestionsOutcome;
  researchScoring: ScoreResearchOutcome;
  planSignalScoring: EvaluatePlanSignalsOutcome;
  rebalances: EvaluateRebalancesOutcome;
  fundamentals: FundamentalsSnapshotOutcome | null;
  relativeStrength: RelativeStrengthOutcome | null;
  radar: RadarScanOutcome | null;
  chartReadings: ReadChartsOutcome | null;
  sentiment: SentimentJobOutcome;
  accessLogPurge: AccessLogPurgeOutcome;
  unverifiedAccountPurge: UnverifiedAccountPurgeOutcome;
  sessionPurge: ExpiredSessionPurgeOutcome;
  nightlyRunPurge: NightlyRunPurgeOutcome;
}

// Both the cron route and the owner's manual trigger page set their own
// `export const maxDuration = 300` (Next.js requires that literal in each
// route/page file, so it cannot be imported from here); this mirrors it for
// the deadline math both share.
const MAX_DURATION_SECONDS = 300;
const SAFETY_MARGIN_MS = 15_000;

// Gated on the cotahist source's own outcome, not the whole run's `ok`:
// cotahist is the only source candles come from, so a
// night Bacen SGS or the instruments registry fails must not suppress
// evaluation for every session cotahist actually drained cleanly — that
// suppression previously compounded silently because `since` was anchored
// on the ingestion calendar instead of each user's own watermark
// (evaluate-signals.ts), so the skipped sessions were never retried once a
// later run's drained range moved past them.
function cotahistSucceeded(result: IngestOutcome): boolean {
  const cotahist = result.sources.find((source) => source.source === "cotahist");
  return cotahist !== undefined && cotahist.error === undefined;
}

// docs/adr/0091: market-data never depends on watchlist or portfolio itself, so the nightly job
// is the one that gathers who follows or holds what and hands ingest() the plain ticker list. A
// failure here degrades to an empty universe rather than failing the whole run: `ingest()`'s own
// `proventos` step then simply has nothing to fetch this invocation, not a 500.
async function cashDistributionCandidateTickers(db: Database): Promise<string[]> {
  try {
    const [watched, held] = await Promise.all([
      watchedTickersOfAnyUser(db),
      heldTickersOfAnyUser(db),
    ]);
    return [...new Set([...watched, ...held])];
  } catch (error) {
    console.error("cashDistributionCandidateTickers failed, degrading to an empty universe", error);
    return [];
  }
}

async function ingestOptions(db: Database, options: NightlyJobOptions): Promise<IngestOptions> {
  const instrumentsRecordingsDirectory = readE2EInstrumentsRecordingsDirectory();
  return {
    ...(options.session ? { session: options.session } : {}),
    // The e2e suite, the only caller with recordings, never reads past
    // years' statements, so it does not download them (docs/adr/0083).
    ...(options.backfillCvmFundamentals && !instrumentsRecordingsDirectory
      ? { backfillCvmFundamentals: true }
      : {}),
    ...(instrumentsRecordingsDirectory ? { instrumentsRecordingsDirectory } : {}),
    cashDistributionCandidateTickers: await cashDistributionCandidateTickers(db),
  };
}

function ivIndexComputed(result: IngestOutcome): boolean {
  return (
    result.sources.find((source) => source.source === "iv_index")?.newestSessionComputed === true
  );
}

// Shared by the cron GET handler and the owner's manual Server Action
// (#51): both need the exact same purge -> ingest -> evaluate -> score -> plan signals ->
// fundamentals -> relative strength -> radar -> chart readings -> sentiment -> IV index backfill
// sequence and response shape, only the caller and its authorization differ.
export async function runNightlyJob(
  db: Database,
  options: NightlyJobOptions = {},
): Promise<NightlyJobOutcome> {
  const startedAt = Date.now();
  // Retention purges run first, so a night ingestion throws cannot skip the
  // deletions the privacy policy promises (docs/adr/0016, 0027, 0033). Each
  // reports its own failure alongside, never as a 500.
  const accessLogPurge = await purgeExpiredAccessLog(db);
  const unverifiedAccountPurge = await purgeUnverifiedAccounts(db);
  const sessionPurge = await purgeExpiredSessions(db);
  const nightlyRunPurge = await purgeExpiredNightlyRuns(db);
  const result = await ingest(db, await ingestOptions(db, options));
  const deadlineAt = startedAt + MAX_DURATION_SECONDS * 1000 - SAFETY_MARGIN_MS;
  const evaluation =
    cotahistSucceeded(result) && result.okSessions.length > 0
      ? await evaluateSignalsForSession(db, result.okSessions, { deadlineAt })
      : null;

  // Scoring is chained after evaluation, same run, same deadline (#29): its
  // own failures never turn an otherwise successful ingestion response into
  // a failed one, reported alongside it the same way evaluation's are.
  const scoringInput = { okSessions: cotahistSucceeded(result) ? result.okSessions : [] };
  const scoring = await scoreDueDecisions(db, scoringInput, { deadlineAt });
  // AI analyses' outlooks are scored right after decisions, on the same
  // as-of session and deadline (docs/adr/0058).
  const analysisScoring = await scoreDueAnalyses(db, scoringInput, { deadlineAt });
  // Fetha's own suggestions are scored on the same as-of session decisions were (docs/adr/0067).
  const suggestionScoring = await scoreDueSuggestions(db, scoring.asOfSession, { deadlineAt });
  // The ideas of the user's own researches, every verdict, right after (docs/adr/0076).
  const researchScoring = await scoreDueResearch(db, scoring.asOfSession, { deadlineAt });
  // Every executed plan's rules, on the same as-of session decisions were scored on (ADR-0079
  // addendum, ticket #381): target hit, stop hit, roll due, expiry near, written to `plan_signals`
  // — its own store, not the strategy-scoped `signals` table (see the ADR addendum for why).
  const planSignalScoring = await evaluatePlanSignals(db, scoring.asOfSession, { deadlineAt });
  // Each portfolio's target, on the same as-of session (docs/adr/0093): a due policy stores one
  // rebalance proposal per portfolio and session for /sinais.
  const rebalances = await evaluateRebalances(db, scoring.asOfSession, { deadlineAt });
  // The fundamentals snapshot reads the newest session's close once its candles are in
  // (docs/adr/0087); a failed night leaves the previous snapshot in place.
  const fundamentals =
    cotahistSucceeded(result) && result.session
      ? await computeFundamentalsSnapshot(db, { session: result.session, deadlineAt })
      : null;
  // The relative-strength ranking of the newest session (docs/adr/0103).
  const relativeStrength =
    cotahistSucceeded(result) && result.session
      ? await computeRelativeStrength(db, { session: result.session, deadlineAt })
      : null;
  // The radar reads the newest session's close after everything a user's own data depends on
  // (docs/adr/0066): it is resumable, so whatever the deadline leaves the next run reads.
  const radar =
    cotahistSucceeded(result) && result.session
      ? await scanRadar(db, {
          session: result.session,
          ivIndexComputed: ivIndexComputed(result),
          deadlineAt,
        })
      : null;
  // Chart readings on the newest session (docs/adr/0096): resumable like the radar.
  const chartReadings =
    cotahistSucceeded(result) && result.session
      ? await readCharts(db, { session: result.session, deadlineAt })
      : null;
  // Nothing else reads sentiment, and its failures never fail the run (docs/adr/0065).
  const sentiment = await runSentimentJob(db, { deadlineAt });
  const backfilled = options.session
    ? result
    : await continueIvIndexBackfill(db, result, { deadlineAt });

  return {
    ...backfilled,
    evaluation,
    scoring,
    analysisScoring,
    suggestionScoring,
    researchScoring,
    planSignalScoring,
    rebalances,
    fundamentals,
    relativeStrength,
    radar,
    chartReadings,
    sentiment,
    accessLogPurge,
    unverifiedAccountPurge,
    sessionPurge,
    nightlyRunPurge,
  };
}
