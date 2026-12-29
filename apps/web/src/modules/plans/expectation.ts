import type { ExpectedMove } from "@fetha/contracts";

import type { PlanView } from "./view";

// Unlike a plan's own `movesForView`, "não sei" lists the whole book: the reader is browsing,
// not asking Fetha to pick one structure.
export function cardsForAnswer<Card extends { expectedMove: ExpectedMove }>(
  cards: readonly Card[],
  answer: PlanView,
): Card[] {
  return cards.filter((card) => answer === "unsure" || card.expectedMove === answer);
}
