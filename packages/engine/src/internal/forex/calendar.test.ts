import { describe, expect, it } from "vitest";
import type { SessionDate } from "@fetha/contracts";
import {
  forexCandleSlotsInRange,
  forexCandleSlotsOf,
  forexRolloversInRange,
  forexSessionClosesAfterSession,
  forexSessionClosesInRange,
  forexSessionExists,
  forexSessionForDate,
  forexSessionOfInstant,
  forexSessionsInRange,
} from "./calendar";

describe("forexSessionExists", () => {
  it("is true Monday through Friday, holidays aside", () => {
    expect(forexSessionExists("2024-03-11")).toBe(true);
    expect(forexSessionExists("2024-03-15")).toBe(true);
  });

  it("is false on Saturday and Sunday", () => {
    expect(forexSessionExists("2024-03-16")).toBe(false);
    expect(forexSessionExists("2024-03-17")).toBe(false);
  });

  it("is false on 25 December and 1 January regardless of weekday", () => {
    expect(forexSessionExists("2024-12-25")).toBe(false);
    expect(forexSessionExists("2024-01-01")).toBe(false);
    // 2021-12-25 was a Saturday (already excluded by weekday) and 2023-01-01 a Sunday: cover a
    // holiday that lands on a weekday instead.
    expect(forexSessionExists("2024-12-25")).toBe(false);
    expect(forexSessionExists("2026-01-01")).toBe(false);
  });
});

describe("forexSessionForDate", () => {
  it("opens 24 hours before it closes, both at 17:00 New York", () => {
    const session = forexSessionForDate("2024-07-04");
    expect(session).toEqual({
      date: "2024-07-04",
      open: "2024-07-03T21:00:00.000Z",
      close: "2024-07-04T21:00:00.000Z",
    });
  });

  it("opens on Sunday for Monday's session", () => {
    const session = forexSessionForDate("2024-03-11");
    expect(session?.open).toBe("2024-03-10T21:00:00.000Z");
  });

  it("stays 24 hours for the Monday session right after the DST switch, which falls on the Sunday in between", () => {
    const friday = forexSessionForDate("2024-03-08");
    const monday = forexSessionForDate("2024-03-11");
    expect(friday).toEqual({
      date: "2024-03-08",
      open: "2024-03-07T22:00:00.000Z",
      close: "2024-03-08T22:00:00.000Z",
    });
    expect(monday).toEqual({
      date: "2024-03-11",
      open: "2024-03-10T21:00:00.000Z",
      close: "2024-03-11T21:00:00.000Z",
    });
  });

  it("is null for a weekend date or a holiday", () => {
    expect(forexSessionForDate("2024-03-16")).toBeNull();
    expect(forexSessionForDate("2024-12-25")).toBeNull();
    expect(forexSessionForDate("2024-01-01")).toBeNull();
  });
});

describe("forexSessionsInRange", () => {
  it("lists one session per Monday-to-Friday date, holidays excluded, ascending", () => {
    const sessions = forexSessionsInRange("2024-12-23", "2024-12-27");
    expect(sessions.map((s) => s.date)).toEqual([
      "2024-12-23",
      "2024-12-24",
      "2024-12-26",
      "2024-12-27",
    ]);
  });

  it("includes every session across a Christmas-on-a-weekend week unaffected", () => {
    const sessions = forexSessionsInRange("2021-12-20", "2021-12-27");
    // 2021-12-25 was a Saturday; the weekday exclusion already removes it.
    expect(sessions.map((s) => s.date)).toEqual([
      "2021-12-20",
      "2021-12-21",
      "2021-12-22",
      "2021-12-23",
      "2021-12-24",
      "2021-12-27",
    ]);
  });

  it("every session is exactly 24 hours long, across the week", () => {
    for (const session of forexSessionsInRange("2024-01-01", "2024-01-10")) {
      expect(Date.parse(session.close) - Date.parse(session.open)).toBe(24 * 60 * 60 * 1000);
    }
  });
});

describe("forexCandleSlotsOf", () => {
  const session = {
    date: "2024-07-04" as SessionDate,
    open: "2024-07-03T21:00:00.000Z",
    close: "2024-07-04T21:00:00.000Z",
  };

  it("D1 is the session itself", () => {
    expect(forexCandleSlotsOf(session, "D1")).toEqual([
      { session: "2024-07-04", open: session.open, close: session.close },
    ]);
  });

  it("240m is six consecutive four-hour slices tiling the session", () => {
    const slots = forexCandleSlotsOf(session, "240m");
    expect(slots).toHaveLength(6);
    expect(slots[0]).toEqual({
      session: "2024-07-04",
      open: "2024-07-03T21:00:00.000Z",
      close: "2024-07-04T01:00:00.000Z",
    });
    expect(slots.at(-1)?.close).toBe(session.close);
    for (const slot of slots) expect(slot.session).toBe("2024-07-04");
  });

  it("60m is twenty-four consecutive one-hour slices tiling the session", () => {
    const slots = forexCandleSlotsOf(session, "60m");
    expect(slots).toHaveLength(24);
    expect(slots[0]?.open).toBe(session.open);
    expect(slots.at(-1)?.close).toBe(session.close);
    for (let i = 1; i < slots.length; i += 1) {
      expect(slots[i]?.open).toBe(slots[i - 1]?.close);
    }
  });
});

