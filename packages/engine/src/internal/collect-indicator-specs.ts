import { parseDecimal } from "./decimal";
import type { Condition, IndicatorSpec, StrategyDefinition } from "@fetha/contracts";

export function collectSpecsFromCondition(condition: Condition): IndicatorSpec[] {
  const specs: IndicatorSpec[] = [];
  const visit = (c: Condition): void => {
    if (c.kind === "compare") {
      if (c.left.kind === "indicator") specs.push(c.left.indicator);
      if (c.right.kind === "indicator") specs.push(c.right.indicator);
      return;
    }
    if (c.kind === "not") {
      visit(c.condition);
      return;
    }
    c.conditions.forEach(visit);
  };
  visit(condition);
  return specs;
}

// Mirrored by `definitionIndicators` in packages/contracts/src/strategy-definition.ts, which bounds
// these same specs where a definition is written (ADR-0049).
export function collectIndicatorSpecs(definition: StrategyDefinition): IndicatorSpec[] {
  const specs = collectSpecsFromCondition(definition.entry);
  for (const rule of definition.exit) {
    if (rule.kind === "condition") specs.push(...collectSpecsFromCondition(rule.condition));
  }
  for (const rule of definition.adjustments) {
    if (rule.when.kind === "condition")
      specs.push(...collectSpecsFromCondition(rule.when.condition));
  }
  return specs;
}

// The engine may import contracts as types only (ADR-0013), so this twins `indicatorSpecKey` in
// packages/contracts/src/indicator-spec.ts; both test files pin the same key literals.
export function indicatorSpecKey(spec: IndicatorSpec): string {
  switch (spec.kind) {
    case "iv_rank":
      return `iv_rank:${String(spec.lookbackSessions)}`;
    case "bollinger_upper":
    case "bollinger_lower":
      return `${spec.kind}:${String(spec.length)}:${parseDecimal(spec.deviations).toFixed()}`;
    case "sma":
    case "ema":
    case "rsi":
    case "atr":
    case "donchian_high":
    case "donchian_low":
    case "adx":
      return `${spec.kind}:${String(spec.length)}`;
  }
}

export function dedupeIndicatorSpecs(specs: readonly IndicatorSpec[]): IndicatorSpec[] {
  const seen = new Map<string, IndicatorSpec>();
  for (const spec of specs) seen.set(indicatorSpecKey(spec), spec);
  return [...seen.values()];
}
