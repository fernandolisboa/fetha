import Link from "next/link";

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
import { getDb } from "@/db/client";
import { formatBRL } from "@/lib/format/brl";
import { formatDate, formatDateTime } from "@/lib/format/date-time";
import { isAnalysisAvailable } from "@/modules/ai-models";
import { ChatPanelButton } from "@/modules/chat";
import {
  allowedDecisionKinds,
  defaultHorizonsForOperations,
  getMyAnalysisUsage,
  getMyDecisionsByOperationId,
  getMyLatestAnalyses,
} from "@/modules/decisions";
import { AnalysisDialog, DecisionBar } from "@/modules/decisions/client";
import {
  ExecutePlanDialog,
  getMyPlanRulesByOperation,
  simulatePlanAction,
  t as plansT,
} from "@/modules/plans";
import { getMyOperations, MaxLossCell, t } from "@/modules/portfolio";
import { HideContemplatedButton, SimulateDialog } from "@/modules/portfolio/client";
import { Panel } from "@/modules/shell";

import { LatestDecision } from "./latest-decision";

const HEADING_ID = "contemplated-operations";

// Operations saved but not executed.
export async function ContemplatedPanel({
  paperPortfolios,
}: {
  paperPortfolios: { id: string; name: string }[];
}) {
  const [operations, planRulesByOperation] = await Promise.all([
    getMyOperations(),
    getMyPlanRulesByOperation(),
  ]);
  if (operations.length === 0) return null;
  const operationIds = operations.map((operation) => operation.id);
  const [
    decisionsByOperation,
    defaultHorizons,
    latestOperationAnalyses,
    analysisUsage,
    analysisAvailable,
  ] = await Promise.all([
    getMyDecisionsByOperationId(operationIds),
    defaultHorizonsForOperations(getDb(), operations),
    getMyLatestAnalyses("contemplated_operation", operationIds),
    getMyAnalysisUsage(),
    isAnalysisAvailable(),
  ]);

  return (
    <Panel title={t.list.title} titleId={HEADING_ID}>
      <Table stacked>
        <TableHeader>
          <TableRow>
            <TableHead className="whitespace-normal">{t.list.columns.underlying}</TableHead>
            <TableHead className="whitespace-normal">{t.list.columns.date}</TableHead>
            <TableHead className="text-right whitespace-normal">
              {t.list.columns.netPremium}
            </TableHead>
            <TableHead className="text-right whitespace-normal">{t.list.columns.maxLoss}</TableHead>
            <TableHead className="text-right whitespace-normal">{t.list.columns.breach}</TableHead>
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
                  <MaxLossCell maxLossCentavos={operation.maxLossCentavos} />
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
                    <HideContemplatedButton
                      id={operation.id}
                      underlying={operation.underlying}
                      headingId={HEADING_ID}
                    />
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Panel>
  );
}
