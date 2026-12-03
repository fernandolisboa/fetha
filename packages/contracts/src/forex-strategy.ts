import { z } from "zod";
import { conditionIndicators, conditionSchema, type Condition } from "./condition";
import { forexTimeframeSchema } from "./forex";
import {
  indicatorSpecSchema,
  isWithinIndicatorBounds,
  MAX_INDICATOR_LENGTH,
  type IndicatorSpec,
} from "./indicator-spec";
import { leftOpenUnitIntervalSchema, positiveDecimalSchema } from "./scalars";

// docs/adr/0089 section 1: a forex strategy is a second top-level document
// over the shared condition language, not a second DSL. It shares
// `Condition`, `Operand` and `IndicatorSpec` with the B3 `StrategyDefinition`
// and nothing else, so none of this file redefines them.

const forexAtrLevelSchema = z.strictObject({
  kind: z.literal("atr"),
  length: z.int().min(1),
  multiple: positiveDecimalSchema,
});
const forexPipsLevelSchema = z.strictObject({
  kind: z.literal("pips"),
  pips: positiveDecimalSchema,
});
const forexIndicatorLevelSchema = z.strictObject({
  kind: z.literal("indicator"),
  indicator: indicatorSpecSchema,
});

export const forexLevelSchema = z.discriminatedUnion("kind", [
  forexAtrLevelSchema,
  forexPipsLevelSchema,
  forexIndicatorLevelSchema,
]);
export type ForexLevel = z.infer<typeof forexLevelSchema>;

// docs/adr/0089 section 1: an `indicator` level reads a price-unit kind
// only; `rsi` and `adx` are 0-100 readings and `atr` is already its own
// level kind above, so none of the three can stand for a price.
const priceUnitIndicatorKinds = new Set<IndicatorSpec["kind"]>([
  "sma",
  "ema",
  "donchian_high",
  "donchian_low",
  "bollinger_upper",
  "bollinger_lower",
]);

export const forexExitRuleSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("stop"), level: forexLevelSchema }),
  z.strictObject({ kind: z.literal("target"), level: forexLevelSchema }),
  z.strictObject({ kind: z.literal("opposite_signal") }),
  z.strictObject({ kind: z.literal("time"), bars: z.int().min(1).max(500) }),
  z.strictObject({ kind: z.literal("condition"), condition: conditionSchema }),
]);
export type ForexExitRule = z.infer<typeof forexExitRuleSchema>;

// The array keeps the order it is written in: docs/adr/0089 section 1 says
// the order decides which market exit fires first, so nothing here sorts
// or otherwise reorders it.
export const forexSideRulesSchema = z.strictObject({
  entry: conditionSchema,
  exit: z.array(forexExitRuleSchema).max(10),
});
export type ForexSideRules = z.infer<typeof forexSideRulesSchema>;

function exitRuleIndicators(rule: ForexExitRule): IndicatorSpec[] {
  switch (rule.kind) {
    case "stop":
    case "target":
      return rule.level.kind === "indicator" ? [rule.level.indicator] : [];
    case "condition":
      return conditionIndicators(rule.condition);
    case "opposite_signal":
    case "time":
      return [];
  }
}

function sideIndicators(side: ForexSideRules): IndicatorSpec[] {
  return [...conditionIndicators(side.entry), ...side.exit.flatMap(exitRuleIndicators)];
}

function sideAtrLevelLengths(side: ForexSideRules): number[] {
  return side.exit.flatMap((rule) => {
    if ((rule.kind === "stop" || rule.kind === "target") && rule.level.kind === "atr") {
      return [rule.level.length];
    }
    return [];
  });
}

function conditionConstants(condition: Condition): string[] {
  switch (condition.kind) {
    case "compare":
      return [condition.left, condition.right].flatMap((operand) =>
        operand.kind === "constant" ? [operand.value] : [],
      );
    case "not":
      return conditionConstants(condition.condition);
    case "and":
    case "or":
      return condition.conditions.flatMap(conditionConstants);
  }
}

