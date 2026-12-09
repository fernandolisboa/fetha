import { describe, expect, it } from "vitest";
import { isAtOrBefore, nowInstant } from "./instant";

describe("nowInstant", () => {
  it("formats as a millisecond-precision UTC ISO datetime", () => {
    const result = nowInstant(new Date("2026-09-10T13:05:07.123Z"));
    expect(result).toBe("2026-09-10T13:05:07.123Z");
  });
});

describe("isAtOrBefore", () => {
  it("compares instants by time, inclusive", () => {
    const close = "2025-03-10T20:00:00.000Z" as never;
    expect(isAtOrBefore("2025-03-10T13:00:00.000Z" as never, close)).toBe(true);
    expect(isAtOrBefore(close, close)).toBe(true);
    expect(isAtOrBefore("2025-03-10T20:00:00.001Z" as never, close)).toBe(false);
  });
});
