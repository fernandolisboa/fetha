import Decimal from "decimal.js";
import type { DecimalString } from "@fetha/contracts";
import {
  expectedRangeThresholds,
  type ExpectedRangeDeviations,
  type ImpliedComparison,
} from "../../api";
import { RATIO_SCALE, toDecimalString } from "../decimal";

const { deviations, lookbackReturns, minimumReturns, minimumWindows } = expectedRangeThresholds;
const decay = Number(expectedRangeThresholds.decay);
const weights = Array.from({ length: lookbackReturns }, (_, age) => decay ** age);

// Indexed by position; undefined where there is no price. Positions never repeat across the
// segments of one series, and nothing is read across two of them.
export type PriceSegment = readonly (number | undefined)[];

type LogReturn = { from: number; to: number; squared: number };

// The daily volatility at each position that has one: the decay-weighted root mean square of the
// log returns that start and end inside the last `lookbackReturns + 1` positions, a return over n
// sessions counting as n of them (ADR-0102).
export function recentVolatilities(segments: readonly PriceSegment[]): (number | undefined)[] {
  const volatilities: (number | undefined)[] = [];
  for (const segment of segments) {
    const returns: LogReturn[] = [];
    let previous: { position: number; price: number } | null = null;
    segment.forEach((price, position) => {
      if (price === undefined) return;
      if (previous !== null) {
        const squared = Math.log(price / previous.price) ** 2;
        returns.push({ from: previous.position, to: position, squared });
      }
      previous = { position, price };
      volatilities[position] = volatilityAt(returns, position);
    });
  }
  return volatilities;
}

function volatilityAt(returns: readonly LogReturn[], position: number): number | undefined {
  let squares = 0;
  let sessions = 0;
  let count = 0;
  for (let i = returns.length - 1; i >= 0; i -= 1) {
    const r = returns[i];
    if (!r || r.from < position - lookbackReturns) break;
    const weight = weights[position - r.to] ?? 0;
    squares += weight * r.squared;
    sessions += weight * (r.to - r.from);
    count += 1;
  }
  return count < minimumReturns || squares === 0 ? undefined : Math.sqrt(squares / sessions);
}

// `spread` is one deviation of the log return over the horizon.
export function bandsAround(
  price: number,
  spread: number,
): { deviations: ExpectedRangeDeviations; low: number; high: number }[] {
  return deviations.map((k) => ({
    deviations: k,
    low: price * Math.exp(-k * spread),
    high: price * Math.exp(k * spread),
  }));
}

export type RangeTest = { position: number; volatility: number; move: number };

// Every session with a range and a price exactly `horizon` sessions later in its own segment,
// oldest first; `move` is the log return between them.
export function rangeTests(
  segments: readonly PriceSegment[],
  volatilities: readonly (number | undefined)[],
  horizon: number,
): RangeTest[] {
  const tests: RangeTest[] = [];
  for (const segment of segments) {
    segment.forEach((price, position) => {
      const volatility = volatilities[position];
      const later = segment[position + horizon];
      if (price === undefined || volatility === undefined || later === undefined) return;
      tests.push({ position, volatility, move: Math.log(later / price) });
    });
  }
  return tests;
}

export function isInside(
  test: { volatility: number; move: number },
  k: ExpectedRangeDeviations,
  horizon: number,
): boolean {
  return Math.abs(test.move) <= k * test.volatility * Math.sqrt(horizon);
}

export function recordOf(
  tests: readonly RangeTest[],
  horizon: number,
): {
  first: number;
  last: number;
  sessions: number;
  windows: number;
  inside: { deviations: ExpectedRangeDeviations; share: number }[];
} | null {
  const first = tests[0]?.position;
  const last = tests.at(-1)?.position;
  if (first === undefined || last === undefined) return null;
  const windows = separateWindows(tests, horizon);
  if (windows < minimumWindows) return null;
  return {
    first,
    last,
    sessions: tests.length,
    windows,
    inside: deviations.map((k) => ({
      deviations: k,
      share: tests.filter((test) => isInside(test, k, horizon)).length / tests.length,
    })),
  };
}

// Counted over the tests themselves: the span would also count sessions no test covers.
function separateWindows(tests: readonly RangeTest[], horizon: number): number {
  let windows = 0;
  let next = -Infinity;
  for (const { position } of tests) {
    if (position < next) continue;
    windows += 1;
    next = position + horizon;
  }
  return windows;
}

// The label is read off the ratio as reported, so the two never disagree.
export function comparisonOf(
  impliedVolatility: string,
  recentVolatility: number,
): { ratio: DecimalString; comparison: ImpliedComparison } {
  const ratio = toDecimalString(new Decimal(impliedVolatility).div(recentVolatility), RATIO_SCALE);
  const comparison = new Decimal(ratio).gte(expectedRangeThresholds.impliedHigherRatio)
    ? "higher"
    : new Decimal(ratio).lte(expectedRangeThresholds.impliedLowerRatio)
      ? "lower"
      : "similar";
  return { ratio, comparison };
}
