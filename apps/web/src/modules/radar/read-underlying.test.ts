import { afterEach, describe, expect, it, vi } from "vitest";
import { conditionIndicators, instantSchema, tickerSchema } from "@fetha/contracts";
import { engine, evaluationOutcomes, evaluationReasons, type MarketView } from "@fetha/engine";

import { recipes } from "@/modules/strategies";

import { entryStateOf, uncheckedReasons } from "./read-underlying";

describe("entryStateOf", () => {
  it("holds for the outcomes recorded only after the entry condition held", () => {
    for (const [outcome, reason] of [
      ["signal", "signal"],
      ["unsizeable", "no_declared_capital"],
      ["no_series_match", "no_series_match"],
      ["degenerate_strikes", "degenerate_strikes"],
      ["insufficient_data", "insufficient_market_data_for_proposal"],
    ] as const) {
      expect(entryStateOf({ outcome, reason })).toBe("held");
    }
  });

  it("separates conditions that were checked and not met from a check the engine could not make", () => {
    expect(entryStateOf({ outcome: "conditions_not_met", reason: "conditions_not_met" })).toBe(
      "conditions_not_met",
    );
    for (const reason of ["entry_condition_warmup", "no_candles"] as const) {
      expect(entryStateOf({ outcome: "insufficient_data", reason })).toBe("not_evaluable");
    }
  });

  it("classifies every outcome and reason the engine can record", () => {
    for (const outcome of evaluationOutcomes) {
      for (const reason of evaluationReasons) {
        expect(["held", "conditions_not_met", "not_evaluable"]).toContain(
          entryStateOf({ outcome, reason }),
        );
      }
    }
  });
});

describe("uncheckedReasons (#517)", () => {
  const recipe = recipes.find((entry) => entry.id === "bull-call-spread-low-iv");
  if (!recipe) throw new Error("fixture");
  const input = {
    recipe,
    view: {} as MarketView,
    ticker: tickerSchema.parse("PETR4"),
    at: instantSchema.parse("2026-10-09T20:00:00.000Z"),
  };

  function engineWithout(...missing: string[]) {
    return vi.spyOn(engine, "evaluateStrategy").mockImplementation(({ strategy }) => {
      const [kind = ""] = conditionIndicators(strategy.definition.entry).map((spec) => spec.kind);
      const reason = missing.includes(kind) ? "entry_condition_warmup" : "conditions_not_met";
      const outcome = missing.includes(kind) ? "insufficient_data" : "conditions_not_met";
      return Promise.resolve({
        ok: true,
        value: { evaluations: [{ ticker: input.ticker, outcome, reason }] },
      } as unknown as Awaited<ReturnType<typeof engine.evaluateStrategy>>);
    });
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("names every entry indicator the engine has no value for", async () => {
    engineWithout("sma", "iv_rank");
    expect(await uncheckedReasons(input, "entry_condition_warmup")).toEqual([
      "missing:sma",
      "missing:iv_rank",
    ]);
  });

  it("keeps the warm-up reason when every indicator has a value", async () => {
    engineWithout();
    expect(await uncheckedReasons(input, "entry_condition_warmup")).toEqual([
      "entry_condition_warmup",
    ]);
  });

  it("asks the engine about an indicator once per underlying", async () => {
    const evaluate = engineWithout("iv_rank");
    const probes = new Map<string, Promise<boolean>>();
    await uncheckedReasons(input, "entry_condition_warmup", probes);
    await uncheckedReasons(input, "entry_condition_warmup", probes);
    expect(evaluate).toHaveBeenCalledTimes(3);
  });

  it("keeps any other reason as it is, without asking the engine", async () => {
    const evaluate = engineWithout("iv_rank");
    for (const reason of [
      "no_candles",
      "engine_error:invalid_input",
      "unresolved_recipe",
    ] as const) {
      expect(await uncheckedReasons(input, reason)).toEqual([reason]);
    }
    expect(evaluate).not.toHaveBeenCalled();
  });
});
