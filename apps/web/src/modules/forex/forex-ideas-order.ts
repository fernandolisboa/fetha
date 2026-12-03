import type { ForexPair } from "./forex-types";
import type { ForexIdeaCardModel } from "./idea-card-model";
import type { ForexIdeasActionView } from "./forex-ideas-view";

export type ForexOpenIdeaEntry = {
  ideaId: string;
  strategyId: string;
  pair: ForexPair;
  barsOpen: number;
  model: ForexIdeaCardModel;
  // Set only while this click's own signal run named this idea as the one still holding
  // (docs/adr/0090 section 8): the newest signal bar's close time, shown as "o sinal continua
  // (<time>)" instead of the generic "aberta há N barras" duration. A page load with no click,
  // or an open idea this click's run did not touch, leaves it `null`.
  continuingAt: string | null;
};
export type ForexNewIdeaEntry = {
  ideaId: string;
  strategyId: string;
  pair: ForexPair;
  model: ForexIdeaCardModel;
};

export type ForexIdeaSections = { open: ForexOpenIdeaEntry[]; fresh: ForexNewIdeaEntry[] };

// docs/adr/0090 section 8: "open ideas first..., new ideas next." The persisted `openIdeas`
// (`getMyForexIdeasAndRecord`'s own read) is the source of truth for "open", so it survives a
// reload; a card the latest click just stored is shown under "new" only until the next
// `router.refresh()` folds it into that persisted list (its id then appears in `openIdeas` and is
// dropped here), so a card is never drawn twice. A card the click found "already open" (its
// signal continuing) is skipped outright from `fresh`: it is already one of `openIdeas`, now
// carrying this click's `continuingAt` so the badge can say "o sinal continua" rather than the
// generic duration a brand-new, still-zero-bars idea would otherwise be mistaken for.
export function forexIdeaSections(
  openIdeas: readonly ForexOpenIdeaEntry[],
  clicked: ForexIdeasActionView | null,
): ForexIdeaSections {
  const openIds = new Set(openIdeas.map((idea) => idea.ideaId));
  const continuingAtByIdeaId = new Map(
    (clicked?.cards ?? [])
      .filter((card) => card.continuesAt !== null)
      .map((card) => [card.ideaId, card.continuesAt as string]),
  );
  const open = openIdeas.map((idea) => ({
    ...idea,
    continuingAt: continuingAtByIdeaId.get(idea.ideaId) ?? idea.continuingAt,
  }));
  const fresh = (clicked?.cards ?? [])
    .filter((card) => card.isNew && !openIds.has(card.ideaId))
    .map((card) => ({
      ideaId: card.ideaId,
      strategyId: card.strategyId,
      pair: card.pair,
      model: card.model,
    }));
  return { open, fresh };
}
