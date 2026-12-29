import type { Centavos, SessionDate } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { cashCentavos, holdingsFromFills, type LedgerFill } from "./bookkeeping";
import { normalizeFillsForOperationBasis } from "./corporate-action-basis";
import type { OperationRow } from "./portfolio-service";

export type RealizedResult =
  { kind: "realized"; value: Centavos } | { kind: "shares_remain" } | { kind: "not_adjusted" };

export function realizedResultCentavos(
  fills: readonly LedgerFill[],
  openedAt: SessionDate,
  factors: readonly CorporateActionFactor[] = [],
): RealizedResult | null {
  if (fills.length === 0) return null;
  // Netting reads the operation's own basis, so a position closed after a split still nets to
  // zero; the cash is that of the fills as recorded. Option holdings are ignored: an operation no
  // longer open has none left, whatever a refused rebase makes their counts look like.
  const { fills: normalized, skipped } = normalizeFillsForOperationBasis(fills, openedAt, factors);
  const holdsStock = holdingsFromFills(normalized).some(
    (holding) => holding.assetClass === "stock",
  );
  if (!holdsStock) return { kind: "realized", value: cashCentavos(0, fills) };
  return { kind: skipped ? "not_adjusted" : "shares_remain" };
}

export function operationResultCentavos({
  operation,
  valuation,
  realized,
}: Pick<OperationRow, "operation" | "valuation" | "realized">): Centavos | null {
  if (operation.status === "open") return valuation?.unrealizedPnl ?? null;
  return realized?.kind === "realized" ? realized.value : null;
}
