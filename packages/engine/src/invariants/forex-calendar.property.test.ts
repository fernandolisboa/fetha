import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ForexTimeframe, SessionDate } from "@fetha/contracts";
import {
  forexCandleSlotsInRange,
  forexRolloversInRange,
  forexSessionOfInstant,
  forexSessionsInRange,
} from "../internal/forex/calendar";
import {
  addDays,
  isUsWeekday,
  newYork17ToInstant,
  rolloverWeekdayOf,
} from "../internal/forex/us-eastern";
import { compareInstants, isAfter, isAtOrBefore } from "../internal/instant";
import { assertDefined } from "../internal/invariant";

const forexTimeframeArbitrary = fc.constantFrom<ForexTimeframe>("60m", "240m", "D1");

// 1988-01-01 through 2043-something, kept inside the engine's supported range (from 1987-01-01
// on) with a little margin on both sides.
const rangeArbitrary = fc
  .tuple(fc.integer({ min: 365, max: 20_000 }), fc.integer({ min: 1, max: 45 }))
  .map(([startOffset, spanDays]): { from: SessionDate; to: SessionDate } => {
    const from = addDays("1987-01-01", startOffset);
    return { from, to: addDays(from, spanDays) };
  });

const newYorkFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hourCycle: "h23",
  weekday: "short",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

// The oracle for the New York wall clock is the platform's tz database, independent of
// `us-eastern.ts`'s own DST rule.
function newYorkWallClock(instant: string): { date: string; time: string; weekday: string } {
  const parts = newYorkFormat.formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    assertDefined(
      parts.find((entry) => entry.type === type),
      `test: Intl yields a ${type}`,
    ).value;
  return {
    date: `${part("year")}-${part("month")}-${part("day")}`,
    time: `${part("hour")}:${part("minute")}:${part("second")}`,
    weekday: part("weekday"),
  };
}

