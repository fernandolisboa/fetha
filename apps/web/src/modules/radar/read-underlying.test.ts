import { describe, expect, it } from "vitest";
import { evaluationOutcomes, evaluationReasons } from "@fetha/engine";

import { entryStateOf } from "./read-underlying";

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
