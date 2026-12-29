import { getDb } from "@/db/client";
import { formatSessionDate } from "@/lib/format/date-time";
import { isAnalysisAvailable } from "@/modules/ai-models";
import { ChatPanelButton } from "@/modules/chat";
import {
  allowedDecisionKinds,
  defaultHorizonsForHeldOperations,
  getMyAnalysisUsage,
  getMyDecisionsByHeldOperationId,
  getMyLatestAnalyses,
} from "@/modules/decisions";
import { AnalysisDialog, DecisionBar } from "@/modules/decisions/client";
import type { PortfolioReadModel } from "@/modules/portfolio";

import { LatestDecision } from "./latest-decision";

// The chat, analysis and decision of each held operation, the same on the Carteira's rows and on
// the operation's page. Only an open operation not pending settlement takes them.
export async function heldOperationSlots(
  model: PortfolioReadModel,
  {
    operationId: only,
    compactChat = false,
    analysisVariant = "outline",
  }: {
    operationId?: string;
    compactChat?: boolean;
    analysisVariant?: "default" | "outline";
  } = {},
) {
  const held = new Map(
    model.operations
      .filter(
        ({ operation, state, pendingSettlement }) =>
          operation.status === "open" &&
          state?.legs.length !== 0 &&
          !pendingSettlement &&
          (only === undefined || operation.id === only),
      )
      .map(({ operation, state, heldExpiry }) => [
        operation.id,
        {
          operation: { ...operation, expiry: heldExpiry },
          tickers: state?.legs.map((leg) => leg.ticker).join(" ") ?? "",
        },
      ]),
  );
  const ids = [...held.keys()];
  const [decisions, horizons, analyses, usage, available] = await Promise.all([
    getMyDecisionsByHeldOperationId(ids),
    defaultHorizonsForHeldOperations(
      getDb(),
      [...held.values()].map(({ operation }) => operation),
    ),
    getMyLatestAnalyses("held_operation", ids),
    getMyAnalysisUsage(),
    isAnalysisAvailable(),
  ]);

  const decisionBar = (operation: { id: string; underlying: string }) => (
    <DecisionBar
      key={operation.id}
      originKind="held_operation"
      targetId={operation.id}
      allowedKinds={allowedDecisionKinds({ kind: "held_operation" })}
      defaultHorizon={horizons.get(operation.id) ?? null}
      defaultInstrument={operation.underlying}
    />
  );

  return {
    decision: (operationId: string) => {
      const entry = held.get(operationId);
      if (!entry) return null;
      const latest = decisions.get(operationId);
      return (
        <span className="inline-flex flex-col items-end gap-1">
          {decisionBar(entry.operation)}
          {latest && <LatestDecision decision={latest} />}
        </span>
      );
    },
    chat: (operationId: string) => {
      const entry = held.get(operationId);
      if (!entry) return null;
      const { operation, tickers } = entry;
      return (
        <ChatPanelButton
          compact={compactChat}
          size="sm"
          subject={{ kind: "held_operation", ticker: operation.underlying, id: operation.id }}
          decision={decisionBar(operation)}
          label={`${formatSessionDate(operation.openedAt)} ${tickers}`}
        />
      );
    },
    analysis: (operationId: string) =>
      held.has(operationId) ? (
        <AnalysisDialog
          subjectKind="held_operation"
          subjectId={operationId}
          latest={analyses.get(operationId) ?? null}
          usage={usage}
          available={available}
          triggerVariant={analysisVariant}
        />
      ) : null,
  };
}
