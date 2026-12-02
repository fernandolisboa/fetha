import { describe, expect, it } from "vitest";

import {
  forexSessionOf,
  isForexMarketOpen,
  isForexTradingHour,
  latestClosedHourlyBar,
  periodOpen,
} from "./forex-calendar";

describe("isForexMarketOpen", () => {
  it("opens Sunday 17:00 and closes Friday 17:00 New York, in winter and in summer", () => {
    // Winter, EST (UTC-5): 17:00 New York is 22:00 UTC.
    expect(isForexMarketOpen(new Date("2026-12-06T21:59:00Z"))).toBe(false);
    expect(isForexMarketOpen(new Date("2026-12-06T22:00:00Z"))).toBe(true);
    expect(isForexMarketOpen(new Date("2026-12-04T21:59:00Z"))).toBe(true);
    expect(isForexMarketOpen(new Date("2026-12-04T22:00:00Z"))).toBe(false);
    expect(isForexMarketOpen(new Date("2026-12-05T12:00:00Z"))).toBe(false);
    // Summer, EDT (UTC-4): 17:00 New York is 21:00 UTC.
    expect(isForexMarketOpen(new Date("2026-07-10T20:59:00Z"))).toBe(true);
    expect(isForexMarketOpen(new Date("2026-07-10T21:00:00Z"))).toBe(false);
  });
});

describe("forexSessionOf", () => {
  it("dates an hour by the 17:00 New York close that ends its day", () => {
    expect(forexSessionOf(new Date("2026-12-01T21:00:00Z"))).toBe("2026-12-01");
    expect(forexSessionOf(new Date("2026-12-01T22:00:00Z"))).toBe("2026-12-02");
    expect(forexSessionOf(new Date("2026-12-06T22:00:00Z"))).toBe("2026-12-07");
    expect(forexSessionOf(new Date("2026-07-06T21:00:00Z"))).toBe("2026-07-07");
  });
});

describe("isForexTradingHour", () => {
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

describe("periodOpen", () => {
  it("aligns 240m bars to 17, 21, 01, 05, 09 and 13 New York and D1 to 17:00", () => {
    expect(periodOpen(new Date("2026-12-02T03:00:00Z"), "240m").toISOString()).toBe(
      "2026-12-02T02:00:00.000Z",
    );
    expect(periodOpen(new Date("2026-12-02T03:00:00Z"), "D1").toISOString()).toBe(
      "2026-12-01T22:00:00.000Z",
    );
    expect(periodOpen(new Date("2026-12-02T03:00:00Z"), "60m").toISOString()).toBe(
      "2026-12-02T03:00:00.000Z",
    );
  });
});
