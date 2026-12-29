import type { AssetOperations } from "./asset-operations";

export function operationsForRecipes(
  operations: AssetOperations,
  recipeIds: ReadonlySet<string> | null,
): AssetOperations {
  if (!recipeIds) return operations;
  const keep = <T extends { recipeId: string }>(entries: T[]) =>
    entries.filter((entry) => recipeIds.has(entry.recipeId));
  const holding = keep(operations.holding);
  const heldButOut = keep(operations.heldButOut);
  const notHolding = keep(operations.notHolding);
  const notEvaluable = keep(operations.notEvaluable);
  return {
    ...operations,
    recipesInBook: recipeIds.size,
    recipesChecked: holding.length + heldButOut.length + notHolding.length + notEvaluable.length,
    holding,
    heldButOut,
    notHolding,
    notEvaluable,
  };
}
