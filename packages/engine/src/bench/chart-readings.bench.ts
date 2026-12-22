import { bench, describe } from "vitest";
import { computeChartReadingOutcomes } from "../internal/chart/chart-reading-outcomes";
import { computeChartReadings } from "../internal/chart/chart-readings";
import { randomWalkMarket, sessionAt } from "../test/chart-fixture";

// #452's acceptance benchmark, a full nightly pass over three years of history: the readings of
// every ticker, each from its own view as the asset page loads it, then the outcomes of all of
// them in one call. Fresh copies, so no view-keyed cache survives between iterations.
const SESSIONS = 735;
const TICKERS = 100;
const { view, tickers } = randomWalkMarket({ seed: 1, tickers: TICKERS, sessions: SESSIONS });
const at = sessionAt(view.calendar, -1).close;
const provenanceBase = {
  engineVersion: "bench",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};
const views = tickers.map((ticker) => ({
  ticker,
  view: { ...view, candles: view.candles.filter((c) => c.ticker === ticker) },
}));

describe(`chart readings, ${String(TICKERS)} tickers x ${String(SESSIONS)} sessions`, () => {
  bench(
    "chartReadings, one call per ticker",
    () => {
      for (const input of structuredClone(views))
        computeChartReadings({ ...input, at }, provenanceBase);
    },
    { iterations: 3, warmupIterations: 0 },
  );

  bench(
    "chartReadingOutcomes, one call",
    () => {
      computeChartReadingOutcomes({ view: structuredClone(view), tickers, at }, provenanceBase);
    },
    { iterations: 3, warmupIterations: 0 },
  );
});
