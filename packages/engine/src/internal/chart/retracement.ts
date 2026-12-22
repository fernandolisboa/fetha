import Decimal from "decimal.js";
import { chartReadingThresholds, type ChartDirection } from "../../api";
import type { ChartBars } from "./chart-series";
import { isBeyond, type Swing } from "./swings";

export type Retracement = {
  direction: ChartDirection;
  start: Swing;
  end: Swing;
  retraced: Decimal;
};

const [shallowest, , deepest] = chartReadingThresholds.retracementRatios;

// The swing measured runs between the highest swing high and the lowest swing low of the
// lookback, toward whichever came last, for as long as no later session goes past either: past
// the end the move has not finished, past the start it has been undone.
export function retracementAt(
  bars: ChartBars,
  swings: readonly Swing[],
  position: number,
): Retracement | null {
  const high = extreme(swings, "high");
  const low = extreme(swings, "low");
  const close = bars[position]?.close;
  if (!high || !low || !close || high.position === low.position) return null;
  if (isExceeded(high, position) || isExceeded(low, position)) return null;
  const direction = high.position > low.position ? "up" : "down";
  const [start, end] = direction === "up" ? [low, high] : [high, low];
  return {
    direction,
    start,
    end,
    retraced: end.price.sub(close).div(end.price.sub(start.price)),
  };
}

function extreme(swings: readonly Swing[], kind: Swing["kind"]): Swing | null {
  let found: Swing | null = null;
  for (const swing of swings) {
    if (swing.kind !== kind) continue;
    if (found === null || !isBeyond(found.price, swing.price, kind)) found = swing;
  }
  return found;
}

function isExceeded({ exceededAt }: Swing, by: number): boolean {
  return exceededAt !== null && exceededAt <= by;
}

export function isInRetracementZone(retracement: Retracement): boolean {
  return retracement.retraced.gte(shallowest) && retracement.retraced.lte(deepest);
}

export function retracementPrice(retracement: Retracement, ratio: string): Decimal {
  const { start, end } = retracement;
  return end.price.sub(end.price.sub(start.price).mul(new Decimal(ratio)));
}
