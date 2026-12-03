import { forexCandleSlots, latestClosedHourlyBar } from "./forex-calendar";
import {
  MAX_BARS_PER_REQUEST,
  type HourlyBarsRequest,
  type QuotaLimits,
} from "./forex-data-provider";
import type { ForexPair } from "./forex-types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const HISTORY_DAYS = 730;
const HISTORY_MONTHS = 24;
// 290 calendar days hold at most 290 / 7 x 120 = 4,971 forex hours, under the 5,000-bar cap of
// both providers (docs/adr/0090 section 4), so one range request never comes back truncated.
export const RANGE_WINDOW_DAYS = 290;

export interface QuotaUsage {
  lastMinute: number;
  today: number;
}

export interface PairState {
  pair: ForexPair;
  latestBar: Date | null;
  oldestBar: Date | null;
  exhausted: boolean;
}

export type QuotaReason = "quota_minute" | "quota_day";
export type RequestPurpose = "forward" | "backfill";

export interface PlannedRequest {
  pair: ForexPair;
  purpose: RequestPurpose;
  request: HourlyBarsRequest;
}

export interface RefreshPlan {
  requests: PlannedRequest[];
  fresh: ForexPair[];
  deferred: { pair: ForexPair; purpose: RequestPurpose; reason: QuotaReason }[];
}

export interface PairHistory {
  months: number;
  complete: boolean;
}

export function historyStart(now: Date): Date {
  return new Date(now.getTime() - HISTORY_DAYS * DAY_MS);
}

function firstHourAtOrAfter(at: Date): Date {
  const slot = forexCandleSlots(at, new Date(at.getTime() + 7 * DAY_MS), "60m").find(
    (candidate) => Date.parse(candidate.open) >= at.getTime(),
  );
  if (!slot) throw new Error(`forex calendar: no hour after ${at.toISOString()}`);
  return new Date(Date.parse(slot.open));
}

function pastCap(state: PairState, now: Date): boolean {
  return state.latestBar === null || state.latestBar.getTime() < historyStart(now).getTime();
}

function reachesCap(oldestBar: Date, now: Date): boolean {
  return oldestBar.getTime() <= firstHourAtOrAfter(historyStart(now)).getTime();
}

export function pairHistory(state: PairState, now: Date): PairHistory {
  if (state.oldestBar === null || pastCap(state, now)) return { months: 0, complete: false };
  if (reachesCap(state.oldestBar, now)) return { months: HISTORY_MONTHS, complete: true };
  const months = Math.floor(
    ((now.getTime() - state.oldestBar.getTime()) * HISTORY_MONTHS) / (HISTORY_DAYS * DAY_MS),
  );
  return { months: Math.min(months, HISTORY_MONTHS), complete: state.exhausted };
}

// A pair never fetched, or whose newest hour the prune would remove anyway, asks for a full page
// of the newest bars. A pair more than a page behind is caught up forward in range windows from
// its newest cached hour, so the cache never holds a hole. Otherwise the wall-clock hours since
// the stored bar, plus the stored bar itself and the one still forming: an upper bound, since
// weekend hours have no bars.
function forwardRequest(state: PairState, now: Date): HourlyBarsRequest {
  if (state.latestBar === null || pastCap(state, now)) {
    return { kind: "newest", count: MAX_BARS_PER_REQUEST };
  }
  const hours = Math.ceil((now.getTime() - state.latestBar.getTime()) / HOUR_MS) + 1;
  if (hours <= MAX_BARS_PER_REQUEST) return { kind: "newest", count: Math.max(hours, 2) };
  const newestClose = latestClosedHourlyBar(now).getTime() + HOUR_MS;
  return {
    kind: "range",
    from: state.latestBar,
    to: new Date(Math.min(state.latestBar.getTime() + RANGE_WINDOW_DAYS * DAY_MS, newestClose)),
  };
}

function backfillRequest(oldestBar: Date, now: Date): HourlyBarsRequest {
  const from = Math.max(
    historyStart(now).getTime(),
    oldestBar.getTime() - RANGE_WINDOW_DAYS * DAY_MS,
  );
  return { kind: "range", from: new Date(from), to: oldestBar };
}

function needsBackfill(state: PairState, now: Date): boolean {
  return (
    state.oldestBar !== null &&
    !state.exhausted &&
    !pastCap(state, now) &&
    !reachesCap(state.oldestBar, now)
  );
}

// What a refresh asks the provider now, never more than the plan's credits left this minute and
// today (`limits` null: a provider with no per-request quota worth planning around). Forward
// requests first, stalest first; then one backfill page per pair with the credits left, the pair
// with the least history first.
export function planRefresh(
  pairs: readonly PairState[],
  now: Date,
  usage: QuotaUsage,
  limits: QuotaLimits | null,
): RefreshPlan {
  const newest = latestClosedHourlyBar(now).getTime();
  const isFresh = (p: PairState) => p.latestBar !== null && p.latestBar.getTime() >= newest;
  const forward = pairs
    .filter((p) => !isFresh(p))
    .sort((a, b) => (a.latestBar?.getTime() ?? -Infinity) - (b.latestBar?.getTime() ?? -Infinity))
    .map((p): PlannedRequest => ({
      pair: p.pair,
      purpose: "forward",
      request: forwardRequest(p, now),
    }));
  const backfill = pairs
    .filter((p): p is PairState & { oldestBar: Date } => needsBackfill(p, now))
    .sort((a, b) => b.oldestBar.getTime() - a.oldestBar.getTime())
    .map((p): PlannedRequest => ({
      pair: p.pair,
      purpose: "backfill",
      request: backfillRequest(p.oldestBar, now),
    }));
  const wanted = [...forward, ...backfill];

  const minuteLeft = limits === null ? Infinity : limits.perMinute - usage.lastMinute;
  const dayLeft = limits === null ? Infinity : limits.perDay - usage.today;
  const credits = Math.max(0, Math.min(minuteLeft, dayLeft, wanted.length));
  const reason: QuotaReason = dayLeft <= minuteLeft ? "quota_day" : "quota_minute";
  return {
    requests: wanted.slice(0, credits),
    fresh: pairs.filter(isFresh).map((p) => p.pair),
    deferred: wanted
      .slice(credits)
      .map((entry) => ({ pair: entry.pair, purpose: entry.purpose, reason })),
  };
}

type TimedBar = { time: string };
type RangeWindow = { from: Date; to: Date };

// A backfill page that brings no hour strictly older than its window's end found the provider's
// oldest hour: true whether the provider's end bound is inclusive (the answer then repeats the
// cached hour at `to`) or exclusive (the answer is empty).
export function backfillExhausted(answer: readonly TimedBar[], window: RangeWindow): boolean {
  return !answer.some((bar) => Date.parse(bar.time) < window.to.getTime());
}

// A weekend plus a holiday: the longest stretch a provider may hold no hour after the cached one.
const JOIN_HOURS = 96;

// A forward window joins the cache when its answer holds an hour opening within JOIN_HOURS of the
// window's start (the newest cached hour); otherwise the key cannot bridge the cache to the present.
export function forwardJoins(answer: readonly TimedBar[], window: RangeWindow): boolean {
  const from = window.from.getTime();
  const limit = from + JOIN_HOURS * HOUR_MS;
  return answer.some((bar) => {
    const time = Date.parse(bar.time);
    return time >= from && time <= limit;
  });
}