function utcDatePlus(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

// 17:00 New York is 21:00Z under EDT and 22:00Z under EST; the tz database picks which.
function newYork17ByIntl(date: string): string {
  const instant = [`${date}T21:00:00.000Z`, `${date}T22:00:00.000Z`].find((candidate) => {
    const wall = newYorkWallClock(candidate);
    return wall.date === date && wall.time === "17:00:00";
  });
  return assertDefined(instant, "test: 17:00 New York exists on every date");
}

// The Friday-17:00-to-Sunday-17:00 New York gap, from the tz database alone.
function weekendGapsIn(from: SessionDate, to: SessionDate): { start: string; end: string }[] {
  const gaps: { start: string; end: string }[] = [];
  for (let date = utcDatePlus(from, -3); date <= utcDatePlus(to, 3); date = utcDatePlus(date, 1)) {
    const start = newYork17ByIntl(date);
    if (newYorkWallClock(start).weekday === "Fri") {
      gaps.push({ start, end: newYork17ByIntl(utcDatePlus(date, 2)) });
    }
  }
  return gaps;
}

describe("forex calendar invariants (#413)", () => {
  it("no candle slot of any forex timeframe starts in the Friday-17:00-to-Sunday-17:00 gap", () => {
    fc.assert(
      fc.property(rangeArbitrary, forexTimeframeArbitrary, ({ from, to }, timeframe) => {
        const sessions = forexSessionsInRange(from, to);
        const slots = forexCandleSlotsInRange(sessions, timeframe);
        const gaps = weekendGapsIn(from, to);
        for (const slot of slots) {
          for (const gap of gaps) {
            const insideGap = isAfter(slot.open, gap.start) && isAfter(gap.end, slot.open);
            expect(insideGap).toBe(false);
          }
        }
      }),
      { numRuns: 100 },
    );
  }, 20_000);

  it("every D1 slot ends at 17:00 New York, across DST changes", () => {
    fc.assert(
      fc.property(rangeArbitrary, ({ from, to }) => {
        const sessions = forexSessionsInRange(from, to);
        const slots = forexCandleSlotsInRange(sessions, "D1");
        for (const slot of slots) {
          const wall = newYorkWallClock(slot.close);
          expect(wall.time).toBe("17:00:00");
          expect(wall.date).toBe(slot.session);
          expect(["Mon", "Tue", "Wed", "Thu", "Fri"]).toContain(wall.weekday);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("sessions are strictly ascending, never overlap, and each lasts exactly 24 hours", () => {
    fc.assert(
      fc.property(rangeArbitrary, ({ from, to }) => {
        const sessions = forexSessionsInRange(from, to);
        for (let i = 0; i < sessions.length; i += 1) {
          const session = assertDefined(sessions[i], "test: index within bounds");
          expect(Date.parse(session.close) - Date.parse(session.open)).toBe(24 * 60 * 60 * 1000);
          const next = sessions[i + 1];
          if (next) {
            expect(session.date < next.date).toBe(true);
            expect(isAtOrBefore(session.close, next.open)).toBe(true);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it("a session's slots (240m or 60m) tile it exactly, each carrying its own session date", () => {
    fc.assert(
      fc.property(
        rangeArbitrary,
        fc.constantFrom<ForexTimeframe>("60m", "240m"),
        ({ from, to }, timeframe) => {
          for (const session of forexSessionsInRange(from, to)) {
            const slots = forexCandleSlotsInRange([session], timeframe);
            expect(slots).toHaveLength(timeframe === "60m" ? 24 : 6);
            expect(slots[0]?.open).toBe(session.open);
            expect(slots.at(-1)?.close).toBe(session.close);
            for (const slot of slots) expect(slot.session).toBe(session.date);
            for (let i = 1; i < slots.length; i += 1) {
              expect(slots[i]?.open).toBe(slots[i - 1]?.close);
            }
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("the forex session of an instant opens at or before it, and no later session does too", () => {
    fc.assert(
      fc.property(rangeArbitrary, ({ from, to }) => {
        const sessions = forexSessionsInRange(from, to);
        if (sessions.length < 2) return;
        const index = Math.floor(sessions.length / 2);
        const session = assertDefined(sessions[index], "test: index within bounds");
        // The session's own open, not its close: a close can coincide with the next session's
        // open (ADR-0088's "an instant exactly at 17:00 belongs to the session that opens
        // then"), which would make the next session, not this one, the right answer.
        const probe = session.open;
        const found = forexSessionOfInstant(probe);
        expect(found.date).toBe(session.date);
        expect(isAtOrBefore(found.open, probe)).toBe(true);
        for (const later of sessions.slice(index + 1)) {
          expect(isAfter(later.open, probe)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it("every rollover is 17:00 New York on a Monday-to-Friday date, inside the interval, ascending and complete", () => {
    fc.assert(
      fc.property(rangeArbitrary, ({ from, to }) => {
        const after = newYork17ToInstant(from);
        const upTo = newYork17ToInstant(to);
        const rollovers = forexRolloversInRange(after, upTo);

        for (const { at, weekday } of rollovers) {
          expect(isUsWeekday(at.slice(0, 10))).toBe(true);
          expect(rolloverWeekdayOf(at.slice(0, 10))).toBe(weekday);
          expect(isAfter(at, after)).toBe(true);
          expect(isAtOrBefore(at, upTo)).toBe(true);
        }
        for (let i = 1; i < rollovers.length; i += 1) {
          expect(
            compareInstants(
              assertDefined(rollovers[i], "idx").at,
              assertDefined(rollovers[i - 1], "idx").at,
            ),
          ).toBeGreaterThan(0);
        }

        let expectedCount = 0;
        for (let date = from; date <= to; date = addDays(date, 1)) {
          if (!isUsWeekday(date)) continue;
          const at = newYork17ToInstant(date);
          if (isAfter(at, after) && isAtOrBefore(at, upTo)) expectedCount += 1;
        }
        expect(rollovers).toHaveLength(expectedCount);
      }),
      { numRuns: 200 },
    );
  });
});
