"use server";

import { revalidatePath } from "next/cache";
import { tickerSchema } from "@fetha/contracts";

import {
  ContemplatedOperationNotFoundError,
  OperationsRepository,
  simulateIntoPaper,
  type SimulateResult,
} from "@/modules/portfolio";

import { PlanRulesRepository } from "./plan-rules-repository";

// "Simular" next to "Executei" (docs/adr/0085 "Simular"): the plan's own saved legs, never the
// client's, as paper fills in a paper portfolio. Unlike "Executei" it never links the plan to the
// operation it creates, so the plan can still be executed for real.
export async function simulatePlanAction(
  contemplatedOperationId: unknown,
  target: unknown,
): Promise<SimulateResult> {
  if (typeof contemplatedOperationId !== "string" || contemplatedOperationId.length > 64) {
    return { status: "error", error: "invalid_input" };
  }
  const result = await simulateIntoPaper(target, async (db, user) => {
    if (!(await new PlanRulesRepository(db, user).findByOperation(contemplatedOperationId))) {
      return null;
    }
    try {
      const operation = await new OperationsRepository(db, user).findMine(contemplatedOperationId);
      return { underlying: tickerSchema.parse(operation.underlying), legs: operation.legs };
    } catch (error) {
      if (error instanceof ContemplatedOperationNotFoundError) return null;
      throw error;
    }
  });
  if (result.status === "ok") revalidatePath("/carteira");
  return result;
}
