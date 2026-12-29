import type { Metadata } from "next";

import { getDb } from "@/db/client";
import { requirePageUser } from "@/modules/auth";
import { isAnalysisAvailable } from "@/modules/ai-models";
import {
  allowedDecisionKinds,
  defaultHorizonsForSignals,
  getMyAnalysisUsage,
  getMyDecisionsBySignalId,
  getMyLatestAnalyses,
  t as decisionsT,
} from "@/modules/decisions";
import { AnalysisDialog, DecisionBar } from "@/modules/decisions/client";
import { EmptyState, PageHeader, Panel, t as shellStrings } from "@/modules/shell";
import { formatDate, formatDateTime } from "@/lib/format/date-time";
import { getMyPlanSignals, PlanSignalsPanel } from "@/modules/plans";
import { getMyRebalanceInbox, RebalanceProposalsPanel } from "@/modules/portfolio";
import {
  evaluationLabel,
  getMyEvaluationLog,
  getMySignals,
  reevaluationAnchors,
  SignalRow,
  t,
} from "@/modules/strategies";
import { ReevaluateSessionButton } from "@/modules/strategies/client";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.signals}` };
export const maxDuration = 120;

export default async function SignalsPage() {
  await requirePageUser();
  const [signals, evaluationLog, planSignals, rebalances] = await Promise.all([
    getMySignals(),
    getMyEvaluationLog(),
    getMyPlanSignals(),
    getMyRebalanceInbox(),
  ]);

  if (
    signals.length === 0 &&
    evaluationLog.length === 0 &&
    planSignals.length === 0 &&
    rebalances.length === 0
  ) {
    const { title, sentence, action } = shellStrings.emptyStates.signals;
    return (
      <div className="flex flex-col gap-8 px-5 py-8">
        <PageHeader overline={t.inbox.overline} headline={t.inbox.title} />
        <EmptyState
          title={title}
          sentence={sentence}
          action={{ label: action, href: "/estrategias" }}
        />
      </div>
    );
  }

  const signalIds = signals.map((signal) => signal.id);
  const anchors = reevaluationAnchors(evaluationLog);
  const analysisAvailable = await isAnalysisAvailable();
  const [decisionsBySignal, defaultHorizons, latestAnalyses, analysisUsage] = await Promise.all([
    getMyDecisionsBySignalId(signalIds),
    defaultHorizonsForSignals(getDb(), signals),
    getMyLatestAnalyses("signal", signalIds),
    getMyAnalysisUsage(),
  ]);

  return (
    <div className="flex flex-col gap-8 px-5 py-8">
      <PageHeader overline={t.inbox.overline} headline={t.inbox.title} />

      <PlanSignalsPanel signals={planSignals} />

      <RebalanceProposalsPanel entries={rebalances} />

      <Panel>
        {signals.length === 0 ? (
          <p className="text-muted-foreground text-sm">{shellStrings.emptyStates.signals.title}</p>
        ) : (
          <div className="@container/table">
            <table className="w-full text-left text-sm" aria-label={t.inbox.title} data-stacked="">
              <thead>
                <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
                  <th className="py-2 font-normal">{t.inbox.columns.strategy}</th>
                  <th className="py-2 font-normal">{t.inbox.columns.instrument}</th>
                  <th className="py-2 font-normal">
                    <span className="sr-only">{t.inbox.columns.type}</span>
                  </th>
                  <th className="py-2 font-normal">{t.inbox.columns.evaluatedAt}</th>
                  <th className="py-2 font-normal">{t.inbox.columns.proposal}</th>
                  <th className="py-2 font-normal">
                    <span className="sr-only">{shellStrings.tableActions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {signals.map((signal) => {
                  const decision = decisionsBySignal.get(signal.id) ?? null;
                  const decisionSlot = decision ? (
                    <span className="text-muted-foreground text-xs">
                      {decisionsT.kind[decision.kind]} · {formatDate(decision.decidedAt)}
                    </span>
                  ) : (
                    <DecisionBar
                      key={signal.id}
                      originKind="signal"
                      targetId={signal.id}
                      allowedKinds={allowedDecisionKinds({
                        kind: "signal",
                        signalKind: signal.kind,
                      })}
                      defaultHorizon={defaultHorizons.get(signal.id) ?? null}
                      defaultInstrument={signal.ticker}
                    />
                  );
                  const latest = latestAnalyses.get(signal.id) ?? null;
                  const analysisSlot = (
                    <AnalysisDialog
                      subjectKind="signal"
                      subjectId={signal.id}
                      latest={latest}
                      usage={analysisUsage}
                      available={analysisAvailable}
                    />
                  );
                  return (
                    <SignalRow
                      key={signal.id}
                      signal={signal}
                      decisionSlot={decisionSlot}
                      analysisSlot={analysisSlot}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title={t.inbox.evaluationLog.title}>
        {evaluationLog.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t.inbox.evaluationLog.empty}</p>
        ) : (
          <div className="@container/table">
            <table
              className="w-full text-left text-sm"
              aria-label={t.inbox.evaluationLog.title}
              data-stacked=""
            >
              <thead>
                <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
                  <th className="py-2 font-normal">{t.inbox.columns.strategy}</th>
                  <th className="py-2 font-normal">{t.inbox.columns.instrument}</th>
                  <th className="py-2 font-normal">{t.inbox.columns.evaluatedAt}</th>
                  <th className="py-2 font-normal">{t.inbox.outcomes.signal}</th>
                  <th className="py-2 font-normal">
                    <span className="sr-only">{shellStrings.tableActions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {evaluationLog.map((row) => (
                  <tr key={row.id} className="border-line-soft border-b">
                    <td className="py-2" data-label={t.inbox.columns.strategy} data-stack="full">
                      {row.strategyName}
                    </td>
                    <td className="py-2 font-mono uppercase tabular-nums" data-stack="title">
                      {row.ticker}
                    </td>
                    <td
                      className="py-2 font-mono tabular-nums"
                      data-label={t.inbox.columns.evaluatedAt}
                    >
                      {formatDateTime(row.at)}
                    </td>
                    <td className="text-muted-foreground py-2">
                      {evaluationLabel(row)}
                      {row.reevaluated && ` · ${t.inbox.evaluationLog.reevaluated}`}
                    </td>
                    <td className="py-2 text-right">
                      {anchors.has(row.id) && (
                        <ReevaluateSessionButton
                          strategyId={row.strategyId}
                          strategyName={row.strategyName}
                          session={row.session}
                          sessionLabel={formatDate(row.at)}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
