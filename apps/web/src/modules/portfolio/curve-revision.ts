import { fillRow, ledgerHash } from "./ledger-hash";
import type { FillRecord, OperationRecord } from "./portfolio-repository";

// Changes with anything of the portfolio itself that moves its equity curve.
export function curveRevision(
  startingCashCentavos: number | null,
  operations: readonly Pick<OperationRecord, "id" | "status">[],
  fills: readonly FillRecord[],
): string {
  const statuses = operations.map(({ id, status }) => [id, status]).sort();
  return ledgerHash(
    [startingCashCentavos, statuses],
    fills.map((fill) => [...fillRow(fill), fill.operationId, fill.expiry]),
  );
}
