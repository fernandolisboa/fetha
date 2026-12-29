import type { IndicatorSpec } from "@fetha/contracts";
import type { EngineErrorCode, EvaluationReason } from "@fetha/engine";

export type UncheckedReason =
  | EvaluationReason
  | `engine_error:${EngineErrorCode}`
  | "unresolved_recipe"
  | `missing:${IndicatorSpec["kind"]}`;

// One recipe on one underlying.
export interface UncheckedRecipe {
  recipeId: string;
  reasons: readonly UncheckedReason[];
}

export interface UncheckedCount {
  reason: UncheckedReason;
  recipes: number;
  // Recipe and underlying pairs; a pair with two reasons counts under both.
  checks: number;
}

export function countUnchecked(unchecked: readonly UncheckedRecipe[]): UncheckedCount[] {
  const byReason = new Map<UncheckedReason, { recipes: Set<string>; checks: number }>();
  for (const { recipeId, reasons } of unchecked) {
    for (const reason of reasons) {
      const count = byReason.get(reason) ?? { recipes: new Set<string>(), checks: 0 };
      count.recipes.add(recipeId);
      count.checks += 1;
      byReason.set(reason, count);
    }
  }
  return [...byReason]
    .map(([reason, { recipes, checks }]) => ({ reason, recipes: recipes.size, checks }))
    .sort((a, b) => b.checks - a.checks || a.reason.localeCompare(b.reason));
}
