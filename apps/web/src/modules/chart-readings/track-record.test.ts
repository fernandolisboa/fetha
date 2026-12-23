import { describe, expect, it } from "vitest";
import {
  chartOutcomeThresholds,
  type ChartOutcome,
  type ChartOutcomeHorizon,
  type ChartOutcomeVerdict,
} from "@fetha/engine";
import { decimalStringSchema } from "@fetha/contracts";

import { trackRecordOf, verdictOf } from "./track-record";

const zero = decimalStringSchema.parse("0");
const statistics = {
  rate: zero,
  ordinaryRate: zero,
  edge: zero,
  standardError: zero,
  interval: { low: zero, high: zero },
  averageReturn: zero,
  ordinaryAverageReturn: zero,
};

function outcomeOf(horizon: ChartOutcomeHorizon, verdict: ChartOutcomeVerdict): ChartOutcome {
  const base = {
    kind: "breakout_up" as const,
    direction: "up" as const,
    horizon,
    occurrences: 1,
    sessions: 1,
  };
  return verdict === "insufficient_sample"
    ? { ...base, verdict, statistics: null }
    : { ...base, verdict, statistics };
}

function record(...verdicts: ChartOutcomeVerdict[]): ChartOutcome[] {
  return chartOutcomeThresholds.horizons.map((horizon, index) =>
    outcomeOf(horizon, verdicts[index] ?? "no_difference"),
  );
}

describe("trackRecordOf", () => {
  it("gives the kind's three horizons, shortest first, and nothing of another kind", () => {
    const stored: ChartOutcome[] = [
      ...record("no_difference", "no_difference", "no_difference").reverse(),
      { ...outcomeOf(5, "no_difference"), kind: "double_top", direction: "down" },
    ];

    expect(trackRecordOf(stored, "breakout_up").map((o) => [o.kind, o.horizon])).toEqual([
      ["breakout_up", 5],
      ["breakout_up", 10],
      ["breakout_up", 20],
    ]);
  });
});

describe("verdictOf", () => {
  it.each([
    [["insufficient_sample", "insufficient_sample", "insufficient_sample"], "insufficient_sample"],
    [["better_than_ordinary", "no_difference", "insufficient_sample"], "better"],
    [["no_difference", "worse_than_ordinary", "no_difference"], "worse"],
    [["better_than_ordinary", "worse_than_ordinary", "no_difference"], "mixed"],
    [["no_difference", "insufficient_sample", "insufficient_sample"], "no_difference"],
  ] as const)("reads %j as %s", (verdicts, expected) => {
    expect(verdictOf(record(...verdicts))).toBe(expected);
  });

  it("is insufficient with no stored outcome at all", () => {
    expect(verdictOf([])).toBe("insufficient_sample");
  });
});
