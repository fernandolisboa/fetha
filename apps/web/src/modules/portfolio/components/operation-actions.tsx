import type { ReactNode } from "react";
import type { SessionDate } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";

import type { OperationRow, PortfolioReadModel } from "../portfolio-service";
import { RollDialog } from "../roll/components/roll-dialog";
import { t } from "../strings";

import { UngroupButton } from "./operation-buttons";
import { SettlementDialog } from "./settlement-dialog";
import { settlementLegs } from "./settlement-legs";

const labels = t.dashboard.settlements;

// Rendered by the page, which composes the decisions module into these views:
// portfolio does not import decisions (it depends on portfolio).
export type OperationDecisionSlot = (operationId: string) => ReactNode;

export function isActionable({ operation, pendingSettlement }: OperationRow): boolean {
  return operation.status === "open" && !pendingSettlement;
}

// The one action left on a pending settlement: a wrong grouping still has to come apart.
export function isUngroupOnly({ operation, pendingSettlement }: OperationRow): boolean {
  return operation.status === "open" && pendingSettlement;
}

export function OperationActions({
  model,
  row,
  today,
  rollSessionDefault,
  paperSession,
  leave = false,
  children,
}: {
  model: PortfolioReadModel;
  row: OperationRow;
  today: SessionDate;
  rollSessionDefault: SessionDate;
  paperSession: SessionDate | null;
  leave?: boolean;
  children: ReactNode;
}) {
  const { operation, state } = row;
  const readOnly = model.portfolio.archivedAt !== null;
  return (
    <>
      {children}
      {!readOnly && state?.legs.some((leg) => leg.role !== "stock") && (
        <RollDialog
          portfolioId={model.portfolio.id}
          operationId={operation.id}
          underlying={operation.underlying}
          today={today}
          defaultSession={rollSessionDefault}
          paper={model.portfolio.kind === "paper"}
          paperSession={paperSession}
        />
      )}
      {!readOnly && (
        <UngroupButton portfolioId={model.portfolio.id} operationId={operation.id} leave={leave} />
      )}
    </>
  );
}

export function SettlementAction({
  model,
  pending,
}: {
  model: PortfolioReadModel;
  pending: PortfolioReadModel["pendingSettlements"][number];
}) {
  if (model.portfolio.archivedAt !== null) return null;
  if (!pending.proposal || !pending.closingQuantities) {
    return (
      <span className="text-[12px]" style={{ color: "var(--warning)" }}>
        {pending.proposal ? labels.factorError : labels.proposalError}
      </span>
    );
  }
  return (
    <SettlementDialog
      portfolioId={model.portfolio.id}
      operationId={pending.operation.id}
      underlying={pending.operation.underlying}
      expiry={formatSessionDate(pending.proposal.expiry)}
      underlyingClose={pending.proposal.underlyingClose}
      legs={settlementLegs(pending, model.portfolio.kind === "paper")}
      basis={pending.basis}
      paper={model.portfolio.kind === "paper"}
    />
  );
}
