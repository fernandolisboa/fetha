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

// docs/adr/0090 section 8 and section 14's finding on the opinion panel surviving a refresh: the
// persisted `openIdeas` (`getMyForexIdeasAndRecord`'s own read) is the source of truth for
// "open", so it survives a reload. Which ideas are "fresh" (eligible for "Pedir a opinião do
// Fetha") is driven by `freshIds`, the latest click's own new-idea ids kept in client state
// independent of the fold: a `router.refresh()` that folds a fresh idea's row into `openIdeas`
// (or revalidates the page after an opinion is stored) must not make it unselectable or disappear
// from the opinion panel. `freshIds` is looked up first in `openIdeas` (once folded in) and
// otherwise in `clicked`'s own cards (before the fold), so either source alone keeps it alive; an
// id no longer present in either (a vanished idea) is simply dropped. A selected id is excluded
// from the plain `open` list so it is never rendered twice. `freshIds` defaults to `clicked`'s own
// `isNew` ids, matching the selection a brand new click makes before any state is lifted.
// A card the click found "already open" (its signal continuing) is never selected: it is already
// one of `openIdeas`, now carrying this click's `continuingAt` so the badge can say "o sinal
// continua" rather than the generic duration a brand-new, still-zero-bars idea would otherwise be
// mistaken for.
export function forexIdeaSections(
  openIdeas: readonly ForexOpenIdeaEntry[],
  clicked: ForexIdeasActionView | null,
  freshIds?: readonly string[],
): ForexIdeaSections {
  const continuingAtByIdeaId = new Map(
    (clicked?.cards ?? [])
      .filter((card) => card.continuesAt !== null)
      .map((card) => [card.ideaId, card.continuesAt as string]),
  );
  const openIds = new Set(openIdeas.map((idea) => idea.ideaId));
  const selectedIds =
    freshIds ??
    (clicked?.cards ?? [])
      .filter((card) => card.isNew && !openIds.has(card.ideaId))
      .map((card) => card.ideaId);
  const selected = new Set(selectedIds);

  const open = openIdeas
    .filter((idea) => !selected.has(idea.ideaId))
    .map((idea) => ({
      ...idea,
      continuingAt: continuingAtByIdeaId.get(idea.ideaId) ?? idea.continuingAt,
    }));

  const openById = new Map(openIdeas.map((idea) => [idea.ideaId, idea]));
  const clickedById = new Map((clicked?.cards ?? []).map((card) => [card.ideaId, card]));
  const fresh: ForexNewIdeaEntry[] = [];
  for (const ideaId of selectedIds) {
    const fromOpen = openById.get(ideaId);
    if (fromOpen !== undefined) {
      fresh.push({
        ideaId: fromOpen.ideaId,
        strategyId: fromOpen.strategyId,
        pair: fromOpen.pair,
        model: fromOpen.model,
      });
      continue;
    }
    const fromClicked = clickedById.get(ideaId);
    if (fromClicked !== undefined) {
      fresh.push({
        ideaId: fromClicked.ideaId,
        strategyId: fromClicked.strategyId,
        pair: fromClicked.pair,
        model: fromClicked.model,
      });
    }
  }
  return { open, fresh };
}
