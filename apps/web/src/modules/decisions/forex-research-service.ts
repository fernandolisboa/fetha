import {
  checkResearchCitations,
  checkResearchIdeas,
  type AnalysisFacts,
  type ForexResearchOutput,
  type ModelFamily,
} from "@fetha/contracts";
import { forexResearchPrompt } from "@fetha/prompts";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";
import type { ScopedUser } from "@/lib/user-scoped-repository";

import { askUnderCap, completeRejected, type AnalysisRepositoryPort } from "./analysis-service";
import { AnalysesRepository } from "./analyses-repository";
import type { AnalysisModelClient } from "./analysis-model";
import {
  ForexResearchRepository,
  type NewForexIdeaVerdict,
  type StoredForexIdeaVerdict,
} from "./forex-research-repository";

export type RequestForexResearchResult =
  | { status: "unavailable" | "not_ready" | "cap_reached" | "rejected" | "failed" }
  | {
      status: "accepted";
      requestId: string;
      overview: string;
      verdicts: readonly StoredForexIdeaVerdict[];
    };

export interface ForexResearchStorePort {
  storeAccepted: (input: {
    requestId: string;
    completion: Parameters<ForexResearchRepository["storeAccepted"]>[0]["completion"];
    verdicts: readonly NewForexIdeaVerdict[];
  }) => Promise<void>;
  latestPerIdea: (ideaIds: readonly string[]) => Promise<Map<string, StoredForexIdeaVerdict>>;
}

export interface RequestForexResearchDeps {
  db: Database;
  user: ScopedUser;
  client: AnalysisModelClient | null;
  model: string;
  family: ModelFamily;
  onRejected?: (modelId: string) => void;
  mustStartBy?: number;
  clock?: () => number;
  loadFacts?: (
    ideaIds: readonly string[],
  ) => Promise<{ facts: AnalysisFacts; ideaIds: readonly string[] }>;
  repository?: AnalysisRepositoryPort;
  store?: ForexResearchStorePort;
  newId?: () => string;
}

export interface RequestForexResearchInput {
  ideaIds: readonly string[];
}

function positionOf(path: string): number {
  return Number(path.slice("ideas.".length));
}

// "Pedir a opinião do Fetha" (docs/adr/0090 section 14), the same pattern as
// `requestResearch` (docs/adr/0076): ADR-0057's reservation, cap and classification over
// `forex-research@1`'s own contract. Before anything is loaded or reserved, an idea that already
// carries a verdict is dropped from the ids sent — asking Fetha again about it would waste the
// facts assembly and the model call on a verdict the record already counts.
export async function requestForexResearch(
  deps: RequestForexResearchDeps,
  input: RequestForexResearchInput,
): Promise<RequestForexResearchResult> {
  if (!deps.client) return { status: "unavailable" };

  const store: ForexResearchStorePort =
    deps.store ?? new ForexResearchRepository(deps.db, deps.user);
  const alreadyVerdicted = await store.latestPerIdea(input.ideaIds);
  const toAsk = input.ideaIds.filter((id) => !alreadyVerdicted.has(id));
  if (toAsk.length === 0) return { status: "not_ready" };

  const loadFacts =
    deps.loadFacts ?? (() => Promise.resolve({ facts: { ideas: [] }, ideaIds: [] }));
  const loaded = await loadFacts(toAsk);
  if (loaded.ideaIds.length === 0) return { status: "not_ready" };
  if (deps.mustStartBy !== undefined && (deps.clock ?? Date.now)() > deps.mustStartBy) {
    return { status: "failed" };
  }

  const repository: AnalysisRepositoryPort =
    deps.repository ?? new AnalysesRepository(deps.db, deps.user);
  const requestId = (deps.newId ?? (() => crypto.randomUUID()))();

  const asked = await askUnderCap(
    { ...deps, client: deps.client },
    repository,
    {
      subjectKind: "forex_research",
      subjectId: requestId,
      inputs: { subject: "forex_research", facts: loaded.facts },
    },
    forexResearchPrompt,
  );
  if (asked.status !== "parsed") return { status: asked.status };
  const { requestId: reservedId, output, model, usage } = asked;

  const coverage = checkResearchIdeas({ subject: "forex_research", facts: loaded.facts }, output);
  if (!coverage.ok) {
    await completeRejected(
      repository,
      reservedId,
      { kind: "research_ideas", problem: coverage.problem },
      model,
      usage,
    );
    return { status: "rejected" };
  }
  const citation = checkResearchCitations(
    { subject: "forex_research", facts: loaded.facts },
    output,
  );
  if (!citation.ok) {
    await completeRejected(
      repository,
      reservedId,
      {
        kind: "citation",
        uncitedFigures: citation.uncitedFigures,
        unknownPaths: citation.unknownPaths,
      },
      model,
      usage,
    );
    return { status: "rejected" };
  }

  const verdicts = verdictsOf(loaded.ideaIds, output);

  try {
    await store.storeAccepted({
      requestId: reservedId,
      completion: {
        outcome: "accepted",
        output,
        reason: null,
        model,
        inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens,
        claim: null,
      },
      verdicts,
    });
  } catch (error) {
    console.error("requestForexResearch storage failed", safeDbErrorMessage(error));
    await completeRejected(repository, reservedId, { kind: "storage" }, model, usage);
    return { status: "rejected" };
  }

  const stored = await store.latestPerIdea(verdicts.map((verdict) => verdict.ideaId));
  return {
    status: "accepted",
    requestId: reservedId,
    overview: output.overview,
    verdicts: verdicts.flatMap((verdict) => stored.get(verdict.ideaId) ?? []),
  };
}

function verdictsOf(
  ideaIds: readonly string[],
  output: ForexResearchOutput,
): NewForexIdeaVerdict[] {
  const verdicts: NewForexIdeaVerdict[] = output.ideas.flatMap((answer) => {
    const position = positionOf(answer.idea);
    const ideaId = ideaIds[position];
    if (ideaId === undefined) return [];
    return [
      {
        ideaId,
        position,
        verdict: answer.verdict,
        justification: answer.justification,
        alerts: answer.alerts,
        inputsCited: answer.inputsCited,
      },
    ];
  });
  return verdicts.sort((a, b) => a.position - b.position);
}
