import type { Metadata } from "next";

import { requirePageUser } from "@/modules/auth";
import { ChatPanelButton } from "@/modules/chat";
import {
  buildPlanForPage,
  PlanScreen,
  PlanViewQuestion,
  planViewSchema,
  t,
  type BuildPlanActionInput,
} from "@/modules/plans";
import { PageHeader, Panel } from "@/modules/shell";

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

export default async function NewPlanPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePageUser();
  const params = await searchParams;
  const input = inputFrom(params);

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      {input ? (
        <PlanScreen
          key={JSON.stringify(input)}
          input={input}
          outcome={await buildPlanForPage(input)}
          ChatButton={ChatPanelButton}
        />
      ) : (
        <>
          <PageHeader overline={t.screen.newPlan} headline={t.screen.title} />
          <Panel className="max-w-[40rem]">
            <PlanViewQuestion
              initialTicker={typeof params.ticker === "string" ? params.ticker : ""}
              initialView={null}
            />
          </Panel>
        </>
      )}
    </div>
  );
}
