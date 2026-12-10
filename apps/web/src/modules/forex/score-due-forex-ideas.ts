import { engine, type MarketView } from "@fetha/engine";

import type { Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";

import { activeSource, ForexRepository } from "./forex-repository";
import { ForexIdeasRepository, type StoredForexIdeaRow } from "./forex-ideas-repository";
import { loadForexView } from "./forex-view-loader";
import { pairHistory } from "./refresh-plan";
import { scoreForexIdea, type ScoreForexIdeaResult } from "./score-forex-idea";

const EMPTY_VIEW: MarketView = {
  calendar: [],
  candles: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

function sideOf(idea: StoredForexIdeaRow): "long" | "short" {
  return idea.side === "buy" ? "long" : "short";
}

export type ScoredForexIdea = { ideaId: string; result: ScoreForexIdeaResult };

// docs/adr/0090 section 9: every open idea tried once per sync, over the candles fetched then.
// Terminal outcomes (`closed`, `not_filled`, `unscorable`) are written; `open`, `wait` and the
// retriable `insufficient_data` write nothing, so the idea is tried again at the next sync.
export async function scoreDueForexIdeas(
  db: Database,
  user: ScopedUser,
  { now, secret }: { now: Date; secret: string },
): Promise<ScoredForexIdea[]> {
  const repository = new ForexRepository(db, user);
  const ideasRepository = new ForexIdeasRepository(db, user);

  const open = await ideasRepository.openIdeas();
  if (open.length === 0) return [];

  const settings = await repository.settings(secret);
  const source = activeSource(settings);
  const nowInstant = now.toISOString();
  const engineVersion = engine.capabilities().engineVersion;

  const historyByPair = new Map<string, boolean>();
  const viewByKey = new Map<string, MarketView>();

  const scored: ScoredForexIdea[] = [];
  for (const idea of open) {
    let view = EMPTY_VIEW;
    let historyComplete = false;
    if (source !== null && source === idea.source) {
      let complete = historyByPair.get(idea.pair);
      if (complete === undefined) {
        const [state] = await repository.pairStates(source, [idea.pair]);
        complete = state === undefined ? false : pairHistory(state, now).complete;
        historyByPair.set(idea.pair, complete);
      }
      historyComplete = complete;

      const viewKey = `${idea.pair}|${idea.timeframe}|${idea.settings.account.currency}`;
      const cached = viewByKey.get(viewKey);
      if (cached === undefined) {
        const loaded = await loadForexView({
          repository,
          source,
          pair: idea.pair,
          timeframe: idea.timeframe,
          accountCurrency: idea.settings.account.currency,
          userPairs: settings.pairs,
          until: now,
        });
        viewByKey.set(viewKey, loaded);
        view = loaded;
      } else {
        view = cached;
      }
    }

    const result = await scoreForexIdea({
      idea: {
        definition: idea.definition,
        side: sideOf(idea),
        pair: idea.pair,
        timeframe: idea.timeframe,
        source: idea.source,
        signalAt: idea.signalAt,
        account: idea.settings.account,
        capitalMinor: idea.settings.capitalMinor,
        fraction: idea.settings.fraction,
        slippagePips: idea.settings.slippagePips,
        instrument: idea.settings.instrument,
      },
      view,
      now: nowInstant,
      userPairs: settings.pairs,
      activeSource: source,
      historyComplete,
    });

    if (result.kind === "closed" || result.kind === "not_filled" || result.kind === "unscorable") {
      await ideasRepository.writeScore(idea.id, result, engineVersion);
    }
    scored.push({ ideaId: idea.id, result });
  }
  return scored;
}
