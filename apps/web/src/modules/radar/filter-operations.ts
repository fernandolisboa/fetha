import type { AssetOperations } from "./asset-operations";

export type ShownOperations = AssetOperations & {
  // Present when the answer was narrowed to one expectation: how many of the recipes left out
  // hold, so the screen never hides them silently.
  hiddenHolding?: number;
};

export function operationsForRecipes(
  operations: AssetOperations,
  recipeIds: ReadonlySet<string>,
): ShownOperations {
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
    hiddenHolding:
      operations.holding.length + operations.heldButOut.length - holding.length - heldButOut.length,
  };
}
