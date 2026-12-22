import Decimal from "decimal.js";
import { chartReadingThresholds, type ChartDirection } from "../../api";
import type { ChartBar, ChartBars } from "./chart-series";

export type Breakout = {
  direction: ChartDirection;
  level: Decimal;
  volumeRatio: Decimal | null;
};

const { breakoutSessions } = chartReadingThresholds;

// A close beyond every high, or below every low, of the `breakoutSessions` sessions before it: the
// `donchian_high` and `donchian_low` indicators' own channel, which excludes the session read.
// Like every channel reading (ADR-0050), null unless each of those sessions has a candle.
export function breakoutAt(bars: ChartBars, position: number): Breakout | null {
  const bar = bars[position];
  if (!bar) return null;
  const channel: ChartBar[] = [];
  for (let i = position - breakoutSessions; i < position; i += 1) {
    const earlier = bars[i];
    if (!earlier) return null;
    channel.push(earlier);
  }
  const { close } = bar;
  if (channel.every((b) => close.gt(b.high)))
    return {
      direction: "up",
      level: Decimal.max(...channel.map((b) => b.high)),
      volumeRatio: volumeRatioOf(bar, channel),
    };
  if (channel.every((b) => close.lt(b.low)))
    return {
      direction: "down",
      level: Decimal.min(...channel.map((b) => b.low)),
      volumeRatio: volumeRatioOf(bar, channel),
    };
  return null;
}

function volumeRatioOf(bar: ChartBar, channel: readonly ChartBar[]): Decimal | null {
  const total = channel.reduce((sum, b) => sum.add(b.quantity), new Decimal(0));
  return total.isZero() ? null : bar.quantity.mul(channel.length).div(total);
}
