import { unstable_rethrow } from "next/navigation";

import { safeDbErrorMessage } from "@/db/pg-error";

import { buildPlanAction, type BuildPlanActionInput, type BuildPlanOutcome } from "./actions";

// Thrown during a background refresh, a failed build would reach the route's error boundary and
// unmount a plan the user is editing; as an outcome, `PlanScreen` keeps the plan.
export async function buildPlanForPage(input: BuildPlanActionInput): Promise<BuildPlanOutcome> {
  try {
    return await buildPlanAction(input);
  } catch (error) {
    unstable_rethrow(error);
    console.error("plan build failed", safeDbErrorMessage(error));
    return { status: "error", error: "unavailable" };
  }
}
