import { engine } from "@fetha/engine";
import { describe, expect, it, vi } from "vitest";

import {
  earliestSessionAmong,
  forexSessionsBetween,
  forexTradingHourSet,
  latestClosedHourlyBar,
  sessionContaining,
} from "./forex-calendar";

function isForexTradingHour(at: Date): boolean {
  return forexTradingHourSet([at]).has(at.getTime());
}

describe("forexTradingHourSet", () => {
  it("rolls at 17:00 New York, in winter (EST, UTC-5) and in summer (EDT, UTC-4)", () => {
    expect(isForexTradingHour(new Date("2026-12-04T21:00:00Z"))).toBe(true);
    expect(isForexTradingHour(new Date("2026-12-04T22:00:00Z"))).toBe(false);
    expect(isForexTradingHour(new Date("2026-07-10T20:00:00Z"))).toBe(true);
    expect(isForexTradingHour(new Date("2026-07-10T21:00:00Z"))).toBe(false);
  });

  it("is closed all weekend, open again Sunday 17:00 New York", () => {
    expect(isForexTradingHour(new Date("2026-12-05T12:00:00Z"))).toBe(false);
    expect(isForexTradingHour(new Date("2026-12-06T21:00:00Z"))).toBe(false);
    expect(isForexTradingHour(new Date("2026-12-06T22:00:00Z"))).toBe(true);
  });

  it("drops the sessions dated Dec 25 and Jan 1", () => {
    // Dec 25 2026 is a Friday: its session runs Thu Dec 24 17:00 to Fri Dec 25 17:00 New York.
    expect(isForexTradingHour(new Date("2026-12-24T21:00:00Z"))).toBe(true);
    expect(isForexTradingHour(new Date("2026-12-24T22:00:00Z"))).toBe(false);
    expect(isForexTradingHour(new Date("2026-12-25T21:00:00Z"))).toBe(false);
    expect(isForexTradingHour(new Date("2026-12-31T21:00:00Z"))).toBe(true);
    expect(isForexTradingHour(new Date("2026-12-31T22:00:00Z"))).toBe(false);
    expect(isForexTradingHour(new Date("2027-01-01T22:00:00Z"))).toBe(false);
  });

  it("holds no hour for a timestamp outside the engine's calendar, without throwing", () => {
    const times = ["1986-06-02T10:00:00Z", "2100-06-01T10:00:00Z", "2026-12-02T10:00:00Z"].map(
      (iso) => new Date(iso),
    );
    const hours = forexTradingHourSet([...times, new Date("invalid")]);
    expect(times.map((at) => hours.has(at.getTime()))).toEqual([false, false, true]);
  });

  it("asks the engine per date present, so a decades-wide outlier stays a one-day range", () => {
    const calendar = vi.spyOn(engine, "forexCalendar");
    forexTradingHourSet([new Date("1990-01-02T10:00:00Z"), new Date("2026-12-01T10:00:00Z")]);
    expect(calendar.mock.calls.map(([input]) => [input.from, input.to])).toEqual([
      ["1990-01-02", "1990-01-03"],
      ["2026-12-01", "2026-12-02"],
    ]);
    calendar.mockRestore();
  });
});

describe("latestClosedHourlyBar", () => {
  it("is the bar before the current hour on a weekday", () => {
    expect(latestClosedHourlyBar(new Date("2026-12-02T22:47:00Z")).toISOString()).toBe(
      "2026-12-02T21:00:00.000Z",
    );
  });

  it("is Friday's 16:00 New York bar all weekend", () => {
    for (const now of ["2026-12-04T22:10:00Z", "2026-12-05T12:00:00Z", "2026-12-06T22:30:00Z"]) {
      expect(latestClosedHourlyBar(new Date(now)).toISOString(), now).toBe(
        "2026-12-04T21:00:00.000Z",
      );
    }
  });

  it("is Sunday's first bar once it has closed", () => {
    expect(latestClosedHourlyBar(new Date("2026-12-06T23:00:00Z")).toISOString()).toBe(
      "2026-12-06T22:00:00.000Z",
    );
  });
});

describe("sessionContaining", () => {
  it("places an instant mid-session on that session's date", () => {
    expect(sessionContaining(new Date("2026-12-02T10:00:00Z"))).toBe("2026-12-02");
  });

  it("places a session's own close on the next session (the roll is exclusive at the top)", () => {
    expect(sessionContaining(new Date("2026-12-02T22:00:00Z"))).toBe("2026-12-03");
  });
});

describe("earliestSessionAmong", () => {
  it("is null for an empty set", () => {
    expect(earliestSessionAmong([])).toBeNull();
  });

  it("is the D1 session of the earliest instant, whatever order they come in", () => {
    const instants = [
      "2026-12-02T15:00:00.000Z",
      "2026-12-01T10:00:00.000Z",
      "2026-12-03T05:00:00.000Z",
    ];
    expect(earliestSessionAmong(instants)).toBe(sessionContaining(new Date(instants[1] as string)));
  });
});

describe("forexSessionsBetween", () => {
  it("is zero for the same session", () => {
    expect(forexSessionsBetween("2026-12-02", "2026-12-02")).toBe(0);
  });

  it("counts trading-day steps, skipping the weekend", () => {
    // Wed 2026-12-02 -> Fri 2026-12-04 is two sessions (Thu, Fri); Fri -> next Mon is one.
    expect(forexSessionsBetween("2026-12-02", "2026-12-04")).toBe(2);
    expect(forexSessionsBetween("2026-12-04", "2026-12-07")).toBe(1);
  });

  it("is symmetric regardless of argument order", () => {
    expect(forexSessionsBetween("2026-12-04", "2026-12-02")).toBe(
      forexSessionsBetween("2026-12-02", "2026-12-04"),
    );
  });

  it("does not fail open to 0 (same session) when the engine rejects the range", () => {
    const calendar = vi.spyOn(engine, "forexCalendar").mockReturnValue({
      ok: false,
      error: { code: "invalid_input", path: "from", message: "rejected for this test" },
    });
    expect(forexSessionsBetween("2026-12-02", "2026-12-04")).toBe(Number.POSITIVE_INFINITY);
    calendar.mockRestore();
  });
});
