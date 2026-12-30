"use client";

import { useState } from "react";
import { tickerSchema } from "@fetha/contracts";

import type { OperationChatButton } from "@/components/operation-chat-button";
import { PageHeader } from "@/modules/shell/client";

import type { BuildPlanActionInput, BuildPlanOutcome, PlanOk } from "../actions";
import { t } from "../strings";
import { PlanAdjuster } from "./plan-adjuster";
import { PlanRefusal } from "./plan-refusal";

function askedUnderlying(input: BuildPlanActionInput): string {
  const asked = tickerSchema.safeParse(input.kind === "view" ? input.underlying : undefined);
  return asked.success ? asked.data : t.screen.newPlan;
}

// A background refresh (`ShellRefresher`) rebuilds `outcome` under a plan the user may be
// editing, so this keeps the first plan built and hands later outcomes to `PlanAdjuster`, which
// never replaces the plan on its own. The page keys it by `input`.
export function PlanScreen({
  input,
  outcome,
  ChatButton,
}: {
  input: BuildPlanActionInput;
  outcome: BuildPlanOutcome;
  ChatButton?: OperationChatButton;
}) {
  const [opened, setOpened] = useState<PlanOk | null>(null);
  const plan = opened ?? (outcome.status === "ok" ? outcome : null);
  if (plan !== opened) setOpened(plan);

  return (
    <>
      <PageHeader
        overline={
          plan
            ? plan.plan.underlying
            : ((outcome.status === "error" ? outcome.underlying : undefined) ??
              askedUnderlying(input))
        }
        headline={t.screen.title}
      />
      {plan ? (
        <PlanAdjuster opened={plan} latest={outcome} input={input} ChatButton={ChatButton} />
      ) : (
        outcome.status === "error" && <PlanRefusal input={input} outcome={outcome} />
      )}
    </>
  );
}
