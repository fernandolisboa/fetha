import { latestClosedHourlyBar } from "./forex-calendar";
import type { ForexPair } from "./forex-types";

const HOUR_MS = 60 * 60 * 1000;

// Both providers cap one request at 5000 bars: a first fetch asks for that many hourly bars,
// about ten months of forex hours.
export const MAX_BARS_PER_REQUEST = 5000;

export interface QuotaLimits {
  perMinute: number;
  perDay: number;
}

// Twelve Data Basic, the free plan: one credit per symbol per request (twelvedata.com/pricing).
export const TWELVE_DATA_BASIC_LIMITS: QuotaLimits = { perMinute: 8, perDay: 800 };

export interface QuotaUsage {
  lastMinute: number;
  today: number;
}

export interface PairState {
  pair: ForexPair;
  latestBar: Date | null;
}

export interface RefreshPlan {
  fetch: { pair: ForexPair; bars: number }[];
  fresh: ForexPair[];
  deferred: ForexPair[];
}

function barsToAsk(latestBar: Date | null, now: Date): number {
  if (latestBar === null) return MAX_BARS_PER_REQUEST;
  // Wall-clock hours since the stored bar, plus the stored bar itself and the one still forming:
  // an upper bound, since weekend hours have no bars.
  const hours = Math.ceil((now.getTime() - latestBar.getTime()) / HOUR_MS) + 1;
  return Math.min(Math.max(hours, 2), MAX_BARS_PER_REQUEST);
}

// Which pairs a refresh fetches now: none already holding the newest closed hourly bar, the
// stalest first, and never more than the plan's credits left this minute and today (`limits`
// null: a provider with no per-request quota worth planning around).
export function planRefresh(
  pairs: readonly PairState[],
  now: Date,
  usage: QuotaUsage,
  limits: QuotaLimits | null,
): RefreshPlan {
  const newest = latestClosedHourlyBar(now).getTime();
  const fresh = pairs.filter((p) => p.latestBar !== null && p.latestBar.getTime() >= newest);
  const stale = pairs
    .filter((p) => p.latestBar === null || p.latestBar.getTime() < newest)
    .sort((a, b) => (a.latestBar?.getTime() ?? -Infinity) - (b.latestBar?.getTime() ?? -Infinity));
  const credits =
    limits === null
      ? stale.length
      : Math.max(
          0,
          Math.min(limits.perMinute - usage.lastMinute, limits.perDay - usage.today, stale.length),
        );
  return {
    fetch: stale
      .slice(0, credits)
      .map((p) => ({ pair: p.pair, bars: barsToAsk(p.latestBar, now) })),
    fresh: fresh.map((p) => p.pair),
    deferred: stale.slice(credits).map((p) => p.pair),
  };
}
