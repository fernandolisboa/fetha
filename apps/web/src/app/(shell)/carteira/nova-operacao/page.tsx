import type { Metadata } from "next";
import { tickerSchema } from "@fetha/contracts";

import { requirePageUser } from "@/modules/auth";
import { ChatPanelButton, getMyChatStructureLot } from "@/modules/chat";
import { getMyResearchIdeaLot } from "@/modules/decisions";
import { EmptyState, PageHeader, t as shellStrings } from "@/modules/shell";
import { getDb } from "@/db/client";
import {
  backdatedSessionBounds,
  builderSeriesLot,
  getCurrentRiskProfile,
  getMyPortfolios,
  paperEntryWindow,
  t,
} from "@/modules/portfolio";
import { OperationBuilderForm } from "@/modules/portfolio/client";
import { isMarketIndex } from "@/modules/market-data";
import {
  getSuggestion,
  recipeLotFor,
  SuggestionNotFoundError,
  t as radarStrings,
} from "@/modules/radar";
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
    receita?: string | string[];
    serie?: string | string[];
  }>;
}) {
  const user = await requirePageUser();
  const { ticker: rawTicker, sugestao, pesquisa, conversa, receita, serie } = await searchParams;
  const typedTicker = tickerSchema.safeParse(
    typeof rawTicker === "string" ? rawTicker.toUpperCase() : undefined,
  );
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
  const recipeLot =
    !suggestion &&
    !ideaLot &&
    !chatLot &&
    typeof receita === "string" &&
    typedTicker.success &&
    !isMarketIndex(typedTicker.data)
      ? await recipeLotFor(getDb(), user.email, typedTicker.data, receita)
      : null;
  const seriesLot =
    !suggestion && !ideaLot && !chatLot && !recipeLot
      ? await builderSeriesLot(getDb(), {
          serie,
          ticker: typedTicker.success ? typedTicker.data : undefined,
        })
      : null;
  const ticker = tickerSchema.safeParse(
    suggestion?.underlying ??
      ideaLot?.underlying ??
      chatLot?.underlying ??
      seriesLot?.underlying ??
      (typedTicker.success ? typedTicker.data : undefined),
  );

  if (structures.length === 0) {
    return <EmptyState sentence={shellStrings.emptyStates.portfolio.sentence} />;
  }

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PageHeader overline={t.builder.overline} headline={t.builder.title} />
      {recipeLot && !recipeLot.legs && (
        <p className="text-[13px] text-pretty" style={{ color: "var(--warning)" }}>
          {radarStrings.assetOperations.lotUnavailable}
        </p>
      )}
      <OperationBuilderForm
        ChatButton={ChatPanelButton}
        refillKey={typeof conversa === "string" ? conversa : null}
        structures={structures}
        hasRiskProfile={riskProfile !== null}
        initialUnderlying={ticker.success ? ticker.data : ""}
        initialStructureId={
          suggestion?.structure.id ??
          ideaLot?.structureId ??
          chatLot?.structureId ??
          recipeLot?.structureId ??
          seriesLot?.structureId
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
        initialLegs={(
          suggestion?.entryLegs ??
          ideaLot?.legs ??
          chatLot?.legs ??
          recipeLot?.legs ??
          seriesLot?.legs ??
          undefined
        )?.map(({ role, side, ticker: leg, quantity }) => ({
          role,
          side,
          ticker: leg,
          quantity,
        }))}
      />
    </div>
  );
}
