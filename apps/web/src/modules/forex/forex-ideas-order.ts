import type { ForexIdeaCardModel } from "./idea-card-model";
import type { ForexIdeasActionView } from "./forex-ideas-view";

export type ForexOpenIdeaEntry = { ideaId: string; barsOpen: number; model: ForexIdeaCardModel };
export type ForexNewIdeaEntry = { ideaId: string; model: ForexIdeaCardModel };

export type ForexIdeaSections = { open: ForexOpenIdeaEntry[]; fresh: ForexNewIdeaEntry[] };

// docs/adr/0090 section 8: "open ideas first..., new ideas next." The persisted `openIdeas`
// (`getMyForexIdeasAndRecord`'s own read) is the source of truth for "open", so it survives a
// reload; a card the latest click just stored is shown under "new" only until the next
// `router.refresh()` folds it into that persisted list (its id then appears in `openIdeas` and is
// dropped here), so a card is never drawn twice. A card the click found "already open" (its
// signal continuing) is skipped outright: it is already one of `openIdeas`.
export function forexIdeaSections(
  openIdeas: readonly ForexOpenIdeaEntry[],
  clicked: ForexIdeasActionView | null,
): ForexIdeaSections {
  const openIds = new Set(openIdeas.map((idea) => idea.ideaId));
  const fresh = (clicked?.cards ?? [])
    .filter((card) => card.isNew && !openIds.has(card.ideaId))
    .map((card) => ({ ideaId: card.ideaId, model: card.model }));
  return { open: [...openIdeas], fresh };
}
