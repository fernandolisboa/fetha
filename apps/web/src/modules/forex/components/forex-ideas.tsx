import { Panel } from "@/modules/shell/client";

import type { ForexSummaryCardState } from "../forex-summary-model";
import type { ForexPair } from "../forex-types";
import { forexIdeaSections, type ForexOpenIdeaEntry } from "../forex-ideas-order";
import type { ForexIdeasActionView } from "../forex-ideas-view";
import { t } from "../strings";
import {
  ForexIdeaCard,
  ForexIdeaNewBadge,
  ForexIdeaOpenBadge,
  ForexIdeaOutcomeRow,
} from "./forex-idea-card";

// docs/adr/0090 section 8: open ideas first (the persisted `openIdeas`, so they survive a
// reload), new ideas next (the latest click's own cards, until the next `router.refresh()` folds
// them into `openIdeas` too), then the strategy×pair outcomes with no idea (section 11).
export function ForexIdeas({
  openIdeas,
  ideas,
  summaryStateFor,
}: {
  openIdeas: readonly ForexOpenIdeaEntry[];
  ideas: ForexIdeasActionView | null;
  summaryStateFor: (strategyId: string, pair: ForexPair) => ForexSummaryCardState;
}) {
  const { open, fresh } = forexIdeaSections(openIdeas, ideas);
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
                badge={
                  <ForexIdeaOpenBadge barsOpen={entry.barsOpen} continuingAt={entry.continuingAt} />
                }
              />
            ))}
          </div>
        </Panel>
      ) : null}
      {fresh.length > 0 ? (
        <Panel title={t.ideas.newTitle}>
          <div className="flex flex-col gap-3">
            {fresh.map((entry) => (
              <ForexIdeaCard
                key={entry.ideaId}
                model={entry.model}
                summary={summaryStateFor(entry.strategyId, entry.pair)}
                badge={<ForexIdeaNewBadge />}
              />
            ))}
          </div>
        </Panel>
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
