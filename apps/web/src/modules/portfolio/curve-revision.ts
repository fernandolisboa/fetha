import { hashedFillFields, ledgerHash } from "./ledger-hash";
import type { FillRecord, OperationRecord } from "./portfolio-repository";
import type { PortfolioRef } from "./portfolios-repository";

interface CurveLedger {
  portfolio: Pick<PortfolioRef, "startingCashCentavos">;
  operations: readonly { operation: Pick<OperationRecord, "id" | "status"> }[];
  fills: readonly FillRecord[];
}

// Changes with anything of the portfolio itself that moves its equity curve.
export function curveRevision({ portfolio, operations, fills }: CurveLedger): string {
  const statuses = operations.map(({ operation }) => [operation.id, operation.status]).sort();
  return ledgerHash(
    [portfolio.startingCashCentavos, statuses],
    fills.map((fill) => [...hashedFillFields(fill), fill.operationId, fill.expiry]),
  );
}
