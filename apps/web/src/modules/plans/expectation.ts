import type { ExpectedMove } from "@fetha/contracts";

import { movesForView, type PlanView } from "./view";

export function cardsForAnswer<Card extends { expectedMove: ExpectedMove }>(
  cards: readonly Card[],
  answer: PlanView,
): Card[] {
  // Unlike a plan's own `movesForView`, "não sei" lists the whole book: the reader is browsing,
  // not asking Fetha to pick one structure.
  if (answer === "unsure") return [...cards];
  const moves = movesForView(answer);
  return cards.filter((card) => moves.includes(card.expectedMove));
}
