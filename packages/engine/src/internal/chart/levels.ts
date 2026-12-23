import type Decimal from "decimal.js";
import { chartReadingThresholds } from "../../api";
import { assertDefined } from "../invariant";
import type { ChartBar } from "./chart-series";
import { isWithinTolerance, type Swing } from "./swings";

export type Level = {
  price: Decimal;
  low: Decimal;
  high: Decimal;
  // Positions of the sessions the price turned at, ascending.
  turns: number[];
};

type Cluster = { from: number; to: number; turns: number[] };

// Swings of either kind, grouped by price: the group with the most turns first (the one turned at
// last on a tie, then the lowest), then the same on each side of it, so two levels never overlap.
export function findLevels(
  swings: readonly Swing[],
  tolerance: string = chartReadingThresholds.priceTolerance,
): Level[] {
  const sorted = [...swings].sort((a, b) => a.price.comparedTo(b.price) || a.position - b.position);
  const reach = reachOf(sorted, tolerance);
  const levels: Level[] = [];
  const split = (from: number, to: number): void => {
    const best = strongestCluster(sorted, reach, from, to);
    if (best === null) return;
    split(from, best.from - 1);
    levels.push(levelOf(sorted.slice(best.from, best.to + 1), best.turns));
    split(best.to + 1, to);
  };
  split(0, sorted.length - 1);
  return levels;
}

// For each swing, the last one whose price is still within tolerance of its own.
function reachOf(sorted: readonly Swing[], tolerance: string): number[] {
  const reach: number[] = [];
  let to = 0;
  for (const [from, swing] of sorted.entries()) {
    to = Math.max(to, from);
    let next = sorted[to + 1];
    while (next && isWithinTolerance(swing.price, next.price, tolerance)) {
      to += 1;
      next = sorted[to + 1];
    }
    reach.push(to);
  }
  return reach;
}

function strongestCluster(
  sorted: readonly Swing[],
  reach: readonly number[],
  first: number,
  last: number,
): Cluster | null {
  let best: Cluster | null = null;
  for (let from = first; from <= last; from += 1) {
    const to = Math.min(last, assertDefined(reach[from], "levels: reach of a swing"));
    const sessions = new Set(sorted.slice(from, to + 1).map((s) => s.position));
    if (sessions.size < chartReadingThresholds.levelTurns) continue;
    const turns = [...sessions].sort((a, b) => a - b);
    if (best === null || isStronger(turns, best.turns)) best = { from, to, turns };
  }
  return best;
}

function isStronger(turns: readonly number[], than: readonly number[]): boolean {
  if (turns.length !== than.length) return turns.length > than.length;
  return (
    assertDefined(turns.at(-1), "levels: last turn") >
    assertDefined(than.at(-1), "levels: last turn")
  );
}

function levelOf(swings: readonly Swing[], turns: number[]): Level {
  const prices = swings.map((s) => s.price);
  const low = assertDefined(prices[0], "levels: lowest price");
  const total = prices.slice(1).reduce((sum, price) => sum.add(price), low);
  return {
    price: total.div(prices.length),
    low,
    high: assertDefined(prices.at(-1), "levels: highest price"),
    turns,
  };
}

// A test comes from the far side of the level and is not closed through: the close before it
// stood clear of the zone, the session reached into it, and its close did not leave on the other
// side.
export function levelTest(
  level: Level,
  previous: Pick<ChartBar, "close"> | undefined,
  bar: Pick<ChartBar, "high" | "low" | "close">,
): "support_test" | "resistance_test" | null {
  if (!previous) return null;
  if (previous.close.gt(level.high) && bar.low.lte(level.high) && bar.close.gte(level.low))
    return "support_test";
  if (previous.close.lt(level.low) && bar.high.gte(level.low) && bar.close.lte(level.high))
    return "resistance_test";
  return null;
}
