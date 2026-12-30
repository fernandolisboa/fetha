import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { SessionDate } from "@fetha/contracts";

import { standaloneLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDb } from "@/db/client";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercentColumn } from "@/lib/format/percent";
import { formatQuantity } from "@/lib/format/quantity";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { countSessionsClosedAfter, tradingSessionForDate } from "@/modules/market-data";
import { PageHeader, Panel, t as shellStrings } from "@/modules/shell";

import { GreeksPanel } from "../builder/greeks-panel";
import { operationLegViews, type OperationLegView } from "../operation-legs";
import type { OperationSummary } from "../portfolio-queries";
import type { OperationRow, PortfolioReadModel } from "../portfolio-service";
import { isClosureUnproven, operationResultCentavos } from "../realized-result";
import { RollChainHistory } from "../roll/components/roll-chain-history";
import { t } from "../strings";
import { portfolioHref } from "../tab-links";

import { CorrectOperationDialog } from "./correct-operation-dialog";
import { signColor } from "./display";
import { FillsPanel } from "./fills-panel";
import { UngroupButton } from "./operation-buttons";
import { OperationPayoff, UnchartedPayoffs } from "./open-operation-payoffs";
import {
  isActionable,
  isUngroupOnly,
  OperationActions,
  SettlementAction,
  type OperationDecisionSlot,
} from "./operation-actions";
import { fillRows, operationNotice, operationStatusLabel, PriceCell } from "./portfolio-dashboard";
import { signedMoney } from "./portfolio-summary";
import { PaperMarker } from "./portfolio-switcher";
import { RetroactiveMarker } from "./retroactive-marker";
import { operationNotes } from "./valuation-notes";

const labels = t.operationPage;
const columns = labels.columns;

async function sessionsLeft(expiry: SessionDate): Promise<number | null> {
  const expirySession = await tradingSessionForDate(getDb(), expiry);
  if (!expirySession) return null;
  return countSessionsClosedAfter(getDb(), todaySaoPauloDate(), new Date(expirySession.close));
}

interface OperationPageProps {
  summary: OperationSummary;
  model: PortfolioReadModel;
  row: OperationRow;
  decisionSlot?: OperationDecisionSlot;
  analysisSlot?: OperationDecisionSlot;
  chatSlot?: OperationDecisionSlot;
  today: SessionDate;
  rollSessionDefault: SessionDate;
  paperSession?: SessionDate | null;
}

async function Header({
  summary,
  model,
  row,
  decisionSlot,
  analysisSlot,
  chatSlot,
  today,
  rollSessionDefault,
  paperSession = null,
}: OperationPageProps) {
  const { operation, heldExpiry, pendingSettlement } = row;
  const open = operation.status === "open";
  const left = open && heldExpiry && !pendingSettlement ? await sessionsLeft(heldExpiry) : null;
  const paper = summary.portfolio.kind === "paper";
  const actionable = isActionable(row);
  const ungroupOnly = isUngroupOnly(row);
  const fills = model.fills.filter((fill) => fill.operationId === operation.id);
  const readOnly = model.portfolio.archivedAt !== null;

  return (
    <div className="flex flex-col gap-3">
      <PageHeader
        overline={
          <Link href={portfolioHref(summary.portfolio)} className={standaloneLink}>
            <ArrowLeft aria-hidden className="mr-1 inline size-3 align-[-2px]" />
            {paper ? summary.portfolio.name : shellStrings.destinations.portfolio}
          </Link>
        }
        headline={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono uppercase">{operation.underlying}</span>
            <span
              className="text-muted-foreground text-[15px]"
              style={pendingSettlement ? { color: "var(--warning)" } : undefined}
            >
              {pendingSettlement
                ? t.dashboard.operations.pendingSettlement
                : operationStatusLabel(row)}
            </span>
            {paper && <PaperMarker />}
            {summary.backdated && <RetroactiveMarker />}
          </span>
        }
        actions={
          (actionable || !readOnly) && (
            <div className="flex flex-wrap items-start gap-2">
              {actionable && (
                <OperationActions
                  model={model}
                  row={row}
                  today={today}
                  rollSessionDefault={rollSessionDefault}
                  paperSession={paperSession}
                  leave
                >
                  {analysisSlot?.(operation.id)}
                  {chatSlot?.(operation.id)}
                  {decisionSlot?.(operation.id)}
                </OperationActions>
              )}
              {ungroupOnly && !readOnly && (
                <UngroupButton portfolioId={model.portfolio.id} operationId={operation.id} leave />
              )}
              {fills.length > 0 && (
                <CorrectOperationDialog
                  portfolioId={model.portfolio.id}
                  operationId={operation.id}
                  status={operation.status}
                  readOnly={readOnly}
                  fills={fills}
                />
              )}
            </div>
          )
        }
      />
      <ul className="flex flex-wrap gap-2" data-testid="operation-chips">
        <li>
          <Badge variant="outline">{labels.opened(formatSessionDate(operation.openedAt))}</Badge>
        </li>
        {operation.expiry && (
          <li>
            <Badge variant="outline">
              {(open ? labels.expires : labels.expiry)(formatSessionDate(operation.expiry))}
              {left !== null && ` · ${labels.sessionsLeft(left)}`}
            </Badge>
          </li>
        )}
        {operation.closedAt && !isClosureUnproven(row) && (
          <li>
            <Badge variant="outline">{labels.closed(formatSessionDate(operation.closedAt))}</Badge>
          </li>
        )}
      </ul>
    </div>
  );
}

