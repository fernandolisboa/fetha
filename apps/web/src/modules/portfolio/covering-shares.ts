import Decimal from "decimal.js";
import type { SessionDate } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import type { LedgerFill } from "./bookkeeping";
import { netsToZeroOnEachBasis, splitFactorProduct } from "./corporate-action-basis";
import type { OperationState } from "./operation-plan";
import type { OperationRecord } from "./portfolio-repository";

export type CoveringShares = number | "unknown";

export interface CoverInput {
  operation: Pick<OperationRecord, "openedAt" | "status">;
  fills: readonly LedgerFill[];
  state: OperationState | null;
  asOf: SessionDate;
  factors: readonly CorporateActionFactor[];
  expired: ReadonlySet<SessionDate>;
}

export function coveringShares({
  operation,
  fills,
  state,
  asOf,
  factors,
  expired,
}: CoverInput): CoveringShares {
  if (operation.status === "expired") return 0;
  const options = fills.filter((fill) => fill.assetClass === "option");
  const hasStock = fills.some((fill) => fill.assetClass === "stock");
  if (operation.status === "closed") {
    // Nothing is left to cover, and the user has no way to clear a lock on a closed operation.
    const past = options.every((fill) => fill.expiry !== null && expired.has(fill.expiry));
    if (past || netsToZeroOnEachBasis(options, operation.openedAt, factors)) return 0;
  }

  if (state === null) return options.length > 0 && hasStock ? "unknown" : 0;
  if (state.corporateActionNormalizationSkipped) {
    return !hasStock || netsToZeroOnEachBasis(options, state.openedAt, factors) ? 0 : "unknown";
  }
  if (!state.legs.some((leg) => leg.role !== "stock")) return 0;

  const factor = splitFactorProduct(factors, state.openedAt, asOf);
  if (!factor.ok) return "unknown";
  let nominal = new Decimal(0);
  for (const leg of state.legs) {
    if (leg.role !== "stock") continue;
    nominal = leg.side === "buy" ? nominal.add(leg.quantity) : nominal.sub(leg.quantity);
  }
  // An 8-decimal factor (a 10% bonus) lands a hair off a whole share, and a covering share must
  // never come out free.
  return nominal.div(factor.value).ceil().toNumber();
}
