import { z } from "zod";
import { indicatorSpecSchema, type IndicatorSpec } from "./indicator-spec";
import { decimalStringSchema, type DecimalString } from "./scalars";

export const priceFields = ["open", "high", "low", "close", "tradedQuantity"] as const;
export const comparators = [">", ">=", "<", "<=", "==", "!="] as const;
export const conditionKinds = ["compare", "and", "or", "not"] as const;

export type Operand =
  | { kind: "indicator"; indicator: IndicatorSpec }
  | { kind: "price"; field: (typeof priceFields)[number] }
  | { kind: "constant"; value: DecimalString };

export const operandSchema: z.ZodType<Operand> = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("indicator"), indicator: indicatorSpecSchema }),
  z.strictObject({ kind: z.literal("price"), field: z.enum(priceFields) }),
  z.strictObject({ kind: z.literal("constant"), value: decimalStringSchema }),
]);

// Written by hand because Zod cannot infer a recursive schema: z.lazy needs the type first.
export type Condition =
  | { kind: "compare"; left: Operand; comparator: (typeof comparators)[number]; right: Operand }
  | { kind: "and"; conditions: [Condition, ...Condition[]] }
  | { kind: "or"; conditions: [Condition, ...Condition[]] }
  | { kind: "not"; condition: Condition };

const rawConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("compare"),
      left: operandSchema,
      comparator: z.enum(comparators),
      right: operandSchema,
    }),
    z.strictObject({
      kind: z.literal("and"),
      conditions: z.tuple([rawConditionSchema], rawConditionSchema),
    }),
    z.strictObject({
      kind: z.literal("or"),
      conditions: z.tuple([rawConditionSchema], rawConditionSchema),
    }),
    z.strictObject({ kind: z.literal("not"), condition: rawConditionSchema }),
  ]),
);

// A strategy is data, never code (docs/adr/0008): an unbounded condition
// tree is still data, but a hostile or accidental deeply-nested one is a
// resource-exhaustion surface for every consumer that walks it (the
// editor, the engine, a future backtest). MAX_CONDITION_DEPTH caps it at
// the action edge.
export const MAX_CONDITION_DEPTH = 6;

export function conditionDepth(condition: Condition): number {
  if (condition.kind === "compare") {
    return 1;
  }
  if (condition.kind === "not") {
    return 1 + conditionDepth(condition.condition);
  }
  return 1 + condition.conditions.reduce((max, child) => Math.max(max, conditionDepth(child)), 0);
}

export function conditionIndicators(condition: Condition): IndicatorSpec[] {
  switch (condition.kind) {
    case "compare":
      return [condition.left, condition.right].flatMap((operand) =>
        operand.kind === "indicator" ? [operand.indicator] : [],
      );
    case "not":
      return conditionIndicators(condition.condition);
    case "and":
    case "or":
      return condition.conditions.flatMap(conditionIndicators);
  }
}

// Zod walks a condition recursively, so a `not` chain a few thousand levels deep overflows the
// stack inside the parse, before the depth refine below can refuse it. This iterative check
// runs first. A tree at MAX_CONDITION_DEPTH nests 13 levels of JSON (an `and` or `or` is an
// object and an array, a compare reaches its indicator in three), so 32 never refuses a valid
// condition and stays far from the stack.
export const MAX_CONDITION_NESTING = 32;

function exceedsNesting(value: unknown, maxNesting: number): boolean {
  const pending: { value: unknown; level: number }[] = [{ value, level: 1 }];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    if (typeof next.value !== "object" || next.value === null) continue;
    if (next.level > maxNesting) return true;
    for (const child of Object.values(next.value)) {
      pending.push({ value: child, level: next.level + 1 });
    }
  }
  return false;
}

// The engine evaluates every node at every bar of a run, so the breadth of a strategy's
// conditions, not only their depth, decides what a run costs. The forex strategy document
// (#414) caps its conditions at the same 200.
export const MAX_CONDITION_NODES = 200;

// Iterative, and stops once over the cap.
export function exceedsConditionNodes(conditions: readonly Condition[], maxNodes: number): boolean {
  const pending = [...conditions];
  let count = 0;
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    count += 1;
    if (count > maxNodes) return true;
    switch (node.kind) {
      case "compare":
        break;
      case "not":
        pending.push(node.condition);
        break;
      case "and":
      case "or":
        for (const child of node.conditions) pending.push(child);
    }
  }
  return false;
}

export function conditionDecimals(condition: Condition): DecimalString[] {
  switch (condition.kind) {
    case "compare":
      return [condition.left, condition.right].flatMap(operandDecimals);
    case "not":
      return conditionDecimals(condition.condition);
    case "and":
    case "or":
      return condition.conditions.flatMap(conditionDecimals);
  }
}

function operandDecimals(operand: Operand): DecimalString[] {
  switch (operand.kind) {
    case "constant":
      return [operand.value];
    case "indicator":
      return "deviations" in operand.indicator ? [operand.indicator.deviations] : [];
    case "price":
      return [];
  }
}

export const conditionSchema: z.ZodType<Condition> = z
  .unknown()
  .refine((value) => !exceedsNesting(value, MAX_CONDITION_NESTING), {
    message: `condition must nest at most ${String(MAX_CONDITION_NESTING)} levels of JSON`,
    // Without it the refines of whatever holds this condition still run, on the unparsed tree.
    abort: true,
  })
  .pipe(rawConditionSchema)
  .refine((condition) => conditionDepth(condition) <= MAX_CONDITION_DEPTH, {
    message: `condition tree must be at most ${String(MAX_CONDITION_DEPTH)} levels deep`,
  });
