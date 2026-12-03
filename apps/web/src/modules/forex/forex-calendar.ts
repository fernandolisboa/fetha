import { engine, type ForexCandleSlot } from "@fetha/engine";
import type { SessionDate } from "@fetha/contracts";

import type { ForexTimeframe } from "./forex-types";

const HOUR_MS = 60 * 60 * 1000;

// A couple of UTC days of slack on each side of the instants a caller passes in is always
// enough to cover New York's offset from UTC and the weekend/holiday gaps the engine's own
// calendar already knows about (ADR-0088 section 1), without reimplementing New York time here.
const SESSION_PADDING_DAYS = 2;

function sessionDateOf(at: Date): SessionDate {
  return at.toISOString().slice(0, 10);
}

function shiftSessionDate(date: SessionDate, days: number): SessionDate {
  const shifted = new Date(`${date}T00:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

// `from`/`to` are always derived from our own instants with padding, so a range the engine
// rejects is a bug in this module, not a user-facing condition: there is nothing to recover.
export function forexCandleSlots(
  from: Date,
  to: Date,
  timeframe: ForexTimeframe,
): ForexCandleSlot[] {
  const input = {
    from: shiftSessionDate(sessionDateOf(from), -SESSION_PADDING_DAYS),
    to: shiftSessionDate(sessionDateOf(to), SESSION_PADDING_DAYS),
    timeframe,
  };
  const result = engine.forexCalendar(input);
  if (!result.ok) {
    throw new Error(`forex calendar rejected ${JSON.stringify(input)}: ${result.error.code}`);
  }
  return result.value.slots;
}

// A loop, not `Math.min(...values)`: a long cached series would overflow the argument stack.
export function spanOf(values: readonly number[]): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const value of values) {
    if (value < min) min = value;
    if (value > max) max = value;
  }
  return [min, max];
}

// The open, as epoch milliseconds, of every 60m slot covering `times`: a batch answer so a
// provider adapter filtering a page of candles asks the engine once, not once per candle.
export function forexTradingHourSet(times: readonly Date[]): Set<number> {
  if (times.length === 0) return new Set();
  const [first, last] = spanOf(times.map((at) => at.getTime()));
  const slots = forexCandleSlots(new Date(first), new Date(last), "60m");
  return new Set(slots.map((slot) => Date.parse(slot.open)));
}

export function isForexTradingHour(at: Date): boolean {
  return forexTradingHourSet([at]).has(at.getTime());
}

// The open of the newest 60m slot that has closed by `now`.
export function latestClosedHourlyBar(now: Date): Date {
  const slots = forexCandleSlots(new Date(now.getTime() - 7 * 24 * HOUR_MS), now, "60m");
  const closed = slots.filter((slot) => Date.parse(slot.close) <= now.getTime());
  const latest = closed.at(-1);
  if (!latest) throw new Error(`forex calendar: no closed hour before ${now.toISOString()}`);
  return new Date(Date.parse(latest.open));
}
