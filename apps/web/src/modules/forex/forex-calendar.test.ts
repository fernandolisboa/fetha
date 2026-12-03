import { describe, expect, it } from "vitest";

import { isForexTradingHour, latestClosedHourlyBar } from "./forex-calendar";

describe("isForexTradingHour", () => {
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
