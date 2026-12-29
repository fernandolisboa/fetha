import type { Centavos, SessionDate } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { cashCentavos, holdingsFromFills, type LedgerFill } from "./bookkeeping";
import { normalizeFillsForOperationBasis } from "./corporate-action-basis";

// The result of an operation that holds nothing any more: the cash its fills moved, costs
// included. Null while any of its holdings is non-zero (shares an exercise left behind), since
// the cash then paid for something still held. Netting reads the operation's own basis, so a
// position closed after a split still nets to zero; the cash is that of the fills as recorded.
export function realizedResultCentavos(
  fills: readonly LedgerFill[],
  openedAt: SessionDate,
  factors: readonly CorporateActionFactor[] = [],
): Centavos | null {
  if (fills.length === 0) return null;
  const { fills: normalized } = normalizeFillsForOperationBasis(fills, openedAt, factors);
  return holdingsFromFills(normalized).length === 0 ? cashCentavos(0, fills) : null;
}
