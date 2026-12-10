import { getDb } from "@/db/client";
import type { CurrentUser } from "@/modules/auth";

import { ForexBacktestSummariesRepository } from "./forex-backtest-summaries-repository";
import { ForexIdeasRepository, type StoredForexIdeaRow } from "./forex-ideas-repository";
import {
  forexResearchFacts,
  type ForexResearchFactsResult,
  type ForexResearchIdeaFactsInput,
} from "./forex-research-facts";
import { ForexRepository } from "./forex-repository";
import { loadForexView } from "./forex-view-loader";
import { readForexPair, type ForexPairReading } from "./pair-reading";
import { forexStrategyById } from "./strategy-catalog";

// The reading the engine would compute for this idea's own pair, on bars up to the signal bar
// only (docs/adr/0090 section 14): no conversion candidates are needed here, since a reading
// never prices anything in the account currency.
async function loadIdeaReading(
  repository: ForexRepository,
  idea: StoredForexIdeaRow,
): Promise<ForexPairReading | null> {
  const until = new Date(idea.signalAt);
  const view = await loadForexView({
    repository,
    source: idea.source,
    pair: idea.pair,
    timeframe: "D1",
    accountCurrency: idea.settings.account.currency,
    userPairs: [],
    until,
  });
  return readForexPair(view, idea.settings.instrument, until);
}

async function loadIdeaInput(
  forexRepository: ForexRepository,
  summariesRepository: ForexBacktestSummariesRepository,
  ideasRepository: ForexIdeasRepository,
  idea: StoredForexIdeaRow,
): Promise<ForexResearchIdeaFactsInput | null> {
  if (forexStrategyById(idea.strategyId) === null) return null;
  const [reading, storedSummary, record] = await Promise.all([
    loadIdeaReading(forexRepository, idea),
    summariesRepository.read(idea.strategyId, idea.pair),
    ideasRepository.recordAt(new Date(idea.signalAt)),
  ]);
  return { idea, reading, summary: storedSummary?.summary ?? null, record };
}

export type LoadedForexResearchFacts = ForexResearchFactsResult;

// docs/adr/0090 section 14's facts loader: the session user's own ideas among the given ids
// (unknown or foreign ids are silently dropped, `ForexIdeasRepository.byIds`), each cut at its
// own signal bar, assembled by the pure `forexResearchFacts`, which is the one place deciding
// which position became which idea id (`ForexResearchFactsResult`) — this loader never recomputes
// that decision itself. No idea order is imposed here: the caller passes ids in the order it
// wants sent, and this returns facts in that same order, skipping any idea that is not usable (an
// unrecognized strategy id).
export async function loadForexResearchFacts(
  user: CurrentUser,
  ideaIds: readonly string[],
): Promise<LoadedForexResearchFacts> {
  const db = getDb();
  const ideasRepository = new ForexIdeasRepository(db, user);
  const forexRepository = new ForexRepository(db, user);
  const summariesRepository = new ForexBacktestSummariesRepository(db, user);

  const ideas = await ideasRepository.byIds(ideaIds);
  const byId = new Map(ideas.map((idea) => [idea.id, idea]));
  const ordered = ideaIds.flatMap((id) => byId.get(id) ?? []);

  const inputs = await Promise.all(
    ordered.map((idea) =>
      loadIdeaInput(forexRepository, summariesRepository, ideasRepository, idea),
    ),
  );
  const usable = inputs.flatMap((entry) => (entry === null ? [] : [entry]));
  return forexResearchFacts({ ideas: usable });
}
