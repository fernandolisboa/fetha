import { describe, expect, it } from "vitest";
import {
  conditionIndicators,
  forexStrategyCatalogSchema,
  type ForexExitRule,
  type ForexSideRules,
  type ForexStrategyCatalogEntry,
  type IndicatorSpec,
} from "@fetha/contracts";

import strategyCatalogJson from "./strategy-catalog.json";
import { forexStrategyById, forexStrategyCatalog } from "./strategy-catalog";

const EXPECTED_IDS = [
  "fx-trend-sma-50-200",
  "fx-donchian-20-10",
  "fx-bollinger-rsi-revert",
] as const;

function entryById(id: string): ForexStrategyCatalogEntry {
  const entry = forexStrategyCatalog.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`fixture setup: no entry named ${id}`);
  return entry;
}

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

function sideIndicatorKinds(side: ForexSideRules | undefined): IndicatorSpec["kind"][] {
  if (!side) return [];
  return [
    ...conditionIndicators(side.entry).map((indicator) => indicator.kind),
    ...side.exit.flatMap(exitRuleIndicators).map((indicator) => indicator.kind),
  ];
}

function exitKindOrder(side: ForexSideRules | undefined): ForexExitRule["kind"][] {
  if (!side) return [];
  return side.exit.map((rule) => rule.kind);
}

describe("the forex reference strategy catalog (docs/adr/0089 section 11)", () => {
  it("parses through the contracts input schema", () => {
    expect(forexStrategyCatalogSchema.safeParse(strategyCatalogJson).success).toBe(true);
  });

  it("has exactly the three ids section 11 names, each unique", () => {
    const ids = forexStrategyCatalog.map((entry) => entry.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual([...EXPECTED_IDS].sort());
  });

  it.each(forexStrategyCatalog.map((entry) => [entry.id, entry] as const))(
    "%s: every reference has a title and a section, and an https URL where the ADR gives one",
    (_id, entry) => {
      expect(entry.references.length).toBeGreaterThan(0);
      for (const reference of entry.references) {
        expect(reference.title.length).toBeGreaterThan(0);
        expect(reference.section.length).toBeGreaterThan(0);
        if (reference.url !== undefined) {
          expect(reference.url.startsWith("https://")).toBe(true);
        }
      }
    },
  );

  it("fx-trend-sma-50-200: is D1, sizes 0.02 fixed_risk and exits opposite_signal then stop on each side", () => {
    const entry = entryById("fx-trend-sma-50-200");

    expect(entry.definition.timeframe).toBe("D1");
    expect(entry.definition.sizing).toEqual({ kind: "fixed_risk", fraction: "0.02" });
    expect(exitKindOrder(entry.definition.long)).toEqual(["opposite_signal", "stop"]);
    expect(exitKindOrder(entry.definition.short)).toEqual(["opposite_signal", "stop"]);
  });

  it("fx-trend-sma-50-200: reads only sma, the trend reference's own vocabulary", () => {
    const entry = entryById("fx-trend-sma-50-200");
    const kinds = new Set([
      ...sideIndicatorKinds(entry.definition.long),
      ...sideIndicatorKinds(entry.definition.short),
    ]);

    expect(kinds).toEqual(new Set(["sma"]));
  });

  it("fx-donchian-20-10: is D1, sizes 0.02 fixed_risk and exits opposite_signal, then the 10-bar opposite breakout, then stop", () => {
    const entry = entryById("fx-donchian-20-10");

    expect(entry.definition.timeframe).toBe("D1");
    expect(entry.definition.sizing).toEqual({ kind: "fixed_risk", fraction: "0.02" });
    expect(exitKindOrder(entry.definition.long)).toEqual(["opposite_signal", "condition", "stop"]);
    expect(exitKindOrder(entry.definition.short)).toEqual(["opposite_signal", "condition", "stop"]);
  });

  it("fx-donchian-20-10: the opposite_signal exit is listed before the 10-bar breakout exit, in that order (section 11)", () => {
    const entry = entryById("fx-donchian-20-10");

    for (const side of [entry.definition.long, entry.definition.short]) {
      const kinds = exitKindOrder(side);
      expect(kinds.indexOf("opposite_signal")).toBeLessThan(kinds.indexOf("condition"));
    }
  });

  it("fx-donchian-20-10: reads only donchian_high and donchian_low, the breakout reference's own vocabulary", () => {
    const entry = entryById("fx-donchian-20-10");
    const kinds = new Set([
      ...sideIndicatorKinds(entry.definition.long),
      ...sideIndicatorKinds(entry.definition.short),
    ]);

    expect(kinds).toEqual(new Set(["donchian_high", "donchian_low"]));
  });

  it("fx-bollinger-rsi-revert: is 240m, sizes 0.02 fixed_risk and exits target then stop on each side", () => {
    const entry = entryById("fx-bollinger-rsi-revert");

    expect(entry.definition.timeframe).toBe("240m");
    expect(entry.definition.sizing).toEqual({ kind: "fixed_risk", fraction: "0.02" });
    expect(exitKindOrder(entry.definition.long)).toEqual(["target", "stop"]);
    expect(exitKindOrder(entry.definition.short)).toEqual(["target", "stop"]);
  });

  it("fx-bollinger-rsi-revert: reads only bollinger_lower, bollinger_upper, rsi, adx and sma, the mean-reversion reference's own vocabulary", () => {
    const entry = entryById("fx-bollinger-rsi-revert");
    const kinds = new Set([
      ...sideIndicatorKinds(entry.definition.long),
      ...sideIndicatorKinds(entry.definition.short),
    ]);

    expect(kinds).toEqual(new Set(["bollinger_lower", "bollinger_upper", "rsi", "adx", "sma"]));
  });

  it("every stop is 2 x atr(20), the Turtle rule section 11 says every reference stops at", () => {
    for (const entry of forexStrategyCatalog) {
      for (const side of [entry.definition.long, entry.definition.short]) {
        if (!side) continue;
        const stop = side.exit.find(
          (rule): rule is ForexExitRule & { kind: "stop" } => rule.kind === "stop",
        );
        expect(stop).toBeDefined();
        expect(stop?.level).toEqual({ kind: "atr", length: 20, multiple: "2" });
      }
    }
  });

  it("every entry sizes fixed_risk at 0.02, the fraction section 11 says every reference uses", () => {
    for (const entry of forexStrategyCatalog) {
      expect(entry.definition.sizing).toEqual({ kind: "fixed_risk", fraction: "0.02" });
    }
  });

  it("is frozen all the way down: no request can change the catalog another user reads", () => {
    const entry = entryById("fx-trend-sma-50-200");
    const mutable = entry as unknown as {
      definition: { name: string; long: { exit: unknown[] } };
      references: unknown[];
    };

    expect(() => {
      mutable.definition.name = "changed";
    }).toThrow(TypeError);
    expect(() => mutable.definition.long.exit.push({ kind: "opposite_signal" })).toThrow(TypeError);
    expect(() => mutable.references.pop()).toThrow(TypeError);
    expect(() => (forexStrategyCatalog as unknown as unknown[]).pop()).toThrow(TypeError);
    expect(entryById("fx-trend-sma-50-200").definition.name).toBe(entry.definition.name);
    expect(entry.definition.long?.exit).toHaveLength(2);
  });

  it("finds an entry by id and nothing for an unknown one", () => {
    expect(forexStrategyById("fx-trend-sma-50-200")?.definition.name).toBeDefined();
    expect(forexStrategyById("nope")).toBeNull();
  });
});
