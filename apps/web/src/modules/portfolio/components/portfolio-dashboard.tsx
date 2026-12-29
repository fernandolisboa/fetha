import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import type { DecimalString, SessionDate } from "@fetha/contracts";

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
import { formatDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatQuantity } from "@/lib/format/quantity";
import { sessionDateToDisplayDate } from "@/modules/market-data";
import { Panel } from "@/modules/shell";

import type { PortfolioReadModel, PositionRow } from "../portfolio-service";
import { paperSettlementCosts } from "../paper-costs";
import { operationResultCentavos } from "../realized-result";
import { t } from "../strings";

import { DistributionsPanel } from "./distributions-panel";
import { FillsPanel, type FillRow } from "./fills-panel";
import { RetroactiveMarker } from "./retroactive-marker";
import { OpenOperationPayoffsPanel } from "./open-operation-payoffs";
import { signedMoney } from "./portfolio-summary";
import { GroupExpiredButton, SettleAllButton, UngroupButton } from "./operation-buttons";
import { RollDialog } from "../roll/components/roll-dialog";
import { SettlementDialog, type SettlementLegView } from "./settlement-dialog";

const labels = t.dashboard;

function session(date: SessionDate): string {
  return formatDate(sessionDateToDisplayDate(date));
}

function tone(value: number | null): string | undefined {
  if (value === null || value === 0) return undefined;
  return value > 0 ? "var(--up)" : "var(--down)";
}

export function corporateActionNotice(skipped: boolean | null | undefined): string | null {
  return skipped ? labels.operations.corporateActionNotNormalized : null;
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
          {session(stale.session)}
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
                    {session(row.holding.expiry)}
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
                style={{ color: tone(row.valuation?.unrealizedPnl ?? null) }}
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

// #271: the dialog defaults its price from the engine's own rebased fill,
// not the leg's strike. #282: an option leg shows the count it closes at
// (`closingQuantities`), the same one the ledger stores and the confirm action checks; a kept
// stock leg shows the engine's fill or its nominal quantity.
export function settlementLegs(
  pending: PortfolioReadModel["pendingSettlements"][number],
  paper = false,
): SettlementLegView[] {
  const { proposal, closingQuantities } = pending;
  if (!proposal || !closingQuantities) return [];
  return proposal.legs.map((settlement) => {
    const fill = settlement.fills[0];
    const quantity =
      closingQuantities[settlement.leg.ticker] ?? fill?.quantity ?? settlement.leg.quantity;
    const strike = (pending.strikes[settlement.leg.ticker] as DecimalString | undefined) ?? null;
    const deliveryPrice = fill?.price ?? strike;
    return {
      ticker: settlement.leg.ticker,
      role: settlement.leg.role,
      side: settlement.leg.side,
      quantity,
      price: fill?.price ?? null,
      strike,
      intrinsicValue: settlement.intrinsicValue,
      proposed: settlement.outcome,
      cashSettlementValue: settlement.cashSettlementValue,
      defaultCostsCentavos:
        paper && settlement.outcome !== "kept" && deliveryPrice
          ? paperSettlementCosts(
              settlement.outcome,
              deliveryPrice,
              quantity,
              settlement.cashSettlementValue !== null,
            )
          : null,
    };
  });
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
                {pending.state.expiry && session(pending.state.expiry)}
              </span>
            </span>
            {readOnly ? null : pending.proposal && pending.closingQuantities ? (
              <SettlementDialog
                portfolioId={portfolioId}
                operationId={pending.operation.id}
                underlying={pending.operation.underlying}
                expiry={session(pending.proposal.expiry)}
                underlyingClose={pending.proposal.underlyingClose}
                legs={settlementLegs(pending, model.portfolio.kind === "paper")}
              />
            ) : (
              <span className="text-[12px]" style={{ color: "var(--warning)" }}>
                {pending.proposal
                  ? labels.settlements.factorError
                  : labels.settlements.proposalError}
              </span>
            )}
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
                {expired.holding.expiry && session(expired.holding.expiry)} ·{" "}
                {labels.settlements.ungroupedHint}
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

// Rendered by the page, which composes the decisions module into this
// table: portfolio does not import decisions (it depends on portfolio).
export type OperationDecisionSlot = (operationId: string) => ReactNode;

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
  const readOnly = model.portfolio.archivedAt !== null;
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
        const { operation, state, pendingSettlement } = row;
        const result = operationResultCentavos(row);
        const notice = corporateActionNotice(state?.corporateActionNormalizationSkipped);
        const actionable = operation.status === "open" && !pendingSettlement;
        // The actions take a line of their own: as a column they stacked one per line once
        // the chat panel narrowed the page.
        return (
          <TableBody key={operation.id} className="border-line-soft border-b last:border-b-0">
            <TableRow className={actionable ? "border-b-0" : undefined}>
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
                  labels.operations.statuses[operation.status]
                )}
              </TableCell>
              <TableCell data-label={labels.operations.opened} className="font-mono tabular-nums">
                {session(operation.openedAt)}
              </TableCell>
              <TableCell data-label={labels.operations.expiry} className="font-mono tabular-nums">
                {operation.expiry ? session(operation.expiry) : "—"}
              </TableCell>
              <TableCell
                data-label={labels.operations.legs}
                data-stack="full"
                className="font-mono text-[12px] whitespace-normal"
              >
                {state && state.legs.length > 0
                  ? state.legs.map((leg, index) => (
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
                style={{ color: tone(result) }}
              >
                {signedMoney(result)}
              </TableCell>
            </TableRow>
            {actionable && (
              <TableRow className="pt-0!">
                <TableCell colSpan={6} data-stack="full" className="pb-2 text-right">
                  <span className="inline-flex flex-wrap items-start justify-end gap-2 @max-[36rem]/table:justify-start">
                    {chatSlot?.(operation.id)}
                    {analysisSlot?.(operation.id)}
                    {decisionSlot?.(operation.id)}
                    {!readOnly && state?.legs.some((leg) => leg.role !== "stock") && (
                      <RollDialog
                        portfolioId={model.portfolio.id}
                        operationId={operation.id}
                        underlying={operation.underlying}
                        today={today}
                        defaultSession={rollSessionDefault}
                        paperSession={paperSession}
                      />
                    )}
                    {!readOnly && (
                      <UngroupButton portfolioId={model.portfolio.id} operationId={operation.id} />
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
    date: session(fill.session),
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
      `${operation.underlying} · ${session(operation.openedAt)}`,
    ]),
  );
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
  // Rendered between the pending settlements and the positions.
  agendaSlot?: ReactNode;
  // Operations saved but not executed; portfolio does not read decisions or plans.
  contemplatedSlot?: ReactNode;
}) {
  const labelOf = operationLabels(model);
  const openOperations = model.operations
    .filter(({ operation, pendingSettlement }) => operation.status === "open" && !pendingSettlement)
    .map(({ operation }) => ({
      id: operation.id,
      label: labelOf.get(operation.id) ?? operation.id,
    }));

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
          openOperations={openOperations}
        />
      </Panel>
      {model.distributions.length > 0 && (
        <Panel title={labels.distributions.title}>
          <DistributionsPanel distributions={model.distributions} />
        </Panel>
      )}
    </div>
  );
}
