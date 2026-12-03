import type { ContemplatedLeg, DecimalString } from "@fetha/contracts";
import type { LegValuation, LimitBreach } from "@fetha/engine";

import type { ResolveFillInstrumentInput } from "./fill-validation";
import { paperFillAt, paperFillCosts } from "./paper-costs";

export type PaperLegPrice = ResolveFillInstrumentInput;

export type PaperLeg = Pick<ContemplatedLeg, "role" | "side" | "ticker" | "quantity"> & {
  price?: DecimalString;
};

export type PricedPaperLegs =
  | {
      ok: true;
      prices: PaperLegPrice[];
      // Advisory, as on the real portfolio: never blocks the write (ADR-0004).
      limitBreaches: LimitBreach[];
    }
  // Some legs without a price of their own have no fresh reference: the user types theirs.
  | { ok: false; reason: "price_required"; missing: number[] }
  | { ok: false; reason: "unpriced" };

function legFill(leg: PaperLeg, priced: LegValuation | undefined): PaperLegPrice | null {
  const assetClass = leg.role === "stock" ? "stock" : "option";
  if (leg.price) {
    return {
      ticker: leg.ticker,
      side: leg.side,
      quantity: leg.quantity,
      price: leg.price,
      costsCentavos: paperFillCosts(assetClass, leg.side, leg.price, leg.quantity),
    };
  }
  // A reference only when the series traded at that very close (docs/adr/0085 "Paper fills"):
  // a close carried forward from an earlier session is no price anyone could have had.
  if (!priced || priced.price === null || priced.stale !== null) return null;
  const filled = paperFillAt(assetClass, leg.side, priced.price, leg.quantity, true);
  return {
    ticker: leg.ticker,
    side: leg.side,
    quantity: leg.quantity,
    price: filled.price,
    costsCentavos: filled.costs,
  };
}

export function fillPaperLegs(
  legs: readonly PaperLeg[],
  valuations: readonly (LegValuation | undefined)[],
  limitBreaches: LimitBreach[],
): PricedPaperLegs {
  const prices: PaperLegPrice[] = [];
  const missing: number[] = [];
  for (const [index, leg] of legs.entries()) {
    const fill = legFill(leg, valuations[index]);
    if (fill) prices.push(fill);
    else missing.push(index);
  }
  if (missing.length > 0) return { ok: false, reason: "price_required", missing };
  return { ok: true, prices, limitBreaches };
}
