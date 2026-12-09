import type {
  DecimalString,
  ForexAccountCurrency,
  ForexBacktestSummary,
  MinorUnits,
} from "@fetha/contracts";
import type { ForexBacktestRun } from "@fetha/engine";

export type ForexBacktestSummaryConfig = {
  capitalMinor: MinorUnits;
  currency: ForexAccountCurrency;
  fraction: DecimalString;
  spreadPips: DecimalString;
  slippagePips: DecimalString;
  swapRatesGiven: boolean;
};

// docs/adr/0090 section 10, "what is stored": the full-cache run's result reduced to the
// envelope — period, `dataThrough`, the config subset that labels it, `ForexBacktestMetrics`
// whole, the walk-forward windows' metrics, operation and missed-entry counts, and note codes
// only (never a note's `message`). Never the operations or the equity curve.
export function toForexBacktestSummary(
  run: ForexBacktestRun,
  config: ForexBacktestSummaryConfig,
  dataThrough: ForexBacktestSummary["dataThrough"],
): ForexBacktestSummary {
  return {
    period: run.config.period,
    dataThrough,
    config,
    metrics: run.metrics,
    walkForward: (run.walkForward ?? []).map((window) => ({
      from: window.from,
      to: window.to,
      metrics: window.metrics,
    })),
    operations: run.operations.length,
    missedEntries: run.missedEntries.length,
    notes: run.notes.map((note) => note.code),
  };
}
