import { describe, expect, it } from "vitest";
import {
  conditionIndicators,
  type DecimalString,
  type ForexExitRule,
  type ForexSideRules,
  type IndicatorSpec,
} from "@fetha/contracts";

import { forexStrategyCatalog } from "./strategy-catalog";

// The engine refuses a run whose indicator work (the bars it walks x each reading's window,
// weighted by kind) is over its budget, before computing a reading. Running each reference over
// MAX_FOREX_BACKTEST_BARS walked bars to prove it fits would compute about 80 s of readings, so
// the proof is split: `forex-reading-work.test.ts` in the engine admits exactly these readings
// at MAX_FOREX_BACKTEST_BARS walked bars, and this file holds the catalog to them.
const ATR_20: IndicatorSpec = { kind: "atr", length: 20 };
const BOLLINGER = { length: 20, deviations: "2" as DecimalString };
const READINGS_ADMITTED_BY_THE_ENGINE: Record<string, IndicatorSpec[]> = {
  "fx-trend-sma-50-200": [{ kind: "sma", length: 50 }, { kind: "sma", length: 200 }, ATR_20],
  "fx-donchian-20-10": [
    { kind: "donchian_high", length: 20 },
    { kind: "donchian_low", length: 20 },
    { kind: "donchian_high", length: 10 },
    { kind: "donchian_low", length: 10 },
    ATR_20,
  ],
  "fx-bollinger-rsi-revert": [
    { kind: "bollinger_lower", ...BOLLINGER },
    { kind: "bollinger_upper", ...BOLLINGER },
    { kind: "rsi", length: 14 },
    { kind: "adx", length: 14 },
    { kind: "sma", length: 20 },
    ATR_20,
  ],
};

function exitReadings(rule: ForexExitRule): IndicatorSpec[] {
  switch (rule.kind) {
    case "stop":
    case "target":
      switch (rule.level.kind) {
        case "atr":
          return [{ kind: "atr", length: rule.level.length }];
        case "indicator":
          return [rule.level.indicator];
        case "pips":
          return [];
      }
      break;
    case "condition":
      return conditionIndicators(rule.condition);
    case "opposite_signal":
    case "time":
      return [];
  }
}

const keyOf = (spec: IndicatorSpec): string => JSON.stringify(spec, Object.keys(spec).sort());

const distinct = (specs: IndicatorSpec[]): string[] => [...new Set(specs.map(keyOf))].sort();

function sideReadings(side: ForexSideRules | undefined): IndicatorSpec[] {
  return side ? [...conditionIndicators(side.entry), ...side.exit.flatMap(exitReadings)] : [];
}

describe("the reference strategies fit the engine's indicator work budget", () => {
  it.each(forexStrategyCatalog.map((entry) => [entry.id, entry] as const))(
    "%s reads exactly the readings the engine admits over MAX_FOREX_BACKTEST_BARS walked bars",
    (id, entry) => {
      const { long, short } = entry.definition;
      expect(distinct([...sideReadings(long), ...sideReadings(short)])).toEqual(
        distinct(READINGS_ADMITTED_BY_THE_ENGINE[id] ?? []),
      );
    },
  );
});
