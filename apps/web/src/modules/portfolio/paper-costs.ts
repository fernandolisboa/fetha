import {
  B3_DEFAULT_COST_MODEL,
  quantitySchema,
  type DecimalString,
  type Quantity,
} from "@fetha/contracts";
import { engine, type FillAt } from "@fetha/engine";

import type { AssetClass, FillSide } from "./schema";

// The default cost model (ADR-0040) for every paper fill: the B3 preset in `@fetha/contracts`,
// shared with the backtests' default (docs/adr/0085 "Paper fills").
export function paperFillAt(
  assetClass: AssetClass,
  side: FillSide,
  reference: DecimalString,
  quantity: Quantity,
  slippage: boolean,
): FillAt {
  return engine.fillAt({
    costModel: B3_DEFAULT_COST_MODEL,
    assetClass,
    side,
    reference,
    quantity,
    slippage,
  });
}

// The cost model's charge for a fill at a price the user gave.
export function paperFillCosts(
  assetClass: AssetClass,
  side: FillSide,
  price: DecimalString,
  quantity: Quantity,
): number {
  return paperFillAt(assetClass, side, price, quantity, false).costs;
}

// docs/adr/0085 "Settlement": a paper exercise or assignment delivers shares, charged as shares;
// a leg that expires worthless or settles in cash (ADR-0062) trades nothing.
export function paperSettlementCosts(
  outcome: "exercised" | "assigned" | "expired_worthless",
  price: DecimalString,
  quantity: number,
  cashSettled: boolean,
): number {
  const shares = quantitySchema.safeParse(quantity);
  if (outcome === "expired_worthless" || cashSettled || !shares.success) return 0;
  return paperFillCosts("stock", "buy", price, shares.data);
}
