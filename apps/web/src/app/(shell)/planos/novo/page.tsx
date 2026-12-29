import type { Metadata } from "next";
import { tickerSchema } from "@fetha/contracts";

import { requirePageUser } from "@/modules/auth";
import { ChatPanelButton } from "@/modules/chat";
import {
  buildPlanAction,
  PlanScreen,
  PlanViewQuestion,
  planViewSchema,
  t,
  type BuildPlanActionInput,
  type BuildPlanOutcome,
} from "@/modules/plans";
import { PageHeader, Panel } from "@/modules/shell";
import { ErrorNotice } from "@/components/error-notice";

export const metadata: Metadata = { title: `Fetha · ${t.screen.title}` };

type SearchParams = Record<string, string | string[] | undefined>;

function inputFrom(searchParams: SearchParams): BuildPlanActionInput | null {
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

function overlineFor(input: BuildPlanActionInput | null, outcome: BuildPlanOutcome | null): string {
  if (outcome?.status === "ok") return outcome.plan.underlying;
  const asked = tickerSchema.safeParse(input?.kind === "view" ? input.underlying : undefined);
  return asked.success ? asked.data : t.screen.newPlan;
}

export default async function NewPlanPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePageUser();
  const params = await searchParams;
  const input = inputFrom(params);
  const outcome = input ? await buildPlanAction(input) : null;

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PageHeader overline={overlineFor(input, outcome)} headline={t.screen.title} />
      {input && outcome?.status === "ok" ? (
        <PlanScreen
          outcome={outcome}
          riskLimitCentavos={outcome.riskLimitCentavos}
          input={input}
          ChatButton={ChatPanelButton}
        />
      ) : (
        <>
          {outcome?.status === "error" && (
            <ErrorNotice>{t.screen.errors[outcome.error]}</ErrorNotice>
          )}
          {input?.kind !== "suggestion" && (
            <Panel className="max-w-[40rem]">
              <PlanViewQuestion
                initialTicker={typeof params.ticker === "string" ? params.ticker : ""}
                initialView={input?.kind === "view" ? input.view : null}
              />
            </Panel>
          )}
        </>
      )}
    </div>
  );
}
