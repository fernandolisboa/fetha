import type { PlanRules, SessionDate } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { nthSessionBefore } from "@/modules/market-data";
import { recipeById } from "@/modules/strategies";

import {
  DEFAULT_ROLL_SESSIONS_BEFORE_EXPIRY,
  resolveExitRules,
  resolveRollRule,
} from "./exit-rules";

// The exit and roll rules a recipe gives an operation that nobody saved yet (ADR-0097 section 1).
export async function planRulesFor(
  recipeId: string,
  expiry: SessionDate | null,
): Promise<Pick<PlanRules, "exitRules" | "roll"> | null> {
  const recipe = recipeById(recipeId);
  if (!recipe) return null;
  const { exit, structureId } = recipe.definition;
  const days = new Set([
    ...exit.flatMap((rule) => (rule.kind === "days_before_expiry" ? [rule.businessDays] : [])),
    DEFAULT_ROLL_SESSIONS_BEFORE_EXPIRY,
  ]);
  const sessions = new Map<number, SessionDate | null>();
  for (const businessDays of days) {
    sessions.set(
      businessDays,
      !expiry || businessDays === 0
        ? expiry
        : ((await nthSessionBefore(getDb(), expiry, businessDays))?.date ?? null),
    );
  }
  const sessionsBeforeExpiry = (businessDays: number) => sessions.get(businessDays) ?? null;
  return {
    exitRules: resolveExitRules(exit, sessionsBeforeExpiry),
    roll: resolveRollRule(structureId, exit, sessionsBeforeExpiry),
  };
}
