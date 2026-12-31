import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import type { DecimalString, SessionDate } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBRL } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { formatQuantity } from "@/lib/format/quantity";
import { Panel } from "@/modules/shell";

import type { ExpiredHolding, PortfolioReadModel, PositionRow } from "../portfolio-service";
import { isClosureUnproven, operationResultCentavos } from "../realized-result";
import { t } from "../strings";

import { DistributionsPanel } from "./distributions-panel";
import { FillsPanel, type FillRow, type OpenOperationOption } from "./fills-panel";
import { RetroactiveMarker } from "./retroactive-marker";
import { OpenOperationPayoffsPanel } from "./open-operation-payoffs";
import { signedMoney } from "./portfolio-summary";
import { signColor } from "./display";
import {
  isActionable,
  isUngroupOnly,
  OperationActions,
  SettlementAction,
  type OperationDecisionSlot,
} from "./operation-actions";
import { GroupExpiredButton, SettleAllButton, UngroupButton } from "./operation-buttons";

const labels = t.dashboard;

export function corporateActionNotice(skipped: boolean | null | undefined): string | null {
  return skipped ? labels.operations.corporateActionNotNormalized : null;
}

export function operationNotice(row: Parameters<typeof isClosureUnproven>[0]): string | null {
  if (row.realized?.kind === "still_open") return labels.operations.closedButStillOpen;
  if (row.state?.legs.length === 0 && row.state.corporateActionNormalizationSkipped !== true) {
    if (!isClosureUnproven(row)) return null;
    return row.state.status === "closed"
      ? labels.operations.corporateActionClosedByFills
      : labels.operations.corporateActionDissolved;
  }
  return corporateActionNotice(
    row.state?.corporateActionNormalizationSkipped === true ||
      row.realized?.kind === "not_adjusted" ||
      isClosureUnproven(row),
  );
}

export function adjustedEntryShown(row: Parameters<typeof isClosureUnproven>[0]): boolean {
  return (
    operationNotice(row) === null && row.state !== null && row.state.basisAt !== row.state.openedAt
  );
}

export function operationStatusLabel(row: Parameters<typeof isClosureUnproven>[0]): string {
  const { statuses } = labels.operations;
  return isClosureUnproven(row) ? statuses.notAdjusted : statuses[row.operation.status];
}

function instrumentType(row: PositionRow): string {
  if (row.holding.assetClass === "stock") return labels.positions.stock;
  return row.series ? labels.positions[row.series.right] : labels.positions.option;
}

export function PriceCell({
  price,
  stale,
  fairValue,
}: {
  price: DecimalString | null;
  stale: { session: SessionDate } | null;
  fairValue: DecimalString | null;
}) {
  if (!price) {
    return <span className="text-muted-foreground">{labels.positions.noPrice}</span>;
  }
  return (
    <span className="inline-flex flex-col items-end @max-[36rem]/table:items-start">
      <span>{formatDecimal(price)}</span>
      {stale && (
        <span className="text-[11px]" style={{ color: "var(--warning)" }}>
          {formatSessionDate(stale.session)}
        </span>
      )}
      {fairValue && (
        <span className="text-muted-foreground text-[11px]">
          {labels.positions.fairValue} {formatDecimal(fairValue)}
        </span>
      )}
    </span>
  );
}

