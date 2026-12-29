import { cache } from "react";
import { sessionDateSchema, type AnalysisObjectKind } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { recordAccess } from "@/modules/audit";
import { forCurrentUser } from "@/modules/auth";
import { newestReadSession, recipeStructureById } from "@/modules/radar";

import {
  AnalysesRepository,
  type AnalysisUsage,
  type JournalAnalysis,
  type LatestAcceptedAnalysis,
} from "./analyses-repository";
import {
  AnalysisScoresRepository,
  type AnalysisScoreRow,
  type AnalysisTrackRecordStats,
} from "./analysis-scores-repository";
import {
  DecisionScoresRepository,
  type DecisionScoreRow,
  type TrackRecordStats,
} from "./decision-scores-repository";
import { DecisionsRepository, type DecisionListItem } from "./decisions-repository";
import { ForexResearchRepository, type ForexVerdictRecordRow } from "./forex-research-repository";
import { toForexOpinionVerdictView, type ForexOpinionVerdictView } from "./forex-research-view";
import { researchCalibration, type ResearchCalibration } from "./research-calibration";
import { ResearchRepository } from "./research-repository";
import { ResearchScoresRepository } from "./research-scores-repository";
import { withCitedFacts, type CitedFact } from "./cited-facts";
import { researchViewOf, type ResearchView } from "./research-view";

export const getMyDecisions = cache(async (): Promise<DecisionListItem[]> => {
  const repository = await forCurrentUser(getDb(), DecisionsRepository);
  await recordAccess("decisions_read");
  return repository.listMine();
});

// The journal's score column, batched over this user's own decisions in one
// query (brief item 4): a decision with no score row yet is simply absent
// from the map, and `JournalEntry` renders "pendente" for it.
export const getMyDecisionScores = cache(
  async (decisionIds: readonly string[]): Promise<Map<string, DecisionScoreRow>> => {
    if (decisionIds.length === 0) return new Map();
    const repository = await forCurrentUser(getDb(), DecisionScoresRepository);
    await recordAccess("decisions_read");
    return repository.findForDecisions(decisionIds);
  },
);

export const getMyTrackRecordStats = cache(async (): Promise<TrackRecordStats> => {
  const repository = await forCurrentUser(getDb(), DecisionScoresRepository);
  await recordAccess("decisions_read");
  return repository.trackRecordStats("real");
});

// The paper portfolios' own record (docs/adr/0085 "Paper decisions are scored apart"), shown in its
// own panel.
export const getMyPaperTrackRecordStats = cache(async (): Promise<TrackRecordStats> => {
  const repository = await forCurrentUser(getDb(), DecisionScoresRepository);
  await recordAccess("decisions_read");
  return repository.trackRecordStats("paper");
});

// SignalRow's own "answered" state (brief item 5), batched over the given
// page of signal ids in one query instead of one per row (and independent
// of `listMine`'s `JOURNAL_LIMIT`): a signal with no decision yet
// is simply absent from the map.
export async function getMyDecisionsBySignalId(
  signalIds: readonly string[],
): Promise<Map<string, DecisionListItem>> {
  const repository = await forCurrentUser(getDb(), DecisionsRepository);
  await recordAccess("decisions_read");
  return repository.findForSignals(signalIds);
}

// The `/carteira` row's own "answered" state, batched the same way over the
// given page of contemplated operation ids.
export async function getMyDecisionsByOperationId(
  operationIds: readonly string[],
): Promise<Map<string, DecisionListItem>> {
  const repository = await forCurrentUser(getDb(), DecisionsRepository);
  await recordAccess("decisions_read");
  return repository.findLatestForOperations(operationIds);
}

// A suggestion card's own "answered" state (docs/adr/0067), batched over the cards on screen.
export async function getMyDecisionsBySuggestionId(
  suggestionIds: readonly string[],
): Promise<Map<string, DecisionListItem>> {
  const repository = await forCurrentUser(getDb(), DecisionsRepository);
  await recordAccess("decisions_read");
  return repository.findForSuggestions(suggestionIds);
}

// The portfolio's open operations' own latest decision, batched the same way.
export async function getMyDecisionsByHeldOperationId(
  operationIds: readonly string[],
): Promise<Map<string, DecisionListItem>> {
  const repository = await forCurrentUser(getDb(), DecisionsRepository);
  await recordAccess("decisions_read");
  return repository.findLatestForHeldOperations(operationIds);
}