function sideConditions(side: ForexSideRules): Condition[] {
  return [
    side.entry,
    ...side.exit.flatMap((rule) => (rule.kind === "condition" ? [rule.condition] : [])),
  ];
}

function sideDecimals(side: ForexSideRules): string[] {
  const conditions = sideConditions(side);
  const levels = side.exit.flatMap((rule): string[] => {
    if (rule.kind !== "stop" && rule.kind !== "target") return [];
    switch (rule.level.kind) {
      case "pips":
        return [rule.level.pips];
      case "atr":
        return [rule.level.multiple];
      case "indicator":
        return [];
    }
  });
  const deviations = sideIndicators(side).flatMap((indicator) =>
    indicator.kind === "bollinger_upper" || indicator.kind === "bollinger_lower"
      ? [indicator.deviations]
      : [],
  );
  return [...conditions.flatMap(conditionConstants), ...levels, ...deviations];
}

function countExitKind(side: ForexSideRules, kind: ForexExitRule["kind"]): number {
  return side.exit.filter((rule) => rule.kind === kind).length;
}

function checkSideCoherence(
  side: ForexSideRules,
  sideName: "long" | "short",
  otherSidePresent: boolean,
  ctx: z.RefinementCtx,
): void {
  if (countExitKind(side, "stop") !== 1) {
    ctx.addIssue({
      code: "custom",
      path: [sideName, "exit"],
      message: `${sideName} requires exactly one stop`,
    });
  }
  for (const kind of ["target", "time", "opposite_signal"] as const) {
    if (countExitKind(side, kind) > 1) {
      ctx.addIssue({
        code: "custom",
        path: [sideName, "exit"],
        message: `${sideName} allows at most one ${kind} rule`,
      });
    }
  }
  if (countExitKind(side, "opposite_signal") > 0 && !otherSidePresent) {
    ctx.addIssue({
      code: "custom",
      path: [sideName, "exit"],
      message: `opposite_signal on ${sideName} requires the other side to be defined`,
    });
  }
  for (const [index, rule] of side.exit.entries()) {
    if (
      (rule.kind === "stop" || rule.kind === "target") &&
      rule.level.kind === "indicator" &&
      !priceUnitIndicatorKinds.has(rule.level.indicator.kind)
    ) {
      ctx.addIssue({
        code: "custom",
        path: [sideName, "exit", index, "level", "indicator"],
        message: "an indicator level must read a price-unit indicator",
      });
    }
  }
}

const forexStrategyBaseSchema = z.strictObject({
  instrument: z.literal("fx_pair"),
  name: z.string().min(1).max(120),
  timeframe: forexTimeframeSchema,
  long: forexSideRulesSchema.optional(),
  short: forexSideRulesSchema.optional(),
  sizing: z.strictObject({ kind: z.literal("fixed_risk"), fraction: leftOpenUnitIntervalSchema }),
});

export const forexStrategyDefinitionSchema = forexStrategyBaseSchema.superRefine(
  (definition, ctx) => {
    if (definition.long === undefined && definition.short === undefined) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "a forex strategy needs at least one of long or short",
      });
    }
    if (definition.long !== undefined) {
      checkSideCoherence(definition.long, "long", definition.short !== undefined, ctx);
    }
    if (definition.short !== undefined) {
      checkSideCoherence(definition.short, "short", definition.long !== undefined, ctx);
    }
    const indicators = [
      ...(definition.long !== undefined ? sideIndicators(definition.long) : []),
      ...(definition.short !== undefined ? sideIndicators(definition.short) : []),
    ];
    if (indicators.some((indicator) => indicator.kind === "iv_rank")) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "iv_rank has no meaning for a forex pair",
      });
    }
  },
);
export type ForexStrategyDefinition = z.infer<typeof forexStrategyDefinitionSchema>;

