import type { Condition, Operand } from "@fetha/contracts";

import { isEditorIndicator } from "./editor-indicators";

export type CompareCondition = Extract<Condition, { kind: "compare" }>;

export function compareConditionsToEntry(conditions: CompareCondition[]): Condition {
  const [first, ...rest] = conditions;
  if (!first) {
    throw new Error("at least one condition is required");
  }
  if (rest.length === 0) {
    return first;
  }
  return { kind: "and", conditions: [first, ...rest] };
}

function isDrawableOperand(operand: Operand): boolean {
  return operand.kind !== "indicator" || isEditorIndicator(operand.indicator);
}

function isDrawableCompare(condition: Condition): condition is CompareCondition {
  return (
    condition.kind === "compare" &&
    isDrawableOperand(condition.left) &&
    isDrawableOperand(condition.right)
  );
}

export type EditableEntry =
  { editable: true; conditions: CompareCondition[] } | { editable: false; original: Condition };

// A condition entry that is not a compare or a flat AND-of-compares (an
// `or`, a `not`, a nested `and`), or one that reads an indicator the editor
// does not offer (the Donchian, Bollinger and ADX kinds), still round-trips through the contracts
// schema, but this editor cannot render it as rows. `toEditableEntry` /
// `fromEditableEntry` keep that subtree byte-for-byte instead of silently
// replacing it with `fallback` and writing the replacement back on save
// (the bug this type exists to make impossible: see the editor's read-only
// notice for the `editable: false` case).
export function toEditableEntry(entry: Condition): EditableEntry {
  if (isDrawableCompare(entry)) {
    return { editable: true, conditions: [entry] };
  }
  if (entry.kind === "and" && entry.conditions.every(isDrawableCompare)) {
    return { editable: true, conditions: entry.conditions };
  }
  return { editable: false, original: entry };
}

export function fromEditableEntry(entry: EditableEntry): Condition {
  return entry.editable ? compareConditionsToEntry(entry.conditions) : entry.original;
}

export type EditableExitCondition =
  { editable: true; condition: CompareCondition } | { editable: false; original: Condition };

// A `condition` exit rule renders a single compare row, never a list: a flat
// AND of two or more compares (or an `or`/`not`/nested `and`) still
// round-trips through the schema but is not editable here, so it is kept
// byte-for-byte as a read-only original instead of being truncated to its
// first compare and silently rewritten on save (docs/adr/0008).
export function toEditableExitCondition(condition: Condition): EditableExitCondition {
  return isDrawableCompare(condition)
    ? { editable: true, condition }
    : { editable: false, original: condition };
}

export function fromEditableExitCondition(entry: EditableExitCondition): Condition {
  return entry.editable ? entry.condition : entry.original;
}
