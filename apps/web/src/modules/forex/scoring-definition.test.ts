import { describe, expect, it } from "vitest";
import {
  forexStrategyDefinitionInputSchema,
  type Condition,
  type DecimalString,
  type ForexSideRules,
  type ForexStrategyDefinition,
} from "@fetha/contracts";

import { scoringDefinition, type SignalBarPin } from "./scoring-definition";
import { forexStrategyCatalog } from "./strategy-catalog";

const decimal = (value: string): DecimalString => value as DecimalString;

const PIN: SignalBarPin = {
  open: decimal("1.10000"),
  high: decimal("1.10050"),
  low: decimal("1.09950"),
  close: decimal("1.10010"),
};

function allConditions(definition: ForexStrategyDefinition): Condition[] {
  const sides = [definition.long, definition.short].filter(
    (side): side is NonNullable<typeof side> => side !== undefined,
  );
  return sides.flatMap((side) => [
    side.entry,
    ...side.exit.flatMap((rule) => (rule.kind === "condition" ? [rule.condition] : [])),
  ]);
}

function countNodes(conditions: readonly Condition[]): number {
  let count = 0;
  const pending = [...conditions];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    count += 1;
    if (node.kind === "not") pending.push(node.condition);
    if (node.kind === "and" || node.kind === "or") pending.push(...node.conditions);
  }
  return count;
}

function catalogDefinition(id: string): ForexStrategyDefinition {
  const entry = forexStrategyCatalog.find((candidate) => candidate.id === id);
  if (entry === undefined) throw new Error(`fixture: catalog entry ${id} not found`);
  return entry.definition;
}

function requireSide(definition: ForexStrategyDefinition, side: "long" | "short"): ForexSideRules {
  const rules = definition[side];
  if (rules === undefined) throw new Error(`fixture: ${side} is not defined`);
  return rules;
}

const trend = catalogDefinition("fx-trend-sma-50-200");
const donchian = catalogDefinition("fx-donchian-20-10");
const revert = catalogDefinition("fx-bollinger-rsi-revert");

describe("scoringDefinition", () => {
  it("keeps only the idea's side", () => {
    const result = scoringDefinition(trend, "long", PIN, decimal("0.01"));
    expect(result.long).toBeDefined();
    expect(result.short).toBeUndefined();
  });

  it("replaces the entry with a pin holding the four prices and nothing of the original entry", () => {
    const result = scoringDefinition(trend, "long", PIN, decimal("0.01"));
    expect(requireSide(result, "long").entry).toEqual({
      kind: "and",
      conditions: [
        {
          kind: "compare",
          left: { kind: "price", field: "open" },
          comparator: "==",
          right: { kind: "constant", value: PIN.open },
        },
        {
          kind: "compare",
          left: { kind: "price", field: "high" },
          comparator: "==",
          right: { kind: "constant", value: PIN.high },
        },
        {
          kind: "compare",
          left: { kind: "price", field: "low" },
          comparator: "==",
          right: { kind: "constant", value: PIN.low },
        },
        {
          kind: "compare",
          left: { kind: "price", field: "close" },
          comparator: "==",
          right: { kind: "constant", value: PIN.close },
        },
      ],
    });
  });

  it("replaces opposite_signal by the other side's entry condition, in place", () => {
    const result = scoringDefinition(trend, "long", PIN, decimal("0.01"));
    const resultLong = requireSide(result, "long");
    expect(resultLong.exit[0]).toEqual({
      kind: "condition",
      condition: requireSide(trend, "short").entry,
    });
    expect(resultLong.exit.some((rule) => rule.kind === "opposite_signal")).toBe(false);
  });

  it("keeps a side's own condition exit otherwise unchanged", () => {
    const result = scoringDefinition(donchian, "long", PIN, decimal("0.01"));
    const originalLong = requireSide(donchian, "long");
    const originalIndex = originalLong.exit.findIndex((rule) => rule.kind === "condition");
    expect(originalIndex).toBeGreaterThanOrEqual(0);
    expect(requireSide(result, "long").exit[originalIndex]).toEqual(
      originalLong.exit[originalIndex],
    );
  });

  it("appends a 20-bar time exit when the side has none", () => {
    const result = scoringDefinition(trend, "long", PIN, decimal("0.01"));
    expect(requireSide(result, "long").exit.at(-1)).toEqual({ kind: "time", bars: 20 });
  });

  it("keeps a side's own time exit instead of appending one", () => {
    const trendLong = requireSide(trend, "long");
    const withTime: ForexStrategyDefinition = {
      ...trend,
      long: { ...trendLong, exit: [...trendLong.exit, { kind: "time", bars: 5 }] },
    };
    const result = scoringDefinition(withTime, "long", PIN, decimal("0.01"));
    expect(requireSide(result, "long").exit.filter((rule) => rule.kind === "time")).toEqual([
      { kind: "time", bars: 5 },
    ]);
  });

  it("replaces the sizing fraction with the idea's stored one", () => {
    const result = scoringDefinition(trend, "short", PIN, decimal("0.035"));
    expect(result.sizing).toEqual({ kind: "fixed_risk", fraction: decimal("0.035") });
  });

  it("the mean-reversion strategy (no opposite_signal, no time) only pins the entry and appends time", () => {
    const result = scoringDefinition(revert, "long", PIN, decimal("0.02"));
    const revertLong = requireSide(revert, "long");
    expect(requireSide(result, "long").exit).toEqual([
      ...revertLong.exit,
      { kind: "time", bars: 20 },
    ]);
  });

  const fixtures = forexStrategyCatalog.flatMap((entry) =>
    (["long", "short"] as const)
      .filter((side) => entry.definition[side] !== undefined)
      .map((side) => [entry.id, side] as const),
  );

  it.each(fixtures)(
    "%s's %s side: the result passes forexStrategyDefinitionInputSchema and stays within the node budget",
    (id, side) => {
      const definition = catalogDefinition(id);
      const result = scoringDefinition(definition, side, PIN, decimal("0.02"));
      expect(forexStrategyDefinitionInputSchema.safeParse(result).success).toBe(true);

      const originalNodes = countNodes(allConditions(definition));
      const resultNodes = countNodes(allConditions(result));
      expect(resultNodes).toBeLessThanOrEqual(originalNodes + 4);
    },
  );
});