describe("forexCandleSlotsInRange", () => {
  it("concatenates every session's slots in order", () => {
    const sessions = forexSessionsInRange("2024-07-01", "2024-07-02");
    const slots = forexCandleSlotsInRange(sessions, "D1");
    expect(slots.map((s) => s.session)).toEqual(["2024-07-01", "2024-07-02"]);
  });
});

describe("forexSessionOfInstant", () => {
  it("an instant exactly at 17:00 belongs to the session that opens then", () => {
    const open = "2024-07-03T21:00:00.000Z";
    expect(forexSessionOfInstant(open).date).toBe("2024-07-04");
  });

  it("a weekend instant belongs to Friday's session", () => {
    // Saturday afternoon, between Friday's close and Sunday's (Monday's) open.
    const saturday = "2024-07-06T15:00:00.000Z";
    expect(forexSessionOfInstant(saturday).date).toBe("2024-07-05");
  });

  it("an instant inside a skipped holiday session belongs to the previous session", () => {
    // Christmas Day 2024 (a Wednesday) has no session; an instant during what would be its
    // hours belongs to Tuesday's (Christmas Eve's) session.
    const christmasAfternoon = "2024-12-25T15:00:00.000Z";
    expect(forexSessionOfInstant(christmasAfternoon).date).toBe("2024-12-24");
  });

  it("satisfies open <= instant with no later session opening at or before it", () => {
    const instant = "2024-07-10T10:00:00.000Z";
    const session = forexSessionOfInstant(instant);
    expect(Date.parse(session.open)).toBeLessThanOrEqual(Date.parse(instant));
  });
});

describe("forexRolloversInRange", () => {
  it("lists every Monday-to-Friday 17:00 New York instant, holiday or not, ascending", () => {
    const rollovers = forexRolloversInRange("2024-12-23T00:00:00.000Z", "2024-12-27T00:00:00.000Z");
    expect(rollovers.map((r) => r.at)).toEqual([
      "2024-12-23T22:00:00.000Z",
      "2024-12-24T22:00:00.000Z",
      "2024-12-25T22:00:00.000Z",
      "2024-12-26T22:00:00.000Z",
    ]);
    expect(rollovers.map((r) => r.weekday)).toEqual(["monday", "tuesday", "wednesday", "thursday"]);
  });

  it("excludes the boundaries of the half-open interval", () => {
    const at = "2024-07-03T21:00:00.000Z";
    expect(forexRolloversInRange(at, at)).toEqual([]);
    const justAfter = forexRolloversInRange(at, "2024-07-03T21:00:00.001Z");
    expect(justAfter).toEqual([]);
    const includesIt = forexRolloversInRange("2024-07-03T20:59:59.999Z", at);
    expect(includesIt).toEqual([{ at, weekday: "wednesday" }]);
  });

  it("is empty when upTo is at or before after", () => {
    expect(forexRolloversInRange("2024-07-10T00:00:00.000Z", "2024-07-09T00:00:00.000Z")).toEqual(
      [],
    );
  });
});

describe("forexSessionClosesInRange", () => {
  it("is true when an existing session closes in the window", () => {
    expect(forexSessionClosesInRange("2024-07-03T20:00:00.000Z", "2024-07-03T22:00:00.000Z")).toBe(
      true,
    );
  });

  it("is false across a holiday with no session closing, even though its rollover exists", () => {
    expect(forexSessionClosesInRange("2024-12-24T22:00:00.000Z", "2024-12-25T22:00:00.000Z")).toBe(
      false,
    );
  });

  it("is false over a weekend with no rollover at all", () => {
    expect(forexSessionClosesInRange("2024-07-06T00:00:00.000Z", "2024-07-07T00:00:00.000Z")).toBe(
      false,
    );
  });

  it("is false for an empty window", () => {
    expect(forexSessionClosesInRange("2024-07-03T21:00:00.000Z", "2024-07-03T21:00:00.000Z")).toBe(
      false,
    );
  });

  it("excludes a close exactly at the window's start and includes one exactly at its end", () => {
    expect(forexSessionClosesInRange("2024-07-03T21:00:00.000Z", "2024-07-04T20:59:59.999Z")).toBe(
      false,
    );
    expect(forexSessionClosesInRange("2024-07-03T21:00:00.000Z", "2024-07-04T21:00:00.000Z")).toBe(
      true,
    );
  });

  it("answers a window decades long from its first close", () => {
    expect(forexSessionClosesInRange("1990-01-05T23:00:00.000Z", "2040-01-01T00:00:00.000Z")).toBe(
      true,
    );
  });
});

describe("forexSessionClosesAfterSession", () => {
  it("is false immediately after its own close and true once the next session closes", () => {
    expect(forexSessionClosesAfterSession("2024-07-03", "2024-07-03T21:00:00.000Z")).toBe(false);
    expect(forexSessionClosesAfterSession("2024-07-03", "2024-07-04T21:00:00.000Z")).toBe(true);
  });
});
