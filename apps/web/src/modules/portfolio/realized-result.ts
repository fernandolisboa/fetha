import type { Centavos } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { cashCentavos, type LedgerFill } from "./bookkeeping";
import { netsToZeroOnEachBasis, rollHoldings } from "./corporate-action-basis";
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
  const through = fills.reduce(
    (last, fill) => (fill.session > last ? fill.session : last),
    openedAt,
  );
  const { holdings: left, refused } = rollHoldings(fills, through, () => factors);
  if (refused.size > 0) {
    // A confirmed settlement closed the options, whatever an event that cannot be applied makes their counts
    // look like; a `closed` status was derived from the fills and proves nothing by itself.
    const mustBeFlat =
      status === "expired" ? fills.filter((fill) => fill.assetClass === "stock") : fills;
    if (!netsToZeroOnEachBasis(mustBeFlat, openedAt, factors)) return { kind: "not_adjusted" };
  } else {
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
  // Never sent to the engine: either the recorded fills prove nothing, or an event left less
  // than one unit of each leg.
  if (operation.status === "open") return state?.legs.length === 0;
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
