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
import { positiveDecimalError } from "./forex-input";

const PATH = "config.strategy.definition";
const MAX_EXITS_PER_SIDE = 10;
const MAX_TIME_EXIT_BARS = 500;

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

function conditionBoundsError(condition: Condition, path: string): EngineError | null {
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

// The bounds `forexStrategyDefinitionSchema` parses before it refines.
function boundsError(definition: ForexStrategyDefinition): EngineError | null {
  if (!(forexTimeframes as readonly string[]).includes(definition.timeframe)) {
    return invalidInput(`${PATH}.timeframe`, `not a forex timeframe: ${definition.timeframe}`);
  }
  for (const name of SIDE_NAMES) {
    const side = definition[name];
    if (!side) continue;
    const entryError = conditionBoundsError(side.entry, `${PATH}.${name}.entry`);
    if (entryError) return entryError;
    if (side.exit.length > MAX_EXITS_PER_SIDE) {
      return invalidInput(
        `${PATH}.${name}.exit`,
        `at most ${String(MAX_EXITS_PER_SIDE)} exit rules`,
      );
    }
    for (const [index, rule] of side.exit.entries()) {
      const error = exitBoundsError(rule, `${PATH}.${name}.exit[${String(index)}]`);
      if (error) return error;
    }
  }
  return null;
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
