import type { OperationChatButton } from "@/components/operation-chat-button";
import { lessonHrefForStructure } from "@/modules/learning";
import { StructureLessonLink } from "@/modules/learning/client";
import { catalog } from "@/modules/strategies";

import type { BuildPlanActionInput, BuildPlanOutcome } from "../actions";
import { PlanAdjuster } from "./plan-adjuster";

// The plan screen (ticket #379): the summary, placed by `PlanAdjuster` under its risk notice,
// then everything drag-to-adjust (ticket #380) made editable — numbers, payoff chart, orders,
// rules and the save button — which starts from exactly this plan and lets the user move a
// handle before saving.
export function PlanScreen({
  outcome,
  riskLimitCentavos,
  input,
  ChatButton,
}: {
  outcome: Extract<BuildPlanOutcome, { status: "ok" }>;
  riskLimitCentavos: number;
  input: BuildPlanActionInput;
  ChatButton?: OperationChatButton;
}) {
  const lessonHref = lessonHrefForStructure(outcome.plan.structureId);
  const structureName =
    catalog.find((entry) => entry.structure.id === outcome.plan.structureId)?.structure.name ??
    outcome.plan.structureId;
  return (
    <PlanAdjuster
      outcome={outcome}
      riskLimitCentavos={riskLimitCentavos}
      input={input}
      ChatButton={ChatButton}
    >
      <div className="flex flex-col gap-2">
        <p className="text-[15px] text-pretty">{outcome.plan.summary}</p>
        <StructureLessonLink href={lessonHref} name={structureName} />
      </div>
    </PlanAdjuster>
  );
}
