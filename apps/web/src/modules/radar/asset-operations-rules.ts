import type { Condition, legRoles } from "@fetha/contracts";

import type { DropReason } from "./research-rules";

export type OperationKind = "held_stock" | "single_option" | "structure";

export function operationKind(legs: readonly { role: (typeof legRoles)[number] }[]): OperationKind {
  if (legs.some((leg) => leg.role === "stock")) return "held_stock";
  return legs.length === 1 ? "single_option" : "structure";
}

export function entryParts(entry: Condition): Condition[] {
  return entry.kind === "and" ? entry.conditions : [entry];
}

export type HeldOutReason = Exclude<DropReason, "not_evaluable">;

export type HeldPlacement = { group: "holding" } | { group: "heldButOut"; reason: HeldOutReason };

// A recipe whose rule held is never silently missing: it is a card, or it is named with what
// kept it out.
export function placeHeldRecipe(
  assessment: { kind: "idea" } | { kind: "drop"; reason: DropReason } | null,
): HeldPlacement {
  if (assessment === null) return { group: "heldButOut", reason: "unpriced" };
  if (assessment.kind === "idea") return { group: "holding" };
  return {
    group: "heldButOut",
    reason: assessment.reason === "not_evaluable" ? "unpriced" : assessment.reason,
  };
}
