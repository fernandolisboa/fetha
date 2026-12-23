import Decimal from "decimal.js";
import type { DecimalString, Ticker } from "@fetha/contracts";
import {
  relativeStrengthThresholds,
  type RankedStrength,
  type RelativeStrengthExclusion,
  type RelativeStrengthGroup,
} from "../../api";
import type { ChartBars } from "../chart/chart-series";
import { RATIO_SCALE, parseDecimal, toDecimalString } from "../decimal";
import { assertDefined } from "../invariant";
import { codeUnitCompare } from "../order";

const {
  formationSessions,
  skippedSessions,
  maximumAge,
  minimumTradedShare,
  groups,
  minimumRanked,
} = relativeStrengthThresholds;
const windowSessions = formationSessions + 1;
const minimumTradedSessions = new Decimal(minimumTradedShare).mul(windowSessions);

export type Momentum = { momentum: DecimalString } | { reason: RelativeStrengthExclusion };
export type TickerMomentum = { ticker: Ticker; momentum: DecimalString };

type Close = { segment: ChartBars; price: Decimal };

// One ticker's twelve-month momentum at a calendar position, from its bars by position in the
// segments `buildChartSeries` cuts them in: two closes of different segments have a jump that
// interrupts between them.
export function momentumAt(segments: readonly ChartBars[], session: number): Momentum {
  if (session < formationSessions) return { reason: "short_history" };
  if (closeAt(segments, session) === null) return { reason: "no_recent_price" };
  const from = closeAt(segments, session - formationSessions);
  const to = closeAt(segments, session - skippedSessions);
  if (from === null || to === null) return { reason: "short_history" };
  if (tradedSessions(segments, session) < minimumTradedSessions.toNumber()) {
    return { reason: "thin_trading" };
  }
  if (from.segment !== to.segment) return { reason: "price_jump" };
  return { momentum: toDecimalString(to.price.div(from.price).sub(1), RATIO_SCALE) };
}

// The newest close at `position` or up to `maximumAge` sessions before it.
function closeAt(segments: readonly ChartBars[], position: number): Close | null {
  for (let at = position; at >= Math.max(0, position - maximumAge); at -= 1) {
    for (const segment of segments) {
      const bar = segment[at];
      if (bar) return { segment, price: bar.close };
    }
  }
  return null;
}

function tradedSessions(segments: readonly ChartBars[], session: number): number {
  let traded = 0;
  for (let at = session - formationSessions; at <= session; at += 1) {
    if (segments.some((segment) => segment[at] !== undefined)) traded += 1;
  }
  return traded;
}

export function rankMomentums(momentums: readonly TickerMomentum[]): {
  ranked: RankedStrength[];
  median: DecimalString | null;
} {
  const sorted = [...momentums].sort(
    (a, b) =>
      parseDecimal(b.momentum).comparedTo(parseDecimal(a.momentum)) ||
      codeUnitCompare(a.ticker, b.ticker),
  );
  const count = sorted.length;
  const size = count < minimumRanked ? null : Math.floor(count / groups);
  const groupOf = (index: number): RelativeStrengthGroup | null => {
    if (size === null) return null;
    if (index < size) return "strongest";
    return index < count - size ? "middle" : "weakest";
  };
  return {
    ranked: sorted.map(({ ticker, momentum }, index) => ({
      ticker,
      momentum,
      rank: index + 1,
      group: groupOf(index),
    })),
    median: medianOf(sorted),
  };
}

function medianOf(sorted: readonly TickerMomentum[]): DecimalString | null {
  if (sorted.length === 0) return null;
  const at = (index: number): Decimal =>
    parseDecimal(assertDefined(sorted[index], "relative-strength: median").momentum);
  const lower = at(Math.floor((sorted.length - 1) / 2));
  const upper = at(Math.floor(sorted.length / 2));
  return toDecimalString(lower.add(upper).div(2), RATIO_SCALE);
}
