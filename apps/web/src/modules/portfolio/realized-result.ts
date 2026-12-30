import type { Centavos } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { cashCentavos, holdingsFromFills, type LedgerFill } from "./bookkeeping";
import { netsToZeroOnEachBasis, normalizeFillsForOperationBasis } from "./corporate-action-basis";
import type { OperationRecord } from "./portfolio-repository";
import type { OperationRow } from "./portfolio-service";

export type RealizedResult =
  | { kind: "realized"; value: Centavos }
  | { kind: "shares_remain" }
  | { kind: "not_adjusted" }
  | { kind: "still_open" };

export function realizedResultOf(
  fills: readonly LedgerFill[],
  { openedAt, status }: Pick<OperationRecord, "openedAt" | "status">,
  factors: readonly CorporateActionFactor[] = [],
): RealizedResult | null {
  if (fills.length === 0) return null;
  const { fills: normalized, skipped } = normalizeFillsForOperationBasis(fills, openedAt, factors);
  if (skipped) {
    // A confirmed settlement closed the options, whatever a refused rebase makes their counts
    // look like; a `closed` status was derived from the fills and proves nothing by itself.
    const mustBeFlat =
      status === "expired" ? fills.filter((fill) => fill.assetClass === "stock") : fills;
    if (!netsToZeroOnEachBasis(mustBeFlat, openedAt, factors)) return { kind: "not_adjusted" };
  } else {
    const left = holdingsFromFills(normalized);
    // A factor recorded after the close can leave a position the stored status does not know of.
    if (status === "closed" && left.length > 0) return { kind: "still_open" };
    if (left.some((holding) => holding.assetClass === "stock")) return { kind: "shares_remain" };
  }
  return { kind: "realized", value: cashCentavos(0, fills) };
}

export function isClosureUnproven({
  operation,
  state,
  realized,
}: Pick<OperationRow, "operation" | "state" | "realized">): boolean {
  if (operation.status === "open") {
    return state?.corporateActionNormalizationSkipped === true && state.legs.length === 0;
  }
  return (
    operation.status === "closed" &&
    (realized?.kind === "not_adjusted" || realized?.kind === "still_open")
  );
}

export function operationResultCentavos({
  operation,
  valuation,
  realized,
}: Pick<OperationRow, "operation" | "valuation" | "realized">): Centavos | null {
  if (operation.status === "open") return valuation?.unrealizedPnl ?? null;
  return realized?.kind === "realized" ? realized.value : null;
}