function PositionsTable({ rows }: { rows: PositionRow[] }) {
  return (
    <Table stacked>
      <TableHeader>
        <TableRow>
          <TableHead>{labels.positions.instrument}</TableHead>
          <TableHead>{labels.positions.type}</TableHead>
          <TableHead className="text-right">{labels.positions.quantity}</TableHead>
          <TableHead className="text-right">{labels.positions.averageCost}</TableHead>
          <TableHead className="text-right">{labels.positions.price}</TableHead>
          <TableHead className="text-right">{labels.positions.value}</TableHead>
          <TableHead className="text-right">{labels.positions.unrealizedPnl}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const quantity = row.holding.position.quantity;
          const notice = corporateActionNotice(row.corporateActionNormalizationSkipped);
          return (
            <TableRow key={`${row.holding.ticker}-${row.holding.expiry ?? ""}`}>
              <TableCell data-stack="title" className="font-mono uppercase">
                {row.holding.ticker}
                {row.holding.expiry && (
                  <span className="text-muted-foreground ml-2 text-[11px] normal-case">
                    {formatSessionDate(row.holding.expiry)}
                  </span>
                )}
                {notice && (
                  <span className="text-muted-foreground mt-1 block max-w-[220px] font-sans text-[11px] whitespace-normal normal-case">
                    {notice}
                  </span>
                )}
              </TableCell>
              <TableCell
                data-label={labels.positions.type}
                className="text-muted-foreground text-[12px]"
              >
                {instrumentType(row)}
              </TableCell>
              <TableCell
                data-label={labels.positions.quantity}
                className="text-right font-mono tabular-nums"
              >
                {formatDecimal(String(quantity) as DecimalString, 0)}
              </TableCell>
              <TableCell
                data-label={labels.positions.averageCost}
                className="text-right font-mono tabular-nums"
              >
                {formatDecimal(row.holding.position.averageCost)}
              </TableCell>
              <TableCell
                data-label={labels.positions.price}
                className="text-right font-mono tabular-nums"
              >
                <PriceCell
                  price={row.valuation?.price ?? null}
                  stale={row.valuation?.stale ?? null}
                  fairValue={row.fairValue}
                />
              </TableCell>
              <TableCell
                data-label={labels.positions.value}
                className="text-right font-mono tabular-nums"
              >
                {row.valuation?.value === null || row.valuation === null
                  ? "—"
                  : formatBRL(row.valuation.value)}
              </TableCell>
              <TableCell
                data-label={labels.positions.unrealizedPnl}
                className="text-right font-mono tabular-nums"
                style={{ color: signColor(row.valuation?.unrealizedPnl ?? null) }}
              >
                {signedMoney(row.valuation?.unrealizedPnl ?? null)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function ungroupedHint(model: PortfolioReadModel, holding: ExpiredHolding["holding"]): string {
  const owner = model.operations.find(
    ({ operation }) =>
      operation.status === "open" &&
      model.fills.some(
        (fill) =>
          fill.operationId === operation.id &&
          fill.ticker === holding.ticker &&
          fill.expiry === holding.expiry,
      ),
  );
  // An archived portfolio takes no fill into an operation.
  return owner && model.portfolio.archivedAt === null
    ? labels.settlements.ungroupedMayBelong(owner.operation.underlying)
    : labels.settlements.ungroupedHint;
}

function PendingSettlements({ model }: { model: PortfolioReadModel }) {
  if (model.pendingSettlements.length === 0 && model.expiredHoldings.length === 0) {
    return null;
  }
  const portfolioId = model.portfolio.id;
  const readOnly = model.portfolio.archivedAt !== null;
  const settleable = model.pendingSettlements.filter(
    (pending) => pending.proposal && pending.closingQuantities,
  );
  return (
    <Panel title={labels.settlements.title} subtitle={labels.settlements.subtitle}>
      {model.pendingSettlements.length > 0 && !readOnly && (
        <p className="text-muted-foreground text-[12px]">
          {labels.settlements.missingFillHint.before}
          {labels.settlements.missingFillHint.link}
          {labels.settlements.missingFillHint.after}
        </p>
      )}
      {model.portfolio.kind === "paper" && !readOnly && settleable.length > 1 && (
        <SettleAllButton portfolioId={portfolioId} />
      )}
      <ul className="flex flex-col divide-y" style={{ borderColor: "var(--line-soft)" }}>
        {model.pendingSettlements.map((pending) => (
          <li key={pending.operation.id} className="flex items-center justify-between gap-3 py-2">
            <span className="text-[13px]">
              <span className="font-mono uppercase">{pending.operation.underlying}</span>{" "}
              <span className="text-muted-foreground text-[12px]">
                {labels.settlements.expiredOn}{" "}
                {pending.state.expiry && formatSessionDate(pending.state.expiry)}
              </span>
            </span>
            <SettlementAction model={model} pending={pending} />
          </li>
        ))}
        {model.expiredHoldings.map((expired) => (
          <li
            key={`${expired.holding.ticker}-${expired.holding.expiry ?? ""}`}
            className="flex items-center justify-between gap-3 py-2"
          >
            <span className="text-[13px]">
              <span className="font-mono uppercase">{expired.holding.ticker}</span>{" "}
              <span className="font-mono tabular-nums">
                {formatDecimal(String(expired.holding.position.quantity) as DecimalString, 0)}
              </span>{" "}
              <span className="text-muted-foreground text-[12px]">
                {labels.settlements.expiredOn}{" "}
                {expired.holding.expiry && formatSessionDate(expired.holding.expiry)} ·{" "}
                {ungroupedHint(model, expired.holding)}
              </span>
            </span>
            {!readOnly && (
              <GroupExpiredButton portfolioId={portfolioId} fillIds={expired.fillIds} />
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function OperationsTable({
  model,
  decisionSlot,
  analysisSlot,
  chatSlot,
  today,
  rollSessionDefault,
  paperSession = null,
}: {
  model: PortfolioReadModel;
  decisionSlot?: OperationDecisionSlot;
  analysisSlot?: OperationDecisionSlot;
  chatSlot?: OperationDecisionSlot;
  today: SessionDate;
  rollSessionDefault: SessionDate;
  paperSession?: SessionDate | null;
}) {
  const backdatedIds = new Set(
    model.fills.flatMap((fill) =>
      fill.source === "paper_backdated" && fill.operationId ? [fill.operationId] : [],
    ),
  );
  const rolledFromIds = new Set(
    model.operations.flatMap(({ operation }) =>
      operation.rolledFromOperationId ? [operation.rolledFromOperationId] : [],
    ),
  );
  return (
    <Table stacked>
      <TableHeader>
        <TableRow>
          <TableHead>{labels.operations.underlying}</TableHead>
          <TableHead>{labels.operations.status}</TableHead>
          <TableHead>{labels.operations.opened}</TableHead>
          <TableHead>{labels.operations.expiry}</TableHead>
          <TableHead>{labels.operations.legs}</TableHead>
          <TableHead className="text-right">{labels.operations.unrealizedPnl}</TableHead>
        </TableRow>
      </TableHeader>
      {model.operations.map((row) => {
        const { operation, pendingSettlement } = row;
        const result = operationResultCentavos(row);
        const notice = operationNotice(row);
        const actionable = isActionable(row);
        const ungroupOnly = isUngroupOnly(row) && model.portfolio.archivedAt === null;
        const hasActions = actionable || ungroupOnly;
        // The actions take a line of their own: as a column they stacked one per line once
        // the chat panel narrowed the page.
        return (
          <TableBody key={operation.id} className="border-line-soft border-b last:border-b-0">
            <TableRow className={hasActions ? "border-b-0" : undefined}>
              <TableCell data-stack="title" className="font-mono uppercase">
                <Link
                  href={`/carteira/operacoes/${operation.id}`}
                  className={cn(standaloneLink, "text-primary")}
                >
                  {operation.underlying}
                </Link>
                {backdatedIds.has(operation.id) && (
                  <span className="ml-2 align-middle">
                    <RetroactiveMarker />
                  </span>
                )}
                {(operation.rolledFromOperationId !== null || rolledFromIds.has(operation.id)) && (
                  <Link
                    href={`/carteira/operacoes/${operation.id}`}
                    className={cn(
                      standaloneLink,
                      "text-muted-foreground mt-1 flex font-sans text-[11px] normal-case",
                    )}
                  >
                    {t.roll.chain.title}
                  </Link>
                )}
                {notice && (
                  <span className="text-muted-foreground mt-1 block max-w-[220px] font-sans text-[11px] whitespace-normal normal-case">
                    {notice}
                  </span>
                )}
              </TableCell>
              <TableCell data-label={labels.operations.status} className="text-[12px]">
                {pendingSettlement ? (
                  <span style={{ color: "var(--warning)" }}>
                    {labels.operations.pendingSettlement}
                  </span>
                ) : (
                  operationStatusLabel(row)
                )}
              </TableCell>
              <TableCell data-label={labels.operations.opened} className="font-mono tabular-nums">
                {formatSessionDate(operation.openedAt)}
              </TableCell>
              <TableCell data-label={labels.operations.expiry} className="font-mono tabular-nums">
                {operation.expiry ? formatSessionDate(operation.expiry) : "—"}
              </TableCell>
              <TableCell
                data-label={labels.operations.legs}
                data-stack="full"
                className="font-mono text-[12px] whitespace-normal"
              >
                {row.state && row.state.legs.length > 0
                  ? row.state.legs.map((leg, index) => (
                      <Fragment key={index}>
                        {index > 0 && " · "}
                        <span className="whitespace-nowrap">
                          {`${leg.side === "buy" ? "+" : "−"}${formatQuantity(leg.quantity)} ${leg.ticker}`}
                        </span>
                      </Fragment>
                    ))
                  : "—"}
              </TableCell>
              <TableCell
                data-label={labels.operations.unrealizedPnl}
                className="text-right font-mono tabular-nums"
                style={{ color: signColor(result) }}
              >
                {signedMoney(result)}
              </TableCell>
            </TableRow>
            {hasActions && (
              <TableRow className="pt-0!">
                <TableCell colSpan={6} data-stack="full" className="pb-2 text-right">
                  <span className="inline-flex flex-wrap items-start justify-end gap-2 @max-[36rem]/table:justify-start">
                    {ungroupOnly ? (
                      <UngroupButton portfolioId={model.portfolio.id} operationId={operation.id} />
                    ) : (
                      <OperationActions
                        model={model}
                        row={row}
                        today={today}
                        rollSessionDefault={rollSessionDefault}
                        paperSession={paperSession}
                      >
                        {chatSlot?.(operation.id)}
                        {analysisSlot?.(operation.id)}
                        {decisionSlot?.(operation.id)}
                      </OperationActions>
                    )}
                  </span>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        );
      })}
    </Table>
  );
}

export function fillRows(
  model: PortfolioReadModel,
  fills: PortfolioReadModel["fills"] = model.fills,
): FillRow[] {
  const labelOf = operationLabels(model);
  return [...fills].reverse().map((fill) => ({
    id: fill.id,
    date: formatSessionDate(fill.session),
    side: fill.side,
    ticker: fill.ticker,
    quantity: fill.quantity,
    price: fill.price,
    costsCentavos: fill.costsCentavos,
    source: fill.source,
    operationLabel: fill.operationId ? (labelOf.get(fill.operationId) ?? fill.operationId) : null,
  }));
}

function operationLabels(model: PortfolioReadModel): Map<string, string> {
  return new Map(
    model.operations.map(({ operation }) => [
      operation.id,
      `${operation.underlying} · ${formatSessionDate(operation.openedAt)}`,
    ]),
  );
}

// Every operation that takes a fill: a pending settlement is still open (ADR-0021).
export function openOperationOptions(model: PortfolioReadModel): OpenOperationOption[] {
  const labelOf = operationLabels(model);
  return model.operations
    .filter(({ operation }) => operation.status === "open")
    .map(({ operation, pendingSettlement }) => {
      const label = labelOf.get(operation.id) ?? operation.id;
      return {
        id: operation.id,
        label: pendingSettlement ? `${label} · ${labels.operations.pendingSettlement}` : label,
      };
    });
}

export function PortfolioDashboard({
  model,
  decisionSlot,
  analysisSlot,
  chatSlot,
  today,
  rollSessionDefault,
  paperSession = null,
  agendaSlot,
  contemplatedSlot,
}: {
  model: PortfolioReadModel;
  decisionSlot?: OperationDecisionSlot;
  analysisSlot?: OperationDecisionSlot;
  chatSlot?: OperationDecisionSlot;
  today: SessionDate;
  rollSessionDefault: SessionDate;
  paperSession?: SessionDate | null;
  agendaSlot?: ReactNode;
  // Operations saved but not executed; portfolio does not read decisions or plans.
  contemplatedSlot?: ReactNode;
}) {
  return (
    <div key={model.portfolio.id} className="@container flex flex-col gap-[14px]">
      <PendingSettlements model={model} />
      {agendaSlot}
      {(model.positions.length > 0 || model.unknownSeries.length > 0) && (
        <Panel title={labels.positions.title}>
          {model.positions.length > 0 && <PositionsTable rows={model.positions} />}
          {model.unknownSeries.length > 0 && (
            <p className="text-muted-foreground text-[12px]">
              <span className="font-mono uppercase">
                {model.unknownSeries.map((holding) => holding.ticker).join(", ")}
              </span>
              : {labels.positions.unknownSeries}
            </p>
          )}
        </Panel>
      )}
      {model.operations.length > 0 && (
        <Panel title={labels.operations.title}>
          <OperationsTable
            model={model}
            decisionSlot={decisionSlot}
            analysisSlot={analysisSlot}
            chatSlot={chatSlot}
            today={today}
            rollSessionDefault={rollSessionDefault}
            paperSession={paperSession}
          />
        </Panel>
      )}
      <OpenOperationPayoffsPanel operations={model.operations} />
      {contemplatedSlot}
      <Panel title={labels.fills.title}>
        {model.operations.length === 0 && model.fills.length > 0 && (
          <p className="text-muted-foreground text-[13px]">{labels.operations.empty}</p>
        )}
        <FillsPanel
          portfolioId={model.portfolio.id}
          readOnly={model.portfolio.archivedAt !== null}
          fills={fillRows(model)}
          openOperations={openOperationOptions(model)}
        />
      </Panel>
      {model.distributions.length > 0 && (
        <Panel title={labels.distributions.title}>
          <DistributionsPanel
            distributions={model.distributions}
            portfolioKind={model.portfolio.kind}
          />
        </Panel>
      )}
    </div>
  );
}
