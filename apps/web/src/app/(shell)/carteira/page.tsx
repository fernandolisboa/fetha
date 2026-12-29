import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDb } from "@/db/client";
import { requirePageUser } from "@/modules/auth";
import { ChatPanelButton } from "@/modules/chat";
import { isAnalysisAvailable } from "@/modules/ai-models";
import {
  allowedDecisionKinds,
  deletePaperPortfolioAction,
  defaultHorizonsForHeldOperations,
  defaultHorizonsForOperations,
  getMyAnalysisUsage,
  getMyDecisionsByHeldOperationId,
  getMyDecisionsByOperationId,
  getMyLatestAnalyses,
  t as decisionsT,
  type DecisionListItem,
} from "@/modules/decisions";
import { AnalysisDialog, DecisionBar } from "@/modules/decisions/client";
import { formatBRL } from "@/lib/format/brl";
import { formatDate, formatDateTime, formatSessionDate } from "@/lib/format/date-time";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import {
  backdatedSessionBounds,
  formFromTarget,
  getMyOperations,
  getMyPortfolio,
  getMyPortfolios,
  getMyRebalanceTarget,
  paperBookingSession,
  paperEntryWindow,
  PortfolioDashboard,
  RebalanceHistory,
  resolveRollSessionDefault,
  RollAgendaPanel,
  t,
} from "@/modules/portfolio";
import {
  BackdatedSimulationDialog,
  EquityCurvePanel,
  ImportCashEntriesDialog,
  ImportFillsDialog,
  PaperMarker,
  PortfolioSwitcher,
  RebalanceTargetPanel,
  RecordFillDialog,
  SimulateDialog,
} from "@/modules/portfolio/client";
import {
  ExecutePlanDialog,
  getMyPlanRulesByOperation,
  simulatePlanAction,
  t as plansT,
} from "@/modules/plans";
import {
  searchOptionSeriesAction,
  sessionBefore,
  tradingSessionForDate,
} from "@/modules/market-data";
import { searchInstrumentsAction } from "@/modules/watchlist";
import { PageHeader, Panel, t as shellStrings } from "@/modules/shell";

