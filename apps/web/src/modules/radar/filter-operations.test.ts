import { sessionDateSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import type { AssetOperation, AssetOperations, RecipeOut } from "./asset-operations";
import { operationsForRecipes } from "./filter-operations";

const out = (recipeId: string): RecipeOut => ({
  recipeId,
  name: recipeId,
  kind: "single_option",
  legCount: 1,
  conditions: [],
  figures: null,
});

const operations: AssetOperations = {
  close: sessionDateSchema.parse("2026-10-23"),
  registryBehindSince: null,
  options: { label: "liquid", tradedSeries: 30 },
  recipesInBook: 12,
  recipesChecked: 5,
  holding: [{ recipeId: "a" } as AssetOperation, { recipeId: "b" } as AssetOperation],
  heldButOut: [{ recipeId: "c", name: "c", reason: "unpriced" }],
  notHolding: [out("d")],
  notEvaluable: [out("e")],
  usingDefaultProfile: false,
  timedOut: true,
};

describe("operationsForRecipes", () => {
  it("counts only the recipes of the chosen set, never the whole book", () => {
    const filtered = operationsForRecipes(operations, new Set(["a", "c", "e", "f"]));

    expect(filtered.recipesInBook).toBe(4);
    expect(filtered.recipesChecked).toBe(3);
    expect(filtered.holding.map((entry) => entry.recipeId)).toEqual(["a"]);
    expect(filtered.heldButOut).toHaveLength(1);
    expect(filtered.notHolding).toEqual([]);
    expect(filtered.notEvaluable).toHaveLength(1);
    expect(filtered.timedOut).toBe(true);
  });

  it("counts the recipes that hold outside the chosen set, set up or left out", () => {
    expect(operationsForRecipes(operations, new Set(["a", "d"])).hiddenHolding).toBe(2);
    expect(operationsForRecipes(operations, new Set(["a", "b", "c"])).hiddenHolding).toBe(0);
  });
});
