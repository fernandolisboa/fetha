import { z } from "zod";
import { adjustmentRuleSchema } from "./adjustment-rule";
import {
  conditionDecimals,
  conditionIndicators,
  conditionSchema,
  exceedsConditionNodes,
  MAX_CONDITION_NODES,
  type Condition,
} from "./condition";
import { exitRuleSchema, type ExitRule } from "./exit-rule";
import { expirySelectionSchema } from "./expiry-selection";
import { isWithinIndicatorBounds, type IndicatorSpec } from "./indicator-spec";
import { sizingRuleSchema } from "./sizing-rule";
import { strikeSelectionSchema, type StrikeSelection } from "./strike-selection";
import { strategyTimeframeSchema } from "./timeframe";

export const strategyDefinitionSchema = z
  .strictObject({
    name: z.string().min(1).max(120),
    timeframe: strategyTimeframeSchema,
    entry: conditionSchema,
    structureId: z.string().min(1),
    strikes: z.array(strikeSelectionSchema).max(8),
    expiry: expirySelectionSchema.optional(),
    sizing: sizingRuleSchema,
    exit: z.array(exitRuleSchema).max(10),
    adjustments: z.array(adjustmentRuleSchema).max(5),
  })
  .refine((definition) => definition.strikes.length === 0 || definition.expiry !== undefined, {
    message: "expiry is required when the strategy selects strikes",
    path: ["expiry"],
  });
export type StrategyDefinition = z.infer<typeof strategyDefinitionSchema>;

// Walks the same slots as `collectIndicatorSpecs` in packages/engine (ADR-0013 lets the engine
// import this package's types only, so the walk exists twice): whoever edits one edits the other.
function ruleIndicators(rule: ExitRule): IndicatorSpec[] {
  return rule.kind === "condition" ? conditionIndicators(rule.condition) : [];
}

function definitionIndicators(definition: StrategyDefinition): IndicatorSpec[] {
  return [
    ...conditionIndicators(definition.entry),
    ...definition.exit.flatMap(ruleIndicators),
    ...definition.adjustments.flatMap((rule) => ruleIndicators(rule.when)),
  ];
}

function ruleConditions(rule: ExitRule): Condition[] {
  return rule.kind === "condition" ? [rule.condition] : [];
}

function definitionConditions(definition: StrategyDefinition): Condition[] {
  return [
    definition.entry,
    ...definition.exit.flatMap(ruleConditions),
    ...definition.adjustments.flatMap((rule) => ruleConditions(rule.when)),
  ];
}

function ruleDecimals(rule: ExitRule): string[] {
  switch (rule.kind) {
    case "profit_target":
      return [rule.fractionOfPremium];
    case "stop_loss":
      return [rule.multipleOfMaxLoss];
    case "days_before_expiry":
      return [];
    case "condition":
      return conditionDecimals(rule.condition);
  }
}

function strikeDecimals(strike: StrikeSelection): string[] {
  switch (strike.kind) {
    case "delta":
      return [strike.target];
    case "moneyness":
      return [strike.percent];
    case "nearest":
      return [strike.price];
  }
}

function definitionDecimals(definition: StrategyDefinition): string[] {
  return [
    ...conditionDecimals(definition.entry),
    ...definition.strikes.flatMap(strikeDecimals),
    definition.sizing.fraction,
    ...definition.exit.flatMap(ruleDecimals),
    ...definition.adjustments.flatMap((rule) => [
      ...ruleDecimals(rule.when),
      ...rule.strikes.flatMap(strikeDecimals),
    ]),
  ];
}

// The engine re-parses a decimal string wherever it reads one, and no price, fraction or
// threshold needs more. The forex strategy document (#414) uses the same 32.
export const MAX_STRATEGY_DECIMAL_LENGTH = 32;

// docs/adr/0049: the write edge (actions, editor) parses with this schema;
// stored versions keep parsing with `strategyDefinitionSchema`, so a bound
// added later never makes an existing strategy unreadable.
export const strategyDefinitionInputSchema = strategyDefinitionSchema
  .refine(
    (definition) => !exceedsConditionNodes(definitionConditions(definition), MAX_CONDITION_NODES),
    {
      message: `a strategy holds at most ${String(MAX_CONDITION_NODES)} condition nodes`,
      abort: true,
    },
  )
  .refine((definition) => definitionIndicators(definition).every(isWithinIndicatorBounds), {
    message: "indicator parameters exceed their bounds",
  })
  .refine(
    (definition) =>
      definitionDecimals(definition).every((value) => value.length <= MAX_STRATEGY_DECIMAL_LENGTH),
    {
      message: `decimal values must be at most ${String(MAX_STRATEGY_DECIMAL_LENGTH)} characters`,
    },
  );
