import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { requirePageUser } from "@/modules/auth";
import { getDb } from "@/db/client";
import { formatSessionDate } from "@/lib/format/date-time";
import { ChatPanelButton } from "@/modules/chat";
import { allowedDecisionKinds, defaultHorizonsForHeldOperations } from "@/modules/decisions";
import { DecisionBar } from "@/modules/decisions/client";
import {
  getMyHeldOperation,
  getMyOperationSummary,
  HeldOperationNotFoundError,
  RollChainHistory,
  t,
  type HeldOperation,
} from "@/modules/portfolio";
import { PaperMarker, RetroactiveMarker } from "@/modules/portfolio/client";
import { PageHeader, t as shellStrings } from "@/modules/shell";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.portfolio}` };

// Open and not pending settlement, the only operations the chat and a decision take.
async function heldOperation(id: string): Promise<HeldOperation | null> {
  try {
    return await getMyHeldOperation(id);
  } catch (error) {
    if (error instanceof HeldOperationNotFoundError) return null;
    throw error;
  }
}

async function AskAboutOperation({ operation }: { operation: HeldOperation }) {
  const horizons = await defaultHorizonsForHeldOperations(getDb(), [operation]);
  return (
    <ChatPanelButton
      subject={{ kind: "held_operation", ticker: operation.underlying, id: operation.id }}
      decision={
        <DecisionBar
          key={operation.id}
          originKind="held_operation"
          targetId={operation.id}
          allowedKinds={allowedDecisionKinds({ kind: "held_operation" })}
          defaultHorizon={horizons.get(operation.id) ?? null}
          defaultInstrument={operation.underlying}
        />
      }
      label={formatSessionDate(operation.openedAt)}
    />
  );
}

export default async function OperationPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser();
  const { id } = await params;
  const operation = await getMyOperationSummary(id);
  if (!operation) {
    notFound();
  }

  const held = operation.status === "open" ? await heldOperation(id) : null;

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PageHeader
        overline={shellStrings.destinations.portfolio}
        headline={
          <>
            <span className="font-mono uppercase">{operation.underlying}</span>{" "}
            <span className="text-muted-foreground text-[15px]">
              {t.dashboard.operations.statuses[operation.status]}
            </span>
            {operation.portfolio.kind === "paper" && (
              <>
                {" "}
                <PaperMarker />
              </>
            )}
            {operation.backdated && (
              <>
                {" "}
                <RetroactiveMarker />
              </>
            )}
          </>
        }
        actions={held ? <AskAboutOperation operation={held} /> : undefined}
      />
      <RollChainHistory operationId={id} />
    </div>
  );
}
