import { describe, expect, it } from "vitest";
import type { Condition } from "@fetha/contracts";

import { recipeById } from "@/modules/strategies";

import { entryParts, operationKind, placeHeldRecipe } from "./asset-operations-rules";

describe("operationKind", () => {
  it("calls anything with a stock leg one that needs the shares", () => {
    expect(operationKind([{ role: "stock" }, { role: "call" }])).toBe("held_stock");
  });

  it("calls exactly one option leg a single option", () => {
    expect(operationKind([{ role: "put" }])).toBe("single_option");
  });

  it("calls several option legs a structure", () => {
    expect(operationKind([{ role: "call" }, { role: "call" }])).toBe("structure");
  });
});

describe("entryParts", () => {
  it("gives a top-level and's children as the parts", () => {
    const entry = recipeById("bull-call-spread-low-iv")?.definition.entry;
    if (entry?.kind !== "and") throw new Error("expected an and");

    expect(entryParts(entry)).toEqual(entry.conditions);
    expect(entryParts(entry)).toHaveLength(3);
  });

  it("keeps any other condition as one part, nested ones included", () => {
    const compare = recipeById("long-straddle-low-iv")?.definition.entry;
    if (!compare) throw new Error("expected a recipe");
    const either: Condition = { kind: "or", conditions: [compare, compare] };

    expect(entryParts(compare)).toEqual([compare]);
    expect(entryParts(either)).toEqual([either]);
    expect(entryParts({ kind: "and", conditions: [either, compare] })).toEqual([either, compare]);
  });
});

describe("placeHeldRecipe", () => {
  it("shows a priced lot that nothing drops as holding", () => {
    expect(placeHeldRecipe({ kind: "idea" })).toEqual({ group: "holding" });
  });

  it("names why a held recipe was left out: no price, too near expiry or above the capital", () => {
    expect(placeHeldRecipe(null)).toEqual({ group: "heldButOut", reason: "unpriced" });
    expect(placeHeldRecipe({ kind: "drop", reason: "expires_too_soon" })).toEqual({
      group: "heldButOut",
      reason: "expires_too_soon",
    });
    expect(placeHeldRecipe({ kind: "drop", reason: "exceeds_capital" })).toEqual({
      group: "heldButOut",
      reason: "exceeds_capital",
    });
  });
});
