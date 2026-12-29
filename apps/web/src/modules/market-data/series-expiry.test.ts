import { describe, expect, it } from "vitest";

import { isSeriesExpired } from "./series-expiry";

describe("isSeriesExpired", () => {
  it("expires a series at its expiry session's close", () => {
    const close = new Date("2026-03-20T20:00:00.000Z");

    expect(isSeriesExpired("2026-03-20", close, new Date("2026-03-20T19:59:59.000Z"))).toBe(false);
    expect(isSeriesExpired("2026-03-20", close, close)).toBe(true);
  });

  it("reads the São Paulo date when the expiry is not a session", () => {
    // 01:00 UTC on the 22nd is still the 21st in São Paulo.
    const now = new Date("2026-03-22T01:00:00.000Z");

    expect(isSeriesExpired("2026-03-21", undefined, now)).toBe(false);
    expect(isSeriesExpired("2026-03-20", undefined, now)).toBe(true);
  });
});
