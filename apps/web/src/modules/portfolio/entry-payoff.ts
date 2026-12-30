import type { Instant, SessionDate } from "@fetha/contracts";
import { engine, type MarketView, type Operation, type OperationPricing } from "@fetha/engine";

import { hasExDateBetween } from "./corporate-action-basis";

// An ex-date after the opening the engine is given (`basisAt`) puts the entry prices on another
// scale than today's strikes, which the engine only rebases inside `markToMarket`: an event that
// could not be applied. Such an operation gets no chart rather than a wrong one.
export function adjustedSinceOpening(
  view: Pick<MarketView, "corporateActions">,
  operation: Pick<Operation, "underlying" | "openedAt">,
  today: SessionDate,
): boolean {
  return hasExDateBetween(
    view.corporateActions.filter((action) => action.ticker === operation.underlying),
    operation.openedAt,
    today,
  );
}

export type EntryPayoff =
  { kind: "priced"; pricing: OperationPricing } | { kind: "adjusted" } | { kind: "unpriced" };

export async function entryPayoff(
  view: MarketView,
  at: Instant,
  operation: Operation,
  today: SessionDate,
  // The legs were rolled across a split or bonus (`OperationState.basisAt`).
  rolled: boolean,
): Promise<EntryPayoff> {
  if (adjustedSinceOpening(view, operation, today)) return { kind: "adjusted" };
  const priced = await engine.priceOperation({
    view,
    at,
    legs: operation.legs.map((leg) => ({
      role: leg.role,
      side: leg.side,
      ticker: leg.ticker,
      quantity: leg.quantity,
      price: leg.entryPrice,
    })),
  });
  if (!priced.ok) return { kind: "unpriced" };
  // Until B3 lists the re-struck series, the engine keeps the old strike and says so: against
  // rolled entry prices that chart would be wrong.
  const strikeOnOldBasis =
    rolled &&
    [priced.value, ...priced.value.legs].some(({ notes }) =>
      notes.some((note) => note.code === "option_strike_unadjusted_across_corporate_action"),
    );
  return strikeOnOldBasis ? { kind: "adjusted" } : { kind: "priced", pricing: priced.value };
}
