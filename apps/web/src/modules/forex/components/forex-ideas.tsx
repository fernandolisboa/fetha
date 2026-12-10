import { Panel } from "@/modules/shell/client";

import type { AskForexOpinionAction, ForexOpinionVerdictView } from "../forex-opinion";
import type { ForexSummaryCardState } from "../forex-summary-model";
import type { ForexPair } from "../forex-types";
import { forexIdeaSections, type ForexOpenIdeaEntry } from "../forex-ideas-order";
import type { ForexIdeasActionView } from "../forex-ideas-view";
import { t } from "../strings";
import { ForexFreshIdeas } from "./forex-opinion";
import { ForexIdeaCard, ForexIdeaOpenBadge, ForexIdeaOutcomeRow } from "./forex-idea-card";

// docs/adr/0090 section 8: open ideas first (the persisted `openIdeas`, so they survive a
// reload), new ideas next (the latest click's own cards, until the next `router.refresh()` folds
// them into `openIdeas` too), then the strategy×pair outcomes with no idea (section 11). Section
// 14: an open idea with a stored verdict shows it on its card (`verdicts`); the new ideas gain
// their own "Pedir a opinião do Fetha" button (`ForexFreshIdeas`, `askOpinion`).
export function ForexIdeas({
  openIdeas,
  ideas,
  freshIds,
  summaryStateFor,
  verdicts,
  askOpinion,
}: {
  openIdeas: readonly ForexOpenIdeaEntry[];
  ideas: ForexIdeasActionView | null;
  freshIds: readonly string[];
  summaryStateFor: (strategyId: string, pair: ForexPair) => ForexSummaryCardState;
  verdicts: ReadonlyMap<string, ForexOpinionVerdictView>;
  askOpinion: AskForexOpinionAction;
}) {
  const { open, fresh } = forexIdeaSections(openIdeas, ideas, freshIds);
  const outcomes = ideas?.outcomes ?? [];
  if (open.length === 0 && fresh.length === 0 && outcomes.length === 0) return null;

  return (
    <div className="flex flex-col gap-[14px]">
      {open.length > 0 ? (
        <Panel title={t.ideas.openTitle}>
          <div className="flex flex-col gap-3">
            {open.map((entry) => (
              <ForexIdeaCard
                key={entry.ideaId}
                model={entry.model}
                summary={summaryStateFor(entry.strategyId, entry.pair)}
                verdict={verdicts.get(entry.ideaId) ?? null}
                badge={
                  <ForexIdeaOpenBadge barsOpen={entry.barsOpen} continuingAt={entry.continuingAt} />
                }
              />
            ))}
          </div>
        </Panel>
      ) : null}
      {fresh.length > 0 ? (
        <ForexFreshIdeas fresh={fresh} summaryStateFor={summaryStateFor} askOpinion={askOpinion} />
      ) : null}
      {outcomes.length > 0 ? (
        <Panel title={t.ideas.outcomesTitle}>
          <div className="flex flex-col">
            {outcomes.map((outcome, index) => (
              <ForexIdeaOutcomeRow
                key={`${outcome.strategyId}-${outcome.pair}-${String(index)}`}
                outcome={outcome}
              />
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}
