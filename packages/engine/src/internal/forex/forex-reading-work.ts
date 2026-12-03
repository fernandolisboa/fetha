import type { IndicatorSpec } from "@fetha/contracts";
import type { EngineError } from "../../api";
import { invalidInput } from "../errors";
import { warmUpCandleCount } from "../indicator-warm-up";
import { invariant } from "../invariant";

// The loop recomputes each distinct reading from its whole trailing window at every bar
// (ADR-0048), so a run costs the bars it walks x the sum of the windows, each weighted by its
// kind's cost per window candle. Measured on 2026-12-03 on one core of the reference machine, the
// worst cost of a unit is about one microsecond: 0.4 to 1.0 for a reading alone at any length from
// 1 to 500 (short windows are mostly the fixed cost of one reading), 0.5 to 0.8 inside a run. The
// slowest admitted run measured, rsi(1..21) over 20,000 walked 60m bars (110.9M units), took 85 s,
// under the route's `maxDuration` of 300 s.
export const READING_WORK_BUDGET = 120_000_000;

function weight(indicator: IndicatorSpec): number {
  switch (indicator.kind) {
    case "donchian_high":
    case "donchian_low":
      return 1;
    case "ema":
      return 2;
    case "sma":
    case "atr":
    case "rsi":
      return 4;
    case "bollinger_upper":
    case "bollinger_lower":
      return 12;
    case "adx":
      return 24;
    case "iv_rank":
      invariant(false, "readingWorkPerBar: iv_rank does not exist for forex");
  }
}

export function readingWorkPerBar(indicators: readonly IndicatorSpec[]): number {
  return indicators.reduce(
    (work, indicator) => work + warmUpCandleCount(indicator) * weight(indicator),
    0,
  );
}

export function readingWorkError(
  indicators: readonly IndicatorSpec[],
  barCount: number,
): EngineError | null {
  return barCount * readingWorkPerBar(indicators) <= READING_WORK_BUDGET
    ? null
    : invalidInput(
        "config.strategy.definition",
        "the run's indicator work exceeds what one run may compute: use a shorter period, a longer timeframe or shorter indicators",
      );
}
