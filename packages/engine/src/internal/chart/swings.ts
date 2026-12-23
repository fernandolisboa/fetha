import type Decimal from "decimal.js";
import { chartReadingThresholds, type ChartSwingKind } from "../../api";
import type { ChartBar } from "./chart-series";

export type Swing = {
  kind: ChartSwingKind;
  position: number;
  price: Decimal;
  // The first later session that went past the swing, null while none has.
  exceededAt: number | null;
};

const { swingSessions } = chartReadingThresholds;

// What a swing is read from: a candle, or a rate standing in for both its extremes.
export type Extremes = readonly (Pick<ChartBar, "high" | "low"> | undefined)[];

// A swing is known only at the close of its last confirming session.
export function confirmedAt(swing: Swing): number {
  return swing.position + swingSessions;
}

// The swings a lookback starting at `from` holds once session `at` has closed: both the bars
// before a swing and the ones confirming it have to be inside, so what a window shows never
// depends on bars outside it.
export function swingsWithin(swings: readonly Swing[], from: number, at: number): Swing[] {
  return swings.filter((s) => s.position - swingSessions >= from && confirmedAt(s) <= at);
}

// Oldest first. A run of equal extremes is one swing, at its first bar.
export function findSwings(bars: Extremes): Swing[] {
  const swings: Swing[] = [];
  for (let position = swingSessions; position + swingSessions < bars.length; position += 1) {
    for (const kind of ["high", "low"] as const) {
      const price = bars[position]?.[kind];
      if (price && isSwing(bars, position, kind, price))
        swings.push({ kind, position, price, exceededAt: exceededAt(bars, position, kind, price) });
    }
  }
  return swings;
}

function isSwing(bars: Extremes, position: number, kind: ChartSwingKind, price: Decimal): boolean {
  for (let distance = 1; distance <= swingSessions; distance += 1) {
    const before = bars[position - distance]?.[kind];
    const after = bars[position + distance]?.[kind];
    if (!before || !after) return false;
    if (before.equals(price)) return false;
    if (isBeyond(before, price, kind) || isBeyond(after, price, kind)) return false;
  }
  return true;
}

function exceededAt(
  bars: Extremes,
  from: number,
  kind: ChartSwingKind,
  price: Decimal,
): number | null {
  for (let position = from + 1; position < bars.length; position += 1) {
    const later = bars[position]?.[kind];
    if (later && isBeyond(later, price, kind)) return position;
  }
  return null;
}

// Further out in the swing's own direction: higher for a high, lower for a low.
export function isBeyond(a: Decimal, b: Decimal, kind: ChartSwingKind): boolean {
  return kind === "high" ? a.gt(b) : a.lt(b);
}

// Lo, Mamaysky and Wang's "within 1.5 percent of their average", without the division.
export function isWithinTolerance(
  a: Decimal,
  b: Decimal,
  tolerance: string = chartReadingThresholds.priceTolerance,
): boolean {
  return a.sub(b).abs().lte(a.add(b).mul(tolerance));
}
