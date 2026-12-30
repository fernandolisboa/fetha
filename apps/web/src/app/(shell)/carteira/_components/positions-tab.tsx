import {
  curveRevision,
  isEmptyPortfolio,
  PortfolioDashboard,
  PortfolioSummary,
  RollAgendaPanel,
  t,
  type PortfolioReadModel,
} from "@/modules/portfolio";
import { EmptyPortfolioActions, EquityCurvePanel } from "@/modules/portfolio/client";
import { EmptyState, Panel } from "@/modules/shell";

import type { bookingContext } from "./booking-context";
import { ContemplatedPanel } from "./contemplated-panel";
import { heldOperationSlots } from "./held-operation-slots";

function emptyCopy(model: PortfolioReadModel) {
  const copy = t.dashboard.emptyState;
  if (model.portfolio.kind === "real") {
    return { title: copy.realTitle, sentence: copy.realSentence };
  }
  return model.portfolio.archivedAt === null
    ? { title: copy.paperTitle, sentence: copy.paperSentence }
    : { title: copy.archivedTitle, sentence: copy.archivedSentence };
}

export async function PositionsTab({
  model,
  booking,
  paperPortfolios,
}: {
  model: PortfolioReadModel;
  booking: Awaited<ReturnType<typeof bookingContext>>;
  paperPortfolios: { id: string; name: string }[];
}) {
  if (isEmptyPortfolio(model)) {
    return (
      <>
        <Panel>
          <EmptyState {...emptyCopy(model)}>
            <EmptyPortfolioActions />
          </EmptyState>
        </Panel>
        <ContemplatedPanel paperPortfolios={paperPortfolios} />
      </>
    );
  }

  const slots = await heldOperationSlots(model, { compactChat: true });
  const paper = model.portfolio.kind === "paper";

  return (
    <>
      <PortfolioSummary model={model} />
      {paper && (
        <EquityCurvePanel
          portfolioId={model.portfolio.id}
          revision={curveRevision(
            model.portfolio.startingCashCentavos,
            model.operations.map((row) => row.operation),
            model.fills,
          )}
        />
      )}
      <PortfolioDashboard
        model={model}
        decisionSlot={slots.decision}
        analysisSlot={slots.analysis}
        chatSlot={slots.chat}
        today={booking.today}
        rollSessionDefault={booking.rollSessionDefault}
        paperSession={booking.paperSession}
        agendaSlot={
          !model.portfolio.archivedAt && (
            <RollAgendaPanel portfolioId={paper ? model.portfolio.id : null} hideWhenEmpty />
          )
        }
        contemplatedSlot={<ContemplatedPanel paperPortfolios={paperPortfolios} />}
      />
    </>
  );
}
