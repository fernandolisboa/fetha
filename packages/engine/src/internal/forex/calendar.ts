import type { ForexTimeframe, Instant, SessionDate } from "@fetha/contracts";
import type { ForexCandleSlot, TradingSession } from "../../api";
import { isAfter, isAtOrBefore } from "../instant";
import {
  addDays,
  isUsWeekday,
  newYork17ToInstant,
  rolloverWeekdayOf,
  type RolloverWeekday,
} from "./us-eastern";

// ADR-0088 section 1: a session exists for every Monday-to-Friday date other than 25 December
// and 1 January (the dates OANDA lists the market as shut for). It opens at 17:00 New York on
// the calendar day before and closes at 17:00 New York on the date itself.
export function forexSessionExists(date: SessionDate): boolean {
  if (!isUsWeekday(date)) return false;
  const monthDay = date.slice(5, 10);
  return monthDay !== "12-25" && monthDay !== "01-01";
}

export function forexSessionForDate(date: SessionDate): TradingSession | null {
  if (!forexSessionExists(date)) return null;
  return { date, open: newYork17ToInstant(addDays(date, -1)), close: newYork17ToInstant(date) };
}

// Every existing session with `from <= date <= to`, ascending. Walking one calendar day at a
// time keeps this correct without a separate "next business day" rule, and stays cheap for the
// spans (a few years at most) a caller actually asks for.
export function forexSessionsInRange(from: SessionDate, to: SessionDate): TradingSession[] {
  const sessions: TradingSession[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const session = forexSessionForDate(date);
    if (session) sessions.push(session);
  }
  return sessions;
}

const HOUR_MS = 3_600_000;

function addHoursToInstant(instant: Instant, hours: number): Instant {
  return new Date(Date.parse(instant) + hours * HOUR_MS).toISOString();
}

function slicedSlots(
  session: TradingSession,
  hoursPerSlot: number,
  count: number,
): ForexCandleSlot[] {
  return Array.from({ length: count }, (_, i) => ({
    session: session.date,
    open: addHoursToInstant(session.open, i * hoursPerSlot),
    close: addHoursToInstant(session.open, (i + 1) * hoursPerSlot),
  }));
}

// D1 is the session itself; 240m cuts it into six four-hour slices, 60m into twenty-four
// one-hour slices, each carrying the session it belongs to (ADR-0088 section 1).
export function forexCandleSlotsOf(
  session: TradingSession,
  timeframe: ForexTimeframe,
): ForexCandleSlot[] {
  switch (timeframe) {
    case "D1":
      return [{ session: session.date, open: session.open, close: session.close }];
    case "240m":
      return slicedSlots(session, 4, 6);
    case "60m":
      return slicedSlots(session, 1, 24);
  }
}

export function forexCandleSlotsInRange(
  sessions: readonly TradingSession[],
  timeframe: ForexTimeframe,
): ForexCandleSlot[] {
  return sessions.flatMap((session) => forexCandleSlotsOf(session, timeframe));
}

// The latest session whose open is at or before `instant` (ADR-0088 section 1): an instant
// exactly at 17:00 belongs to the session that opens then, and a weekend instant belongs to
// Friday's session. A session's own open is at most one calendar day before its date, so the
// correct date is never more than a couple of days behind the instant's own UTC date; the extra
// margin below only guards the rare year-end runs where two holiday sessions fall back to back.
export function forexSessionOfInstant(instant: Instant): TradingSession {
  const upperBoundDate = addDays(instant.slice(0, 10), 3);
  for (let back = 0; back <= 14; back += 1) {
    const candidateDate = addDays(upperBoundDate, -back);
    const session = forexSessionForDate(candidateDate);
    if (session && isAtOrBefore(session.open, instant)) return session;
  }
  throw new Error(`forex calendar: no session opens at or before ${instant}`);
}

export type Rollover = { at: Instant; weekday: RolloverWeekday };

// Every Monday-to-Friday 17:00 New York instant `r` with `after < r <= upTo`, holiday or not
// (ADR-0088 sections 1 and 6), ascending.
export function forexRolloversInRange(after: Instant, upTo: Instant): Rollover[] {
  if (isAtOrBefore(upTo, after)) return [];
  const rollovers: Rollover[] = [];
  let date = addDays(after.slice(0, 10), -1);
  for (;;) {
    date = addDays(date, 1);
    if (!isUsWeekday(date)) continue;
    const at = newYork17ToInstant(date);
    if (isAfter(at, upTo)) break;
    if (isAfter(at, after)) rollovers.push({ at, weekday: rolloverWeekdayOf(date) });
  }
  return rollovers;
}

// Whether any forex session closes in `after < close <= upTo` (ADR-0088 section 5's stale
// rule): a session's close is exactly its date's rollover, so this is a rollover whose date is
// not a skipped holiday. It stops at the first close past `after` instead of listing every
// rollover up to `upTo`: a mark runs it once per rollover booking, against readings that can be
// years old.
export function forexSessionClosesInRange(after: Instant, upTo: Instant): boolean {
  if (isAtOrBefore(upTo, after)) return false;
  for (let date = after.slice(0, 10); ; date = addDays(date, 1)) {
    if (!forexSessionExists(date)) continue;
    const close = newYork17ToInstant(date);
    if (isAfter(close, upTo)) return false;
    if (isAfter(close, after)) return true;
  }
}

export function forexSessionClosesAfterSession(session: SessionDate, upTo: Instant): boolean {
  return forexSessionClosesInRange(newYork17ToInstant(session), upTo);
}