// docs/adr/0049: the write edge (actions, editor) parses with this schema;
// stored definitions keep parsing with `forexStrategyDefinitionSchema`, so a
// bound added later never makes an existing strategy unreadable.
// The engine refuses a longer decimal string anywhere in a forex input (ADR-0089 section 5): it
// would be re-parsed at every bar of a run.
export const MAX_FOREX_DECIMAL_LENGTH = 32;

// The engine evaluates every node at every bar of a run, so the breadth of the conditions, not
// only their depth, decides what a run costs.
export const MAX_FOREX_CONDITION_NODES = 200;

const definedSides = (definition: ForexStrategyDefinition): ForexSideRules[] =>
  [definition.long, definition.short].filter((side): side is ForexSideRules => side !== undefined);

// Iterative, and stops once over the cap: a stored definition can be any size.
function exceedsConditionNodes(conditions: readonly Condition[]): boolean {
  const pending = [...conditions];
  let count = 0;
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    count += 1;
    if (count > MAX_FOREX_CONDITION_NODES) return true;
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

export const forexStrategyDefinitionInputSchema = forexStrategyDefinitionSchema
  .refine(
    (definition) => {
      const sides = definedSides(definition);
      const indicators = sides.flatMap(sideIndicators);
      const atrLevelLengths = sides.flatMap(sideAtrLevelLengths);
      return (
        indicators.every(isWithinIndicatorBounds) &&
        atrLevelLengths.every((length) => length <= MAX_INDICATOR_LENGTH)
      );
    },
    { message: "indicator parameters exceed their bounds" },
  )
  .refine(
    (definition) =>
      [...definedSides(definition).flatMap(sideDecimals), definition.sizing.fraction].every(
        (value) => value.length <= MAX_FOREX_DECIMAL_LENGTH,
      ),
    { message: `decimal values must be at most ${String(MAX_FOREX_DECIMAL_LENGTH)} characters` },
  )
  .refine(
    (definition) => !exceedsConditionNodes(definedSides(definition).flatMap(sideConditions)),
    {
      message: `a forex strategy holds at most ${String(MAX_FOREX_CONDITION_NODES)} condition nodes`,
    },
  );

export const forexStrategyEvidenceLevels = ["documented", "weak"] as const;
export const forexStrategyEvidenceSchema = z.enum(forexStrategyEvidenceLevels);
export type ForexStrategyEvidence = z.infer<typeof forexStrategyEvidenceSchema>;

// docs/adr/0089 section 12: a reference URL must be absolute `https:`,
// since #415 renders it as a link; any other scheme, `javascript:` and
// `http:` included, fails here rather than at the point it is rendered.
export const forexStrategyReferenceSchema = z.strictObject({
  title: z.string().min(1),
  url: z
    .url({ protocol: /^https$/ })
    .refine((url) => /^https:\/\/[^/?#@\s]+([/?#]|$)/.test(url), {
      message: "must start with https:// and a host, with no user info",
    })
    .optional(),
  section: z.string().min(1),
  readOn: z.iso.date(),
});
export type ForexStrategyReference = z.infer<typeof forexStrategyReferenceSchema>;

export const forexStrategyCatalogEntrySchema = z.strictObject({
  id: z.string().min(1),
  definition: forexStrategyDefinitionInputSchema,
  evidence: forexStrategyEvidenceSchema,
  references: z.array(forexStrategyReferenceSchema).min(1),
  notes: z.string().min(1),
});
export type ForexStrategyCatalogEntry = z.infer<typeof forexStrategyCatalogEntrySchema>;

export const forexStrategyCatalogSchema = z
  .array(forexStrategyCatalogEntrySchema)
  .min(1)
  .refine((entries) => new Set(entries.map((entry) => entry.id)).size === entries.length, {
    message: "forex strategy ids must be unique",
  });
export type ForexStrategyCatalog = z.infer<typeof forexStrategyCatalogSchema>;
