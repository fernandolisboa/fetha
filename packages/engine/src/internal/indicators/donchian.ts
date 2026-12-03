import Decimal from "decimal.js";
import type { PriceBar } from "./atr";

function channel(
  bars: readonly PriceBar[],
  length: number,
  pick: (window: readonly PriceBar[]) => Decimal,
): (Decimal | null)[] {
  return bars.map((_, i) => (i < length ? null : pick(bars.slice(i - length, i))));
}

export function donchianHigh(bars: readonly PriceBar[], length: number): (Decimal | null)[] {
  return channel(bars, length, (window) => Decimal.max(...window.map((b) => b.high)));
}

export function donchianLow(bars: readonly PriceBar[], length: number): (Decimal | null)[] {
  return channel(bars, length, (window) => Decimal.min(...window.map((b) => b.low)));
}
