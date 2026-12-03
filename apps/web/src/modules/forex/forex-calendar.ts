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
