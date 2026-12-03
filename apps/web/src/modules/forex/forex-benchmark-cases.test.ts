import { forexStrategyDefinitionInputSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import {
  forexBenchmarkCase,
  forexBenchmarkCaseIds,
  isForexBenchmarkCaseId,
  runForexBenchmarkCase,
  walkForwardFor,
} from "./forex-benchmark-cases";

describe("isForexBenchmarkCaseId", () => {
  it("accepts exactly the four case ids", () => {
    for (const id of forexBenchmarkCaseIds) expect(isForexBenchmarkCaseId(id)).toBe(true);
  });

  it("refuses anything else", () => {
    expect(isForexBenchmarkCaseId("worst_admitted")).toBe(false);
    expect(isForexBenchmarkCaseId("")).toBe(false);
  });
});

describe("forexBenchmarkCase", () => {
  it.each(forexBenchmarkCaseIds)("builds a definition %s accepts as a strategy input", (id) => {
    const benchmarkCase = forexBenchmarkCase(id);
    expect(() => forexStrategyDefinitionInputSchema.parse(benchmarkCase.definition)).not.toThrow();
  });

  it("sizes worst-admitted to MAX_FOREX_BACKTEST_BARS walked 60m bars", () => {
    const benchmarkCase = forexBenchmarkCase("worst-admitted");
    expect(benchmarkCase.timeframe).toBe("60m");
    expect(benchmarkCase.bars).toBe(20_000);
  });

  it("sizes the D1 catalog cases to a full 520-bar cache", () => {
    expect(forexBenchmarkCase("trend-full")).toMatchObject({ timeframe: "D1", bars: 520 });
    expect(forexBenchmarkCase("donchian-full")).toMatchObject({ timeframe: "D1", bars: 520 });
  });

  it("sizes revert-full to a full 3,110-bar 240m cache", () => {
    expect(forexBenchmarkCase("revert-full")).toMatchObject({ timeframe: "240m", bars: 3_110 });
  });
});

describe("walkForwardFor", () => {
  it("runs the three catalog cases with the route's own 130-session window", () => {
    expect(walkForwardFor("trend-full")).toEqual({ windowSessions: 130 });
    expect(walkForwardFor("donchian-full")).toEqual({ windowSessions: 130 });
    expect(walkForwardFor("revert-full")).toEqual({ windowSessions: 130 });
  });

  it("leaves worst-admitted without walk-forward, the worst case for bar-walking work alone", () => {
    expect(walkForwardFor("worst-admitted")).toBeNull();
  });
});

// The D1 catalog cases are cheap (520 bars): run them for real through the engine. The mean
// reversion and worst-admitted cases cost seconds to over a minute on a development machine
// (docs/adr/0090 section 5), so only their series and definition are asserted above; actually
// running them is left to the benchmark route itself, by hand, against a Vercel preview.
describe("runForexBenchmarkCase: the cheap D1 cases run end to end", () => {
  it.each(["trend-full", "donchian-full"] as const)("%s is accepted by the engine", async (id) => {
    const result = await runForexBenchmarkCase(id);
    expect(result.ok).toBe(true);
    expect(result.bars).toBe(520);
    expect(result.ms).toBeGreaterThanOrEqual(0);
  });
});
