import type { Metadata } from "next";
import { tickerSchema } from "@fetha/contracts";

import { requireUser } from "@/modules/auth";
import { ChatPanelButton, getMyChatStructureLot } from "@/modules/chat";
import { getMyResearchIdeaLot } from "@/modules/decisions";
import { EmptyState, PageHeader, t as shellStrings } from "@/modules/shell";
import { getDb } from "@/db/client";
import {
  backdatedSessionBounds,
  getCurrentRiskProfile,
  getMyPortfolios,
  paperEntryWindow,
  t,
} from "@/modules/portfolio";
import { OperationBuilderForm } from "@/modules/portfolio/client";
import { getSuggestion, SuggestionNotFoundError } from "@/modules/radar";
import { getStructures } from "@/modules/strategies";

export const metadata: Metadata = { title: `Fetha · ${t.builder.title}` };

export default async function NewOperationPage({
  searchParams,
}: {
  searchParams: Promise<{
    ticker?: string | string[];
    sugestao?: string | string[];
    pesquisa?: string | string[];
    conversa?: string | string[];
  }>;
}) {
  await requireUser();
  const { ticker: rawTicker, sugestao, pesquisa, conversa } = await searchParams;
  const [structures, riskProfile, suggestion, ideaLot, chatLot, portfolios, entryWindow] =
    await Promise.all([
      getStructures(),
      getCurrentRiskProfile(),
      typeof sugestao === "string"
        ? getSuggestion(sugestao).catch((error: unknown) => {
            if (error instanceof SuggestionNotFoundError) return null;
            throw error;
          })
        : null,
      typeof pesquisa === "string" ? getMyResearchIdeaLot(pesquisa) : null,
      typeof conversa === "string" ? getMyChatStructureLot(conversa) : null,
      getMyPortfolios(),
      paperEntryWindow(getDb()),
    ]);
  const bounds = entryWindow ? await backdatedSessionBounds(getDb(), entryWindow) : null;
  const ticker = tickerSchema.safeParse(
    suggestion?.underlying ??
      ideaLot?.underlying ??
      chatLot?.underlying ??
      (typeof rawTicker === "string" ? rawTicker.toUpperCase() : undefined),
  );

  if (structures.length === 0) {
    return <EmptyState sentence={shellStrings.emptyStates.portfolio.sentence} />;
  }

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PageHeader overline={t.builder.overline} headline={t.builder.title} />
      <OperationBuilderForm
        ChatButton={ChatPanelButton}
        refillKey={typeof conversa === "string" ? conversa : null}
        structures={structures}
        hasRiskProfile={riskProfile !== null}
        initialUnderlying={ticker.success ? ticker.data : ""}
        initialStructureId={
          suggestion?.structure.id ?? ideaLot?.structureId ?? chatLot?.structureId
        }
        backdated={
          bounds
            ? {
                bounds,
                paperPortfolios: portfolios
                  .filter((option) => option.kind === "paper" && !option.archivedAt)
                  .map(({ id, name }) => ({ id, name })),
              }
            : null
        }
        initialLegs={(suggestion?.entryLegs ?? ideaLot?.legs ?? chatLot?.legs)?.map(
          ({ role, side, ticker: leg, quantity }) => ({
            role,
            side,
            ticker: leg,
            quantity,
          }),
        )}
      />
    </div>
  );
}
