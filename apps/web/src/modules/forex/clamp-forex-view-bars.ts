import type { ForexPair, ForexTimeframe } from "@fetha/contracts";
import type { MarketView } from "@fetha/engine";

// ADR-0089's "Left to #415", "Clamp before calling": the bar query is capped at
// `MAX_FOREX_BACKTEST_BARS`, warm-up included, before the engine ever sees it. A full 730-day
// cache never reaches the cap on its own (ADR-0090 section 1: about 12,430 hourly bars, the
// richest case), so this never actually trims anything in production; it exists so a summary run
// is bounded by construction rather than by that invariant holding forever. Only the pair's own
// candles at its strategy timeframe are clamped: a conversion candidate's hourly series is
// smaller by the same bound and untouched.
export function clampForexViewBars(
  view: MarketView,
  pair: ForexPair,
  timeframe: ForexTimeframe,
  maxBars: number,
): MarketView {
  const own = view.candles.filter(
    (candle) => candle.ticker === pair && candle.timeframe === timeframe,
  );
  if (own.length <= maxBars) return view;
  const kept = new Set(own.slice(own.length - maxBars).map((candle) => candle.asOf));
  return {
    ...view,
    candles: view.candles.filter(
      (candle) => candle.ticker !== pair || candle.timeframe !== timeframe || kept.has(candle.asOf),
    ),
  };
}
