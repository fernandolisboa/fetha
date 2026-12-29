import type { Centavos, SessionDate } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { cashCentavos, holdingsFromFills, type LedgerFill } from "./bookkeeping";
import { normalizeFillsForOperationBasis, splitFactorProduct } from "./corporate-action-basis";
import type { OperationRow } from "./portfolio-service";

export type RealizedResult =
  { kind: "realized"; value: Centavos } | { kind: "shares_remain" } | { kind: "not_adjusted" };

export function realizedResultOf(
  fills: readonly LedgerFill[],
  openedAt: SessionDate,
  factors: readonly CorporateActionFactor[] = [],
): RealizedResult | null {
  if (fills.length === 0) return null;
  const { fills: normalized, skipped } = normalizeFillsForOperationBasis(fills, openedAt, factors);
  // Option holdings are ignored: an operation no longer open has none left, whatever a refused
  // rebase makes their counts look like.
  const holdsStock = holdingsFromFills(normalized).some(
    (holding) => holding.assetClass === "stock",
  );
  // A refused rebase leaves quantities as recorded, so stock netting to zero proves nothing when
  // a corporate action separates its fills.
  if (skipped && (holdsStock || !onOneBasis(fills, openedAt, factors))) {
    return { kind: "not_adjusted" };
  }
  if (holdsStock) return { kind: "shares_remain" };
  return { kind: "realized", value: cashCentavos(0, fills) };
}

function onOneBasis(
  fills: readonly LedgerFill[],
  openedAt: SessionDate,
  factors: readonly CorporateActionFactor[],
): boolean {
  const [first, ...rest] = fills
    .filter((fill) => fill.assetClass === "stock")
    .map((fill) => splitFactorProduct(factors, openedAt, fill.session));
  if (!first) return true;
  return first.ok && rest.every((other) => other.ok && other.value.eq(first.value));
}

export function operationResultCentavos({
  operation,
  valuation,
  realized,
}: Pick<OperationRow, "operation" | "valuation" | "realized">): Centavos | null {
  if (operation.status === "open") return valuation?.unrealizedPnl ?? null;
  return realized?.kind === "realized" ? realized.value : null;
}
