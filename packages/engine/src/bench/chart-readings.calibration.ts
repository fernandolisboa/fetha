import { describe, expect, it } from "vitest";
import { chartReadingKinds, chartOutcomeThresholds } from "../api";
import { computeChartReadingOutcomes } from "../internal/chart/chart-reading-outcomes";
import { randomWalkMarket, sessionAt } from "../test/chart-fixture";

// The engine has no Node types on purpose; this file alone runs outside it.
declare const process: { env: Record<string, string | undefined> };
declare const console: { log(text: string): void };

// ADR-0094's calibration: how often a market with nothing to find reports an edge, and whether the
// standard error is the actual spread of the edges. Minutes long, so outside the suite: run it
// with `pnpm --filter @fetha/engine calibrate` when a threshold changes. A run can be split over
// processes by FIRST_SEED and MARKETS.
const markets = Number(process.env.MARKETS ?? 200);
const firstSeed = Number(process.env.FIRST_SEED ?? 1);
const scenarios = [
  { name: "20 tickers, 735 sessions", tickers: 20, sessions: 735 },
  { name: "20 tickers, 500 sessions", tickers: 20, sessions: 500 },
  { name: "100 tickers, 735 sessions", tickers: 100, sessions: 735 },
].flatMap((scenario) => [
  { ...scenario, common: 0.35, drift: 0.0003, volatilityRegimes: false },
  { ...scenario, name: `${scenario.name}, regimes`, common: 0.5, volatilityRegimes: true },
]);
const provenanceBase = {
  engineVersion: "calibration",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

describe("chart reading outcomes on markets with nothing to find", () => {
  it.each(scenarios)("$name", { timeout: 3_600_000 }, ({ name, ...options }) => {
    const measured = new Map<string, { edge: number; standardError: number }[]>();
    let withFalseEdge = 0;
    for (let seed = firstSeed; seed < firstSeed + markets; seed += 1) {
      const { view, tickers } = randomWalkMarket({ seed, ...options });
      const at = sessionAt(view.calendar, -1).close;
      const result = computeChartReadingOutcomes({ view, tickers, at }, provenanceBase);
      if (!result.ok) throw new Error(result.error.code);
      let found = false;
      for (const { kind, horizon, verdict, statistics } of result.value.outcomes) {
        if (statistics === null) continue;
        const key = `${kind} ${String(horizon)}`;
        const { edge, standardError } = statistics;
        const run = { edge: Number(edge), standardError: Number(standardError) };
        measured.set(key, [...(measured.get(key) ?? []), run]);
        if (verdict !== "no_difference") found = true;
      }
      withFalseEdge += Number(found);
    }
    const rows = chartReadingKinds.flatMap((kind) =>
      chartOutcomeThresholds.horizons.map((horizon) => {
        const runs = measured.get(`${kind} ${String(horizon)}`) ?? [];
        const mean = runs.reduce((sum, r) => sum + r.edge, 0) / runs.length;
        const spread = Math.sqrt(
          runs.reduce((sum, r) => sum + (r.edge - mean) ** 2, 0) / (runs.length - 1),
        );
        const estimated = Math.sqrt(
          runs.reduce((sum, r) => sum + r.standardError ** 2, 0) / runs.length,
        );
        return [
          `${kind} ${String(horizon)}`.padEnd(30),
          `judged ${String(runs.length).padStart(4)}`,
          `mean edge ${mean.toFixed(4)}`,
          `spread ${spread.toFixed(4)}`,
          `standard error / spread ${(estimated / spread).toFixed(2)}`,
        ].join("  ");
      }),
    );
    console.log(
      [`${name}: ${String(withFalseEdge)} of ${String(markets)} with a false edge`, ...rows].join(
        "\n",
      ),
    );
    expect(measured.size).toBeGreaterThan(0);
  });
});
