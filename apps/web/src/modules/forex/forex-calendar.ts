import { engine, type ForexCandleSlot } from "@fetha/engine";
import type { SessionDate } from "@fetha/contracts";

import type { ForexTimeframe } from "./forex-types";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function sessionDateOf(at: Date): SessionDate {
  return at.toISOString().slice(0, 10);
}

function slotsBetween(
  from: SessionDate,
  to: SessionDate,
  timeframe: ForexTimeframe,
): ForexCandleSlot[] | null {
  const result = engine.forexCalendar({ from, to, timeframe });
  return result.ok ? result.value.slots : null;
}

// For our own stored instants only: an instant whose UTC date is D belongs to session D or D + 1
// (ADR-0088 section 1), so two days of slack each side always cover the range, and a range the
// engine still rejects means the stored data is corrupt, which nothing here can recover from.
export function forexCandleSlots(
  from: Date,
  to: Date,
  timeframe: ForexTimeframe,
): ForexCandleSlot[] {
  const range = {
    from: sessionDateOf(new Date(from.getTime() - 2 * DAY_MS)),
    to: sessionDateOf(new Date(to.getTime() + 2 * DAY_MS)),
  };
  const slots = slotsBetween(range.from, range.to, timeframe);
  if (slots === null) throw new Error(`forex calendar rejected ${range.from}..${range.to}`);
  return slots;
}

// Provider timestamps are remote data: one engine call per distinct UTC date present, so an
// outlier date costs one small call instead of widening a single range to decades, and a date
// outside the engine's calendar simply holds no trading hour.
export function forexTradingHourSet(times: readonly Date[]): Set<number> {
  const dates = new Set(
    times.filter((at) => !Number.isNaN(at.getTime())).map((at) => sessionDateOf(at)),
  );
  const opens = new Set<number>();
  for (const date of dates) {
    const next = sessionDateOf(new Date(Date.parse(date) + DAY_MS));
    for (const slot of slotsBetween(date, next, "60m") ?? []) opens.add(Date.parse(slot.open));
  }
  return opens;
}

export function latestClosedHourlyBar(now: Date): Date {
  const slots = forexCandleSlots(new Date(now.getTime() - 7 * DAY_MS), now, "60m");
  const latest = slots.filter((slot) => Date.parse(slot.close) <= now.getTime()).at(-1);
  if (!latest) throw new Error(`forex calendar: no closed hour before ${now.toISOString()}`);
  return new Date(Date.parse(latest.open));
}

// The newest slot of any timeframe already closed at `now` (docs/adr/0090 section 5's "newest
// closed slot"), or null when the calendar holds none within the lookback (outside its range).
export function latestClosedForexSlot(
  now: Date,
  timeframe: ForexTimeframe,
): ForexCandleSlot | null {
  const slots = forexCandleSlots(new Date(now.getTime() - 7 * DAY_MS), now, timeframe);
  return slots.filter((slot) => Date.parse(slot.close) <= now.getTime()).at(-1) ?? null;
}

// The D1 trading session an arbitrary instant falls in, by the engine's own calendar: used to
// place a cached bar's instant on the session grid a backtest summary's period is expressed in
// (docs/adr/0090 section 10), regardless of the strategy's own timeframe.
export function sessionContaining(at: Date): SessionDate {
  const slots = forexCandleSlots(
    new Date(at.getTime() - DAY_MS),
    new Date(at.getTime() + DAY_MS),
    "D1",
  );
  const slot = slots.find(
    (candidate) =>
      Date.parse(candidate.open) <= at.getTime() && at.getTime() < Date.parse(candidate.close),
  );
  if (!slot) throw new Error(`forex calendar: no D1 session contains ${at.toISOString()}`);
  return slot.session;
}

// The D1 session of the earliest of a set of instants, or null for an empty set: used to find
// the period a clamped view's own candles actually start at (ADR-0089's "Clamp before calling",
// #415's follow-up), rather than reporting the unclamped plan's own `from`.
export function earliestSessionAmong(instants: readonly string[]): SessionDate | null {
  if (instants.length === 0) return null;
  const earliest = instants.reduce((min, at) => (at < min ? at : min), instants[0] as string);
  return sessionContaining(new Date(earliest));
}

// How many forex (D1) sessions separate two session dates, by the engine's own calendar
// (docs/adr/0090 section 10's "within 5 forex sessions" rule): 0 for the same session, the
// number of trading-day steps between them otherwise. A range the engine rejects is not failed
// open as "0 sessions apart" (which `isCurrentForexSummary` would then read as current and never
// recompute): it is `Infinity`, which fails every `<= N sessions` check a caller makes of it.
export function forexSessionsBetween(a: SessionDate, b: SessionDate): number {
  const [lo, hi] = a <= b ? [a, b] : [b, a];
  const slots = slotsBetween(lo, hi, "D1");
  if (slots === null) return Number.POSITIVE_INFINITY;
  const sessions = slots
    .map((slot) => slot.session)
    .filter((session) => session >= lo && session <= hi);
  return sessions.length === 0 ? 0 : sessions.length - 1;
}
