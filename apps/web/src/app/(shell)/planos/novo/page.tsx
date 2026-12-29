import type { Metadata } from "next";

import { requirePageUser } from "@/modules/auth";
import { ChatPanelButton } from "@/modules/chat";
import {
  buildPlanAction,
  PlanScreen,
  planViewSchema,
  t,
  type BuildPlanActionInput,
} from "@/modules/plans";
import { EmptyState, PageHeader, t as shellStrings } from "@/modules/shell";
import { ErrorNotice } from "@/components/error-notice";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.watchlist}` };

function inputFrom(
  searchParams: Record<string, string | string[] | undefined>,
): BuildPlanActionInput | null {
  const suggestionId = searchParams.sugestao;
  if (typeof suggestionId === "string" && suggestionId.length > 0) {
    return { kind: "suggestion", suggestionId };
  }
  const ticker = searchParams.ticker;
  const view = planViewSchema.safeParse(searchParams.view);
  if (typeof ticker === "string" && ticker.length > 0 && view.success) {
    return { kind: "view", underlying: ticker, view: view.data };
  }
  return null;
}

export default async function NewPlanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageUser();
  const input = inputFrom(await searchParams);
  if (!input) {
    const { title, sentence, action } = shellStrings.emptyStates.planStart;
    return (
      <div className="flex flex-col gap-6 px-5 py-8">
        <PageHeader overline={t.screen.title} headline={t.screen.title} />
        <EmptyState
          title={title}
          sentence={sentence}
          action={{ label: action, href: "/?aba=radar" }}
        />
      </div>
    );
  }

  const outcome = await buildPlanAction(input);

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PageHeader
        overline={
          input.kind === "view"
            ? t.screen.overline.replace("{ticker}", input.underlying)
            : t.screen.title
        }
        headline={t.screen.title}
      />
      {outcome.status === "ok" ? (
        <PlanScreen
          outcome={outcome}
          riskLimitCentavos={outcome.riskLimitCentavos}
          input={input}
          ChatButton={ChatPanelButton}
        />
      ) : (
        <ErrorNotice>{t.screen.errors[outcome.error]}</ErrorNotice>
      )}
    </div>
  );
}
