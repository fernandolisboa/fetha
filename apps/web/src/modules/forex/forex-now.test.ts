import { describe, expect, it } from "vitest";

import { forexNowFrom } from "./forex-now";

const wallClock = new Date("2026-12-03T10:00:00Z");

describe("forexNowFrom", () => {
  it("reads the replay clock's cookie only with the replay switch on", () => {
    expect(forexNowFrom("2026-12-02T23:00:00.000Z", true, wallClock)).toEqual(
      new Date("2026-12-02T23:00:00.000Z"),
    );
    expect(forexNowFrom("2026-12-02T23:00:00.000Z", false, wallClock)).toBe(wallClock);
  });

  it("falls back to the wall clock without a cookie or with a malformed one", () => {
    expect(forexNowFrom(undefined, true, wallClock)).toBe(wallClock);
    expect(forexNowFrom("yesterday", true, wallClock)).toBe(wallClock);
    expect(forexNowFrom("2026-12-02", true, wallClock)).toBe(wallClock);
  });
});
