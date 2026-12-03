import { Decimal } from "decimal.js";
import type {
  Condition,
  DecimalString,
  ForexExitRule,
  ForexLevel,
  ForexStrategyDefinition,
  IndicatorSpec,
  Operand,
} from "@fetha/contracts";

import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";

import { formatPips } from "./format";
import { t } from "./strings";

export type RuleLine = { text: string; depth: number };
export type ExitText = { text: string; lines: RuleLine[] };
export type SideText = { side: "long" | "short"; entry: RuleLine[]; exits: ExitText[] };
export type ForexRulesText = { sides: SideText[]; sizing: string };

const r = t.rule;

function plainDecimal(value: DecimalString): string {
  return formatDecimal(value, Math.min(new Decimal(value).decimalPlaces(), 4));
}

export function indicatorText(indicator: IndicatorSpec): string {
  switch (indicator.kind) {
    case "bollinger_upper":
    case "bollinger_lower":
      return r.operand[indicator.kind](indicator.length, plainDecimal(indicator.deviations));
    case "iv_rank":
      return r.operand.iv_rank(indicator.lookbackSessions);
    case "sma":
    case "ema":
    case "rsi":
    case "atr":
    case "adx":
    case "donchian_high":
    case "donchian_low":
      return r.operand[indicator.kind](indicator.length);
  }
}

function operandText(operand: Operand): string {
  switch (operand.kind) {
    case "price":
      return r.operand[operand.field];
    case "constant":
      return plainDecimal(operand.value);
    case "indicator":
      return indicatorText(operand.indicator);
  }
}

// A top-level "all of" reads as the list itself; anything nested names its connective.
function conditionLines(condition: Condition, depth = 0): RuleLine[] {
  switch (condition.kind) {
    case "compare":
      return [
        {
          text: `${operandText(condition.left)} ${r.comparators[condition.comparator]} ${operandText(condition.right)}`,
          depth,
        },
      ];
    case "and":
      return depth === 0
        ? condition.conditions.flatMap((child) => conditionLines(child, depth))
        : [
            { text: r.and, depth },
            ...condition.conditions.flatMap((child) => conditionLines(child, depth + 1)),
          ];
    case "or":
      return [
        { text: r.or, depth },
        ...condition.conditions.flatMap((child) => conditionLines(child, depth + 1)),
      ];
    case "not":
      return [{ text: r.not, depth }, ...conditionLines(condition.condition, depth + 1)];
  }
}

function levelText(kind: string, level: ForexLevel): string {
  switch (level.kind) {
    case "atr":
      return r.level.atr(kind, plainDecimal(level.multiple), level.length);
    case "pips":
      return r.level.pips(kind, formatPips(level.pips));
    case "indicator":
      return r.level.indicator(kind, indicatorText(level.indicator));
  }
}

function exitText(rule: ForexExitRule): ExitText {
  switch (rule.kind) {
    case "opposite_signal":
      return { text: r.oppositeSignal, lines: [] };
    case "condition":
      return { text: r.condition, lines: conditionLines(rule.condition) };
    case "stop":
      return { text: levelText(r.level.stop, rule.level), lines: [] };
    case "target":
      return { text: levelText(r.level.target, rule.level), lines: [] };
    case "time":
      return { text: r.time(rule.bars), lines: [] };
  }
}

// The rules as the definition states them, exits in the order the engine checks them
// (docs/adr/0089 section 1).
export function forexRulesText(definition: ForexStrategyDefinition): ForexRulesText {
  const sides: SideText[] = [];
  for (const side of ["long", "short"] as const) {
    const rules = definition[side];
    if (rules === undefined) continue;
    sides.push({ side, entry: conditionLines(rules.entry), exits: rules.exit.map(exitText) });
  }
  return { sides, sizing: r.fixedRisk(formatPercent(definition.sizing.fraction)) };
}
