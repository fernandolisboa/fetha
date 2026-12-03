import type {
  Condition,
  ForexExitRule,
  ForexLevel,
  ForexSideRules,
  ForexStrategyDefinition,
  IndicatorSpec,
} from "@fetha/contracts";
import type { EngineError } from "../../api";
import { collectSpecsFromCondition } from "../collect-indicator-specs";
import { invalidInput } from "../errors";
import { forexTimeframes } from "./forex-calendar";
import { parseDecimalInput, positiveDecimalError, unitIntervalError } from "./forex-input";

const PATH = "config.strategy.definition";
const MAX_EXITS_PER_SIDE = 10;
const MAX_TIME_EXIT_BARS = 500;
// In Unicode code points, the unit `z.string().max()` counts in.
const MAX_NAME_LENGTH = 120;
// `MAX_CONDITION_DEPTH` in `@fetha/contracts`'s `condition.ts`, by value: every walk over a
// condition below recurses, so a deeper one must be refused before any of them runs.
const MAX_CONDITION_DEPTH = 6;
// `MAX_FOREX_CONDITION_NODES` in `@fetha/contracts`'s `forex-strategy.ts`, by value: the loop
// evaluates every node at every bar, so breadth decides a run's cost as much as its readings do.
export const MAX_FOREX_CONDITION_NODES = 200;

const SIDE_NAMES = ["long", "short"] as const;

// Mirrors `priceUnitIndicatorKinds` in `@fetha/contracts`'s `forex-strategy.ts` by value.
const PRICE_UNIT_INDICATOR_KINDS: ReadonlySet<string> = new Set<IndicatorSpec["kind"]>([
  "sma",
  "ema",
  "donchian_high",
  "donchian_low",
  "bollinger_upper",
  "bollinger_lower",
]);

const COUNTED_EXIT_KINDS = ["target", "time", "opposite_signal"] as const;

const isWholeAtLeast = (value: number, minimum: number): boolean =>
  Number.isSafeInteger(value) && value >= minimum;

// `indicatorSpecSchema`'s own minimums, the ones `indicators` also refuses at its edge; a
// reading on a length below them is not a number.
function indicatorBoundsError(indicator: IndicatorSpec, path: string): EngineError | null {
  switch (indicator.kind) {
    case "iv_rank":
      return isWholeAtLeast(indicator.lookbackSessions, 2)
        ? null
        : invalidInput(path, "lookbackSessions must be a whole number, at least 2");
    case "bollinger_upper":
    case "bollinger_lower":
      if (!isWholeAtLeast(indicator.length, 2)) {
        return invalidInput(path, "length must be a whole number, at least 2");
      }
      return positiveDecimalError(indicator.deviations, path);
    case "sma":
    case "ema":
    case "rsi":
    case "atr":
    case "donchian_high":
    case "donchian_low":
    case "adx":
      return isWholeAtLeast(indicator.length, 1)
        ? null
        : invalidInput(path, "length must be a whole number, at least 1");
  }
}