// The latest accepted AI analysis per subject of one kind, batched over a
// page of ids (docs/adr/0057): a subject with none yet is simply absent
// from the map.
export async function getMyLatestAnalyses(
  subjectKind: AnalysisObjectKind,
  subjectIds: readonly string[],
): Promise<Map<string, LatestAcceptedAnalysis & { cited: CitedFact[] }>> {
  const repository = await forCurrentUser(getDb(), AnalysesRepository);
  await recordAccess("decisions_read");
  const latest = await repository.latestAccepted(subjectKind, subjectIds);
  return new Map([...latest].map(([id, analysis]) => [id, withCitedFacts(analysis)]));
}

// The journal's analyses (docs/adr/0058): every accepted one, newest first.
export const getMyJournalAnalyses = cache(async (): Promise<JournalAnalysis[]> => {
  const repository = await forCurrentUser(getDb(), AnalysesRepository);
  await recordAccess("decisions_read");
  return repository.listAcceptedForJournal();
});

export const getMyAnalysisScores = cache(
  async (requestIds: readonly string[]): Promise<Map<string, AnalysisScoreRow>> => {
    if (requestIds.length === 0) return new Map();
    const repository = await forCurrentUser(getDb(), AnalysisScoresRepository);
    await recordAccess("decisions_read");
    return repository.findForRequests(requestIds);
  },
);

export const getMyAnalysisTrackRecordStats = cache(async (): Promise<AnalysisTrackRecordStats> => {
  const repository = await forCurrentUser(getDb(), AnalysisScoresRepository);
  await recordAccess("decisions_read");
  return repository.trackRecordStats();
});

export const getMyAnalysisUsage = cache(async (): Promise<AnalysisUsage> => {
  const repository = await forCurrentUser(getDb(), AnalysesRepository);
  await recordAccess("decisions_read");
  return repository.usageThisMonth();
});

export async function getMyCurrentResearch(): Promise<ResearchView | null> {
  const db = getDb();
  const newest = await newestReadSession(db);
  if (newest === null) return null;
  const repository = await forCurrentUser(db, ResearchRepository);
  await recordAccess("decisions_read");
  const research = await repository.latest();
  if (!research || research.newestClose !== newest) return null;
  const decisions = await (
    await forCurrentUser(db, DecisionsRepository)
  ).findForResearchIdeas(research.ideas.map((idea) => idea.id));
  return researchViewOf({
    research,
    decisions,
    newestReadSession: sessionDateSchema.parse(newest),
  });
}

export async function getMyResearchCalibration(): Promise<ResearchCalibration> {
  const repository = await forCurrentUser(getDb(), ResearchScoresRepository);
  await recordAccess("decisions_read");
  return researchCalibration(await repository.allMine());
}

// A forex idea card's own "answered" state (docs/adr/0090 section 14), batched over the ids on
// screen and already labelled (`toForexOpinionVerdictView`, shared with the live "Pedir a opinião
// do Fetha" action so the two never drift): an idea with no verdict yet is simply absent from the
// map.
export const getMyForexVerdicts = cache(
  async (ideaIds: readonly string[]): Promise<Map<string, ForexOpinionVerdictView>> => {
    if (ideaIds.length === 0) return new Map();
    const repository = await forCurrentUser(getDb(), ForexResearchRepository);
    await recordAccess("decisions_read");
    const stored = await repository.latestPerIdea(ideaIds);
    return new Map(
      Array.from(stored.entries(), ([ideaId, verdict]) => [
        ideaId,
        toForexOpinionVerdictView(verdict),
      ]),
    );
  },
);

export const getMyForexVerdictRecord = cache(async (): Promise<ForexVerdictRecordRow[]> => {
  const repository = await forCurrentUser(getDb(), ForexResearchRepository);
  await recordAccess("decisions_read");
  return repository.record();
});

export async function getMyResearchIdeaLot(ideaId: string) {
  const repository = await forCurrentUser(getDb(), ResearchRepository);
  await recordAccess("decisions_read");
  const idea = await repository.findIdea(ideaId);
  const structure = idea ? recipeStructureById(idea.recipeId) : null;
  if (!idea || !structure) return null;
  return {
    underlying: idea.underlying,
    structureId: structure.id,
    legs: idea.legs.map(({ role, side, ticker, quantity }) => ({ role, side, ticker, quantity })),
  };
}

export const hasMySuggestionOrResearchDecision = cache(async (): Promise<boolean> => {
  const repository = await forCurrentUser(getDb(), DecisionsRepository);
  await recordAccess("decisions_read");
  return repository.hasSuggestionOrResearchDecision();
});