function LatestDecision({ decision }: { decision: DecisionListItem }) {
  return (
    <span className="text-muted-foreground text-xs">
      {decisionsT.kind[decision.kind]} · {formatDate(decision.decidedAt)}
    </span>
  );
}

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.portfolio}` };
export const maxDuration = 120;

// `?carteira=<id>` picks one of the user's portfolios (docs/adr/0085 "Carteira UI"); without it,
// the real one. An id the user does not own is a 404, never another user's data.
export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ carteira?: string | string[] }>;
}) {
  await requirePageUser();
  const { carteira } = await searchParams;
  const [portfolio, portfolios, operations, planRulesByOperation] = await Promise.all([
    getMyPortfolio(typeof carteira === "string" ? carteira : null),
    getMyPortfolios(),
    getMyOperations(),
    getMyPlanRulesByOperation(),
  ]);
  if (!portfolio) notFound();
  const rebalance = await getMyRebalanceTarget(portfolio.portfolio.id);
  const paper = portfolio.portfolio.kind === "paper";
  const paperPortfolios = portfolios
    .filter((option) => option.kind === "paper" && !option.archivedAt)
    .map(({ id, name }) => ({ id, name }));
  const today = todaySaoPauloDate();
  const db = getDb();
  const entryWindow = await paperEntryWindow(db);
  const paperWindow = paper ? entryWindow : null;
  const backdatedBounds = entryWindow ? await backdatedSessionBounds(db, entryWindow) : null;
  const writablePaper = paper && !portfolio.portfolio.archivedAt;
  const [todaySession, latestOpenedSession] = await Promise.all([
    tradingSessionForDate(db, today),
    sessionBefore(db, today),
  ]);
  const rollSessionDefault = resolveRollSessionDefault(
    today,
    todaySession ? { open: new Date(todaySession.open) } : null,
    new Date(),
    latestOpenedSession?.date ?? null,
  );

  const operationIds = operations.map((operation) => operation.id);
  const heldOperations = new Map(
    portfolio.operations
      .filter(
        ({ operation, pendingSettlement }) => operation.status === "open" && !pendingSettlement,
      )
      .map(({ operation, heldExpiry }) => [operation.id, { ...operation, expiry: heldExpiry }]),
  );
  const analysisAvailable = await isAnalysisAvailable();
  const [
    decisionsByOperation,
    defaultHorizons,
    decisionsByHeldOperation,
    heldDefaultHorizons,
    latestOperationAnalyses,
    latestHeldOperationAnalyses,
    analysisUsage,
  ] = await Promise.all([
    getMyDecisionsByOperationId(operationIds),
    defaultHorizonsForOperations(getDb(), operations),
    getMyDecisionsByHeldOperationId([...heldOperations.keys()]),
    defaultHorizonsForHeldOperations(getDb(), [...heldOperations.values()]),
    getMyLatestAnalyses("contemplated_operation", operationIds),
    getMyLatestAnalyses("held_operation", [...heldOperations.keys()]),
    getMyAnalysisUsage(),
  ]);

  const heldDecisionBar = (operation: { id: string; underlying: string }) => (
    <DecisionBar
      key={operation.id}
      originKind="held_operation"
      targetId={operation.id}
      allowedKinds={allowedDecisionKinds({ kind: "held_operation" })}
      defaultHorizon={heldDefaultHorizons.get(operation.id) ?? null}
      defaultInstrument={operation.underlying}
    />
  );

  const heldOperationDecision = (operationId: string) => {
    const operation = heldOperations.get(operationId);
    if (!operation) return null;
    const latest = decisionsByHeldOperation.get(operationId);
    return (
      <span className="inline-flex flex-col items-end gap-1">
        {heldDecisionBar(operation)}
        {latest && <LatestDecision decision={latest} />}
      </span>
    );
  };

  const heldTickers = (operationId: string) =>
    portfolio.operations
      .find((row) => row.operation.id === operationId)
      ?.state?.legs.map((leg) => leg.ticker)
      .join(" ") ?? "";

  const heldOperationChat = (operationId: string) => {
    const operation = heldOperations.get(operationId);
    if (!operation) return null;
    return (
      <ChatPanelButton
        compact
        subject={{ kind: "held_operation", ticker: operation.underlying, id: operation.id }}
        decision={heldDecisionBar(operation)}
        label={`${formatSessionDate(operation.openedAt)} ${heldTickers(operation.id)}`}
      />
    );
  };

  const heldOperationAnalysis = (operationId: string) => (
    <AnalysisDialog
      subjectKind="held_operation"
      subjectId={operationId}
      latest={latestHeldOperationAnalyses.get(operationId) ?? null}
      usage={analysisUsage}
      available={analysisAvailable}
    />
  );

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PageHeader
        overline={
          <>
            {shellStrings.destinations.portfolio} · {t.dashboard.markedAt}{" "}
            <span className="font-mono tabular-nums">{formatDateTime(new Date(portfolio.at))}</span>
          </>
        }
        headline={
          paper ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              {portfolio.portfolio.name}
              <PaperMarker />
            </span>
          ) : (
            t.dashboard.title
          )
        }
        actionsWrapperClassName="flex-wrap items-end gap-3"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/carteira/nova-operacao" className={buttonVariants({ variant: "ghost" })}>
              {t.list.newOperation}
            </Link>
            {(!paper || (paperWindow && !portfolio.portfolio.archivedAt)) && (
              <RecordFillDialog
                key={portfolio.portfolio.id}
                today={today}
                portfolioId={portfolio.portfolio.id}
                paperSessions={
                  paperWindow
                    ? { latestClosed: paperWindow.latestClosed.date, today: paperWindow.today }
                    : null
                }
              />
            )}
            {!paper && <ImportFillsDialog />}
            {!paper && <ImportCashEntriesDialog />}
            {backdatedBounds && (paper ? writablePaper : true) && (
              <BackdatedSimulationDialog
                key={portfolio.portfolio.id}
                source={{
                  kind: "asset",
                  search: {
                    instruments: searchInstrumentsAction,
                    optionSeries: searchOptionSeriesAction,
                  },
                }}
                paperPortfolios={paperPortfolios}
                bounds={backdatedBounds}
                defaultPortfolioId={writablePaper ? portfolio.portfolio.id : undefined}
              />
            )}
          </div>
        }
      />

      <PortfolioSwitcher
        portfolios={portfolios.map((option) => ({
          id: option.id,
          kind: option.kind,
          name: option.name,
          startingCashCentavos: option.startingCashCentavos,
          archived: option.archivedAt !== null,
        }))}
        selectedId={portfolio.portfolio.id}
        deleteAction={deletePaperPortfolioAction}
      />

      {!portfolio.portfolio.archivedAt && (
        <RollAgendaPanel portfolioId={paper ? portfolio.portfolio.id : null} />
      )}

      {paper && (
        <EquityCurvePanel
          portfolioId={portfolio.portfolio.id}
          revision={`${String(portfolio.fills.length)}:${portfolio.fills.at(-1)?.id ?? ""}`}
        />
      )}

      <PortfolioDashboard
        model={portfolio}
        decisionSlot={heldOperationDecision}
        analysisSlot={heldOperationAnalysis}
        chatSlot={heldOperationChat}
        today={today}
        rollSessionDefault={rollSessionDefault}
        paperSession={paperWindow ? paperBookingSession(paperWindow) : null}
      />

      <RebalanceTargetPanel
        key={portfolio.portfolio.id}
        portfolioId={portfolio.portfolio.id}
        initial={rebalance?.target ? formFromTarget(rebalance.target) : null}
        readOnly={portfolio.portfolio.archivedAt !== null}
      />
      <RebalanceHistory history={rebalance?.history ?? []} />

      <Panel title={t.list.title}>
        {operations.length === 0 ? (
          <p className="text-muted-foreground text-[13px]">{t.list.empty}</p>
        ) : (
          <Table stacked>
            <TableHeader>
              <TableRow>
                <TableHead className="whitespace-normal">{t.list.columns.underlying}</TableHead>
                <TableHead className="whitespace-normal">{t.list.columns.date}</TableHead>
                <TableHead className="text-right whitespace-normal">
                  {t.list.columns.netPremium}
                </TableHead>
                <TableHead className="text-right whitespace-normal">
                  {t.list.columns.maxLoss}
                </TableHead>
                <TableHead className="text-right whitespace-normal">
                  {t.list.columns.breach}
                </TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">{t.list.columns.actions}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {operations.map((operation) => {
                const decision = decisionsByOperation.get(operation.id) ?? null;
                const decisionBar = decision ? null : (
                  <DecisionBar
                    key={operation.id}
                    originKind="contemplated_operation"
                    targetId={operation.id}
                    allowedKinds={allowedDecisionKinds({ kind: "contemplated_operation" })}
                    defaultHorizon={defaultHorizons.get(operation.id) ?? null}
                    defaultInstrument={operation.underlying}
                  />
                );
                return (
                  <TableRow key={operation.id}>
                    <TableCell data-stack="title" className="font-mono uppercase">
                      {operation.underlying}
                    </TableCell>
                    <TableCell data-label={t.list.columns.date} className="font-mono tabular-nums">
                      {formatDate(operation.createdAt)}
                    </TableCell>
                    <TableCell
                      data-label={t.list.columns.netPremium}
                      className="text-right font-mono tabular-nums"
                    >
                      {formatBRL(operation.netPremiumCentavos)}
                    </TableCell>
                    <TableCell
                      data-label={t.list.columns.maxLoss}
                      className="text-right font-mono tabular-nums"
                    >
                      {operation.maxLossCentavos === null
                        ? "—"
                        : formatBRL(operation.maxLossCentavos)}
                    </TableCell>
                    <TableCell data-label={t.list.columns.breach} className="text-right">
                      {operation.breachedLimits.length > 0 ? (
                        <span
                          className="font-mono text-[12px] tabular-nums"
                          style={{ color: "var(--warning)" }}
                        >
                          {operation.breachedLimits.length}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell data-stack="full" className="text-right">
                      <span className="inline-flex min-w-54 flex-wrap items-center justify-end gap-2">
                        {(() => {
                          const planRules = planRulesByOperation.get(operation.id);
                          if (!planRules) return null;
                          return (
                            <>
                              {planRules.operationId ? (
                                <Link
                                  href={`/carteira/operacoes/${planRules.operationId}`}
                                  className={cn(
                                    standaloneLink,
                                    "text-muted-foreground text-xs underline",
                                  )}
                                >
                                  {plansT.execute.executed}
                                </Link>
                              ) : (
                                <ExecutePlanDialog contemplatedOperationId={operation.id} />
                              )}
                              <SimulateDialog
                                paperPortfolios={paperPortfolios}
                                simulate={simulatePlanAction.bind(null, operation.id)}
                              />
                            </>
                          );
                        })()}
                        <ChatPanelButton
                          compact
                          subject={{
                            kind: "contemplated_operation",
                            ticker: operation.underlying,
                            id: operation.id,
                          }}
                          decision={decisionBar}
                          label={formatDateTime(operation.createdAt)}
                        />
                        <AnalysisDialog
                          subjectKind="contemplated_operation"
                          subjectId={operation.id}
                          latest={latestOperationAnalyses.get(operation.id) ?? null}
                          usage={analysisUsage}
                          available={analysisAvailable}
                        />
                        {decision ? <LatestDecision decision={decision} /> : decisionBar}
                      </span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