function exceedsDepth(condition: Condition, depth: number): boolean {
  if (depth > MAX_CONDITION_DEPTH) return true;
  switch (condition.kind) {
    case "compare":
      return false;
    case "not":
      return exceedsDepth(condition.condition, depth + 1);
    case "and":
    case "or":
      return condition.conditions.some((child) => exceedsDepth(child, depth + 1));
  }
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

// Iterative and stopped once over the cap, so it is the first walk over any condition: every
// other walk then meets at most MAX_FOREX_CONDITION_NODES nodes.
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

function conditionBoundsError(condition: Condition, path: string): EngineError | null {
  if (exceedsDepth(condition, 1)) {
    return invalidInput(path, `a condition is at most ${String(MAX_CONDITION_DEPTH)} levels deep`);
  }
  if (conditionConstants(condition).some((value) => parseDecimalInput(value) === null)) {
    return invalidInput(path, "a constant must be a decimal of at most 32 characters");
  }
  for (const indicator of collectSpecsFromCondition(condition)) {
    const error = indicatorBoundsError(indicator, path);
    if (error) return error;
  }
  return null;
}

function levelBoundsError(level: ForexLevel, path: string): EngineError | null {
  switch (level.kind) {
    case "pips":
      return positiveDecimalError(level.pips, `${path}.pips`);
    case "atr":
      if (!isWholeAtLeast(level.length, 1)) {
        return invalidInput(`${path}.length`, "must be a whole number of bars, at least 1");
      }
      return positiveDecimalError(level.multiple, `${path}.multiple`);
    case "indicator":
      return indicatorBoundsError(level.indicator, `${path}.indicator`);
  }
}

function exitBoundsError(rule: ForexExitRule, path: string): EngineError | null {
  switch (rule.kind) {
    case "stop":
    case "target":
      return levelBoundsError(rule.level, `${path}.level`);
    case "time":
      return isWholeAtLeast(rule.bars, 1) && rule.bars <= MAX_TIME_EXIT_BARS
        ? null
        : invalidInput(
            `${path}.bars`,
            `must be a whole number of bars from 1 to ${String(MAX_TIME_EXIT_BARS)}`,
          );
    case "condition":
      return conditionBoundsError(rule.condition, `${path}.condition`);
    case "opposite_signal":
      return null;
  }
}

const SURROGATE_PAIR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;

// A code point is one or two UTF-16 units (two for a well-formed surrogate pair, one for anything
// else, as Zod counts), so a name over twice the maximum in units is refused before its code
// points are counted.
function isNameLength(name: string): boolean {
  if (name.length < 1 || name.length > 2 * MAX_NAME_LENGTH) return false;
  const pairs = name.match(SURROGATE_PAIR)?.length ?? 0;
  return name.length - pairs <= MAX_NAME_LENGTH;
}

// The bounds `forexStrategyDefinitionSchema` parses before it refines.
function boundsError(definition: ForexStrategyDefinition): EngineError | null {
  const instrument: string = definition.instrument;
  if (instrument !== "fx_pair") return invalidInput(`${PATH}.instrument`, "must be fx_pair");
  const name: unknown = definition.name;
  if (typeof name !== "string" || !isNameLength(name)) {
    return invalidInput(`${PATH}.name`, `must be from 1 to ${String(MAX_NAME_LENGTH)} characters`);
  }
  if (!(forexTimeframes as readonly string[]).includes(definition.timeframe)) {
    return invalidInput(`${PATH}.timeframe`, "not a forex timeframe");
  }
  const sides = SIDE_NAMES.flatMap((sideName) => definition[sideName] ?? []);
  if (exceedsConditionNodes(sides.flatMap(sideConditions))) {
    return invalidInput(
      PATH,
      `a forex strategy holds at most ${String(MAX_FOREX_CONDITION_NODES)} condition nodes`,
    );
  }
  for (const sideName of SIDE_NAMES) {
    const side = definition[sideName];
    if (!side) continue;
    const entryError = conditionBoundsError(side.entry, `${PATH}.${sideName}.entry`);
    if (entryError) return entryError;
    if (side.exit.length > MAX_EXITS_PER_SIDE) {
      return invalidInput(
        `${PATH}.${sideName}.exit`,
        `at most ${String(MAX_EXITS_PER_SIDE)} exit rules`,
      );
    }
    for (const [index, rule] of side.exit.entries()) {
      const error = exitBoundsError(rule, `${PATH}.${sideName}.exit[${String(index)}]`);
      if (error) return error;
    }
  }
  return unitIntervalError(definition.sizing.fraction, `${PATH}.sizing.fraction`);
}

function sideCoherenceError(
  side: ForexSideRules,
  name: "long" | "short",
  otherSidePresent: boolean,
): EngineError | null {
  const path = `${PATH}.${name}.exit`;
  const count = (kind: ForexExitRule["kind"]): number =>
    side.exit.filter((rule) => rule.kind === kind).length;
  if (count("stop") !== 1) return invalidInput(path, `${name} requires exactly one stop`);
  for (const kind of COUNTED_EXIT_KINDS) {
    if (count(kind) > 1) return invalidInput(path, `${name} allows at most one ${kind} rule`);
  }
  if (count("opposite_signal") > 0 && !otherSidePresent) {
    return invalidInput(path, `opposite_signal on ${name} requires the other side to be defined`);
  }
  for (const [index, rule] of side.exit.entries()) {
    if (
      (rule.kind === "stop" || rule.kind === "target") &&
      rule.level.kind === "indicator" &&
      !PRICE_UNIT_INDICATOR_KINDS.has(rule.level.indicator.kind)
    ) {
      return invalidInput(
        `${path}[${String(index)}].level.indicator`,
        "an indicator level must read a price-unit indicator",
      );
    }
  }
  return null;
}

function sideIndicators(side: ForexSideRules): IndicatorSpec[] {
  return [
    ...collectSpecsFromCondition(side.entry),
    ...side.exit.flatMap((rule) => {
      switch (rule.kind) {
        case "stop":
        case "target":
          return rule.level.kind === "indicator" ? [rule.level.indicator] : [];
        case "condition":
          return collectSpecsFromCondition(rule.condition);
        case "opposite_signal":
        case "time":
          return [];
      }
    }),
  ];
}

// Mirrored by `forexStrategyDefinitionSchema`'s `superRefine` in `@fetha/contracts`
// (ADR-0089 section 1), with its paths: the engine imports contracts as types only, so the two
// copies are kept in step by a conformance test over one fixture matrix, as ADR-0013 does for
// the B3 coherence. The first issue the schema would report is the one returned.
export function forexDefinitionError(definition: ForexStrategyDefinition): EngineError | null {
  const bounds = boundsError(definition);
  if (bounds) return bounds;
  const { long, short } = definition;
  if (!long && !short) {
    return invalidInput(PATH, "a forex strategy needs at least one of long or short");
  }
  const sideError =
    (long ? sideCoherenceError(long, "long", short !== undefined) : null) ??
    (short ? sideCoherenceError(short, "short", long !== undefined) : null);
  if (sideError) return sideError;
  const indicators = [long, short].flatMap((side) => (side ? sideIndicators(side) : []));
  if (indicators.some((indicator) => indicator.kind === "iv_rank")) {
    return invalidInput(PATH, "iv_rank has no meaning for a forex pair");
  }
  return null;
}
