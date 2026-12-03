import type { IndicatorSpec } from "@fetha/contracts";
import type { EngineError } from "../../api";
import { invalidInput } from "../errors";
import { warmUpCandleCount } from "../indicator-warm-up";
import { invariant } from "../invariant";

// The loop recomputes each distinct reading from its whole trailing window at every bar
// (ADR-0048), so a run costs bars x the sum of the windows, each weighted by its kind's cost per
// window candle: roughly one unit a microsecond, measured on 2026-12-03 as the worst cost per
// window candle at any length from 1 to 500, which for short windows is mostly the fixed cost of
// one reading. The budget keeps the worst admitted run near two minutes on one core, under the
// route's `maxDuration` of 300 s.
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
      return 8;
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