function legType(leg: OperationLegView): string {
  return t.dashboard.positions[leg.role];
}

function LegsTable({ legs }: { legs: OperationLegView[] }) {
  return (
    <Table stacked aria-label={labels.legs}>
      <TableHeader>
        <TableRow>
          <TableHead>{columns.side}</TableHead>
          <TableHead className="text-right">{columns.quantity}</TableHead>
          <TableHead>{columns.instrument}</TableHead>
          <TableHead>{columns.type}</TableHead>
          <TableHead className="text-right">{columns.strike}</TableHead>
          <TableHead className="text-right">{columns.entryPrice}</TableHead>
          <TableHead className="text-right">{columns.price}</TableHead>
          <TableHead className="text-right">{columns.delta}</TableHead>
          <TableHead className="text-right">{columns.impliedVolatility}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {legs.map((leg) => (
          <TableRow key={leg.ticker}>
            <TableCell
              data-label={columns.side}
              style={{ color: leg.side === "buy" ? "var(--up)" : "var(--down)" }}
            >
              {leg.side === "buy" ? t.dashboard.fills.buy : t.dashboard.fills.sell}
            </TableCell>
            <TableCell data-label={columns.quantity} className="text-right font-mono tabular-nums">
              {formatQuantity(leg.quantity)}
            </TableCell>
            <TableCell data-stack="title" className="font-mono uppercase">
              {leg.ticker}
              {leg.expiry !== null && (
                <span className="text-muted-foreground block text-[11px] tabular-nums">
                  <span className="sr-only">{columns.expiry} </span>
                  {formatSessionDate(leg.expiry)}
                </span>
              )}
            </TableCell>
            <TableCell data-label={columns.type} className="text-muted-foreground text-[12px]">
              {legType(leg)}
            </TableCell>
            <TableCell data-label={columns.strike} className="text-right font-mono tabular-nums">
              {leg.strike === null ? "—" : formatDecimal(leg.strike)}
            </TableCell>
            <TableCell
              data-label={columns.entryPrice}
              className="text-right font-mono tabular-nums"
            >
              {formatDecimal(leg.entryPrice)}
            </TableCell>
            <TableCell data-label={columns.price} className="text-right font-mono tabular-nums">
              <PriceCell price={leg.price} stale={leg.stale} fairValue={leg.fairValue} />
            </TableCell>
            <TableCell data-label={columns.delta} className="text-right font-mono tabular-nums">
              {leg.delta === null ? "—" : formatDecimal(leg.delta, 4)}
            </TableCell>
            <TableCell
              data-label={columns.impliedVolatility}
              className="text-right font-mono tabular-nums"
            >
              {leg.impliedVolatility === null ? "—" : formatPercentColumn(leg.impliedVolatility)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Payoff({ row }: { row: OperationRow }) {
  const { entryPayoff, operation } = row;
  return (
    <Panel title={labels.payoff} subtitle={t.dashboard.openPayoffs.subtitle}>
      <div className="@container" data-testid="operation-payoff">
        {entryPayoff.kind === "priced" ? (
          <OperationPayoff underlying={operation.underlying} pricing={entryPayoff.pricing} />
        ) : (
          <UnchartedPayoffs
            tickers={[operation.underlying]}
            reason={t.dashboard.openPayoffs[entryPayoff.kind]}
          />
        )}
      </div>
    </Panel>
  );
}

function Settlement({ model, row }: { model: PortfolioReadModel; row: OperationRow }) {
  const pending = model.pendingSettlements.find(
    (candidate) => candidate.operation.id === row.operation.id,
  );
  if (!pending) return null;
  const { settlements } = t.dashboard;
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] border p-3 text-[13px]"
      style={{ borderColor: "var(--warning)" }}
    >
      <div className="flex flex-col gap-1">
        <p>
          {settlements.title}: {settlements.expiredOn}{" "}
          <span className="font-mono tabular-nums">
            {pending.state.expiry && formatSessionDate(pending.state.expiry)}
          </span>
          . {settlements.subtitle}
        </p>
        {model.portfolio.archivedAt === null && (
          <p className="text-muted-foreground text-[12px]">
            {settlements.missingFillHint.before}
            <Link href={portfolioHref(model.portfolio)} className="text-primary underline">
              {settlements.missingFillHint.link}
            </Link>
            {settlements.missingFillHint.after}
          </p>
        )}
      </div>
      <SettlementAction model={model} pending={pending} />
    </div>
  );
}

function Result({ row }: { row: OperationRow }) {
  const open = row.operation.status === "open";
  const value = operationResultCentavos(row);
  const notice = !open || isClosureUnproven(row) ? operationNotice(row) : null;
  return (
    <Panel title={labels.result}>
      <div className="flex flex-col gap-1" data-testid="operation-result">
        <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
          {open ? labels.unrealized : labels.realized}
        </p>
        <p className="font-mono text-[18px] tabular-nums" style={{ color: signColor(value) }}>
          {signedMoney(value)}
        </p>
        {value !== null && !open && (
          <p className="text-muted-foreground text-[12px]">{labels.realizedNote}</p>
        )}
        {!open && row.realized?.kind === "shares_remain" && (
          <p className="text-muted-foreground text-[12px]">{labels.sharesRemain}</p>
        )}
        {notice && <p className="text-muted-foreground text-[12px]">{notice}</p>}
      </div>
    </Panel>
  );
}

function Body({ model, row }: { model: PortfolioReadModel; row: OperationRow }) {
  const { operation, state, valuation, pendingSettlement } = row;
  const open = operation.status === "open";
  const legs = open ? operationLegViews(row) : [];
  const fills = fillRows(
    model,
    model.fills.filter((fill) => fill.operationId === operation.id),
  );
  const rolled =
    operation.rolledFromOperationId !== null ||
    model.operations.some((other) => other.operation.rolledFromOperationId === operation.id);
  const notes = valuation ? operationNotes(valuation) : [];
  const notice = operationNotice(row);

  return (
    <div className="@container flex flex-col gap-[14px]">
      <Settlement model={model} row={row} />
      <div className="flex flex-col gap-[14px] @min-[72rem]:grid @min-[72rem]:grid-cols-[minmax(0,1fr)_320px] @min-[72rem]:items-start">
        <div className="contents min-w-0 @min-[72rem]:order-2 @min-[72rem]:flex @min-[72rem]:flex-col @min-[72rem]:gap-[14px]">
          <div className="order-1">
            <Result row={row} />
          </div>
          {(valuation || notes.length > 0) && (
            <div className="order-3 flex flex-col gap-[14px]">
              {valuation && (
                <Panel title={labels.greeks}>
                  <GreeksPanel greeks={valuation.pricing.greeks} aggregated />
                </Panel>
              )}
              {notes.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {notes.map((note) => (
                    <li key={note} className="text-muted-foreground text-[12px]">
                      {note}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        <div className="contents min-w-0 @min-[72rem]:order-1 @min-[72rem]:flex @min-[72rem]:flex-col @min-[72rem]:gap-[14px]">
          {(legs.length > 0 || (open && !pendingSettlement && state)) && (
            <div className="order-2 flex min-w-0 flex-col gap-[14px]">
              {legs.length > 0 && (
                <Panel title={labels.legs}>
                  <LegsTable legs={legs} />
                  {notice ? (
                    <p className="text-muted-foreground text-[12px]">{notice}</p>
                  ) : (
                    state &&
                    state.basisAt !== state.openedAt && (
                      <p className="text-muted-foreground text-[12px]">{labels.adjustedEntry}</p>
                    )
                  )}
                </Panel>
              )}
              {open && !pendingSettlement && state && <Payoff row={row} />}
            </div>
          )}
          <div className="order-4 flex min-w-0 flex-col gap-[14px]">
            <Panel title={t.dashboard.fills.title}>
              <FillsPanel
                portfolioId={model.portfolio.id}
                fills={fills}
                openOperations={[]}
                readOnly
                embedded
              />
            </Panel>
            {rolled && <RollChainHistory operationId={operation.id} />}
          </div>
        </div>
      </div>
    </div>
  );
}

export function OperationPage(props: OperationPageProps) {
  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <Header {...props} />
      <Body model={props.model} row={props.row} />
    </div>
  );
}
