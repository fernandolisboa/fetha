import Decimal from "decimal.js";
import type { DecimalString, IndicatorSpec } from "@fetha/contracts";
import type { Candle } from "../../api";
import { indicatorSpecKey } from "../collect-indicator-specs";
import { parseDecimal, toDecimalString } from "../decimal";
import { warmUpCandleCount } from "../indicator-warm-up";
import { lastRecursiveValue } from "../indicators-computation";
import { bollingerLower, bollingerUpper } from "../indicators/bollinger";
import { donchianHigh, donchianLow } from "../indicators/donchian";
import { sma } from "../indicators/sma";
import type { PriceBar } from "../indicators/atr";
import { invariant } from "../invariant";

const parsedBars = new WeakMap<readonly Candle[], PriceBar[]>();

function priceBarsOf(bars: readonly Candle[]): PriceBar[] {
  let parsed = parsedBars.get(bars);
  if (!parsed) {
    parsed = bars.map((bar) => ({
      high: parseDecimal(bar.high),
      low: parseDecimal(bar.low),
      close: parseDecimal(bar.close),
    }));
    parsedBars.set(bars, parsed);
  }
  return parsed;
}

function priceReading(value: Decimal | null, scale: number): DecimalString | null {
  return value ? toDecimalString(value, scale) : null;
}

// ADR-0089 section 5 ("Readings"): a forex reading counts bars present in `bars`, not calendar
// sessions (ADR-0050's strict session window is a B3 rule, amended by scope for forex), and a
// recursive reading is computed over exactly the trailing `warmUpCandleCount` bars ending at
// `position`, with no fallback to a shorter history (#239, ADR-0048). Both kinds are therefore
// `null` under the same rule: fewer than `warmUpCandleCount` bars end at `position`. `iv_rank` has
// no forex meaning (section 2): a forex strategy's indicators never include it.
export function forexReadingAt(
  indicator: IndicatorSpec,
  bars: readonly Candle[],
  position: number,
  pipetteScale: number,
): DecimalString | null {
  invariant(indicator.kind !== "iv_rank", "forexReadingAt: iv_rank does not exist for forex");
  const needed = warmUpCandleCount(indicator);
  if (position + 1 < needed) return null;
  const window = priceBarsOf(bars).slice(position + 1 - needed, position + 1);
  switch (indicator.kind) {
    case "sma":
      return priceReading(
        sma(
          window.map((bar) => bar.close),
          indicator.length,
        ).at(-1) ?? null,
        pipetteScale,
      );
    case "donchian_high":
      return priceReading(donchianHigh(window, indicator.length).at(-1) ?? null, pipetteScale);
    case "donchian_low":
      return priceReading(donchianLow(window, indicator.length).at(-1) ?? null, pipetteScale);
    case "bollinger_upper":
      return priceReading(
        bollingerUpper(
          window.map((bar) => bar.close),
          indicator.length,
          parseDecimal(indicator.deviations),
        ).at(-1) ?? null,
        pipetteScale,
      );
    case "bollinger_lower":
      return priceReading(
        bollingerLower(
          window.map((bar) => bar.close),
          indicator.length,
          parseDecimal(indicator.deviations),
        ).at(-1) ?? null,
        pipetteScale,
      );
    case "ema":
    case "rsi":
    case "atr":
    case "adx":
      return lastRecursiveValue(indicator.kind, indicator.length, window, pipetteScale);
  }
}

// Every distinct spec's reading at `position`, computed once each (ADR-0089 section 5): the bar
// loop evaluates every side's entry and exit conditions at the same bar, which can repeat the
// same spec across conditions, so slice 3 asks for them all through one map lookup instead of
// recomputing a reading per occurrence.
export function forexReadingsAt(
  indicators: readonly IndicatorSpec[],
  bars: readonly Candle[],
  position: number,
  pipetteScale: number,
): ReadonlyMap<string, DecimalString | null> {
  const readings = new Map<string, DecimalString | null>();
  for (const indicator of indicators) {
    const key = indicatorSpecKey(indicator);
    if (readings.has(key)) continue;
    readings.set(key, forexReadingAt(indicator, bars, position, pipetteScale));
  }
  return readings;
}
