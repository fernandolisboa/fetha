import { describe, expect, it } from "vitest";
import { computeForexCalendar } from "./forex-calendar";

describe("computeForexCalendar", () => {
  it("returns sessions with from <= date <= to in ascending order, and their slots", () => {
    const result = computeForexCalendar({ from: "2024-07-01", to: "2024-07-05", timeframe: "D1" });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(result.value.timeframe).toBe("D1");
    expect(result.value.sessions.map((s) => s.date)).toEqual([
      "2024-07-01",
      "2024-07-02",
      "2024-07-03",
      "2024-07-04",
      "2024-07-05",
    ]);
    expect(result.value.slots).toHaveLength(5);
    expect(result.value.slots.map((s) => s.session)).toEqual(
      result.value.sessions.map((s) => s.date),
    );
  });

  it("generates 240m and 60m slots across the same range", () => {
    const fourHour = computeForexCalendar({
      from: "2024-07-01",
      to: "2024-07-01",
      timeframe: "240m",
    });
    const hourly = computeForexCalendar({ from: "2024-07-01", to: "2024-07-01", timeframe: "60m" });
    if (!fourHour.ok || !hourly.ok) throw new Error("expected ok");
    expect(fourHour.value.slots).toHaveLength(6);
    expect(hourly.value.slots).toHaveLength(24);
  });

  it("rejects from after to", () => {
    const result = computeForexCalendar({ from: "2024-07-05", to: "2024-07-01", timeframe: "D1" });
    expect(result).toEqual({
      ok: false,
      error: { code: "invalid_input", path: "from", message: "from must not be after to" },
    });
  });

  it("rejects from before 1987-01-01", () => {
    const result = computeForexCalendar({ from: "1986-12-31", to: "2000-01-01", timeframe: "D1" });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected error");
    if (result.error.code !== "invalid_input") throw new Error("expected invalid_input");
    expect(result.error.path).toBe("from");
  });

  // Review of #413: this threw `RangeError: Invalid time value`.
  it("refuses a to past 2099-12-31 instead of throwing", () => {
    expect(computeForexCalendar({ from: "9999-12-30", to: "9999-12-31", timeframe: "D1" })).toEqual(
      {
        ok: false,
        error: { code: "invalid_input", path: "to", message: "must not be after 2099-12-31" },
      },
    );
    expect(computeForexCalendar({ from: "2099-12-30", to: "2100-01-01", timeframe: "D1" }).ok).toBe(
      false,
    );
  });

  it("accepts to exactly at 2099-12-31", () => {
    const result = computeForexCalendar({ from: "2099-12-28", to: "2099-12-31", timeframe: "D1" });
    expect(result.ok && result.value.sessions.map((s) => s.date)).toEqual([
      "2099-12-28",
      "2099-12-29",
      "2099-12-30",
      "2099-12-31",
    ]);
  });

  it("accepts from exactly at 1987-01-01", () => {
    const result = computeForexCalendar({ from: "1987-01-01", to: "1987-01-05", timeframe: "D1" });
    expect(result.ok).toBe(true);
  });

  it("rejects a malformed or impossible date", () => {
    expect(computeForexCalendar({ from: "2024-13-01", to: "2024-13-05", timeframe: "D1" }).ok).toBe(
      false,
    );
    const toError = computeForexCalendar({ from: "2024-07-01", to: "2024-13-05", timeframe: "D1" });
    expect(toError.ok).toBe(false);
    if (toError.ok) throw new Error("expected error");
    if (toError.error.code !== "invalid_input") throw new Error("expected invalid_input");
    expect(toError.error.path).toBe("to");
    expect(computeForexCalendar({ from: "2024-02-30", to: "2024-03-01", timeframe: "D1" }).ok).toBe(
      false,
    );
    expect(computeForexCalendar({ from: "not-a-date", to: "2024-03-01", timeframe: "D1" }).ok).toBe(
      false,
    );
  });

  it("accepts the leap day", () => {
    expect(computeForexCalendar({ from: "2024-02-29", to: "2024-02-29", timeframe: "D1" }).ok).toBe(
      true,
    );
  });

  it("rejects an invalid timeframe", () => {
    // @ts-expect-error -- exercising the runtime guard against a caller that bypasses the type
    const result = computeForexCalendar({ from: "2024-07-01", to: "2024-07-01", timeframe: "15m" });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected error");
    if (result.error.code !== "invalid_input") throw new Error("expected invalid_input");
    expect(result.error.path).toBe("timeframe");
  });

  it("returns an empty calendar over a span with no session (a single holiday weekday)", () => {
    const result = computeForexCalendar({ from: "2024-12-25", to: "2024-12-25", timeframe: "D1" });
    if (!result.ok) throw new Error("expected ok");
    expect(result.value.sessions).toEqual([]);
    expect(result.value.slots).toEqual([]);
  });

  it("never echoes the caller's string, whatever its length", () => {
    const long = "X".repeat(10_000);
    const messageOf = (input: Parameters<typeof computeForexCalendar>[0]) => {
      const result = computeForexCalendar(input);
      return result.ok ? null : result.error.code === "invalid_input" && result.error.message;
    };
    expect(messageOf({ from: long, to: "2024-07-05", timeframe: "D1" })).toBe("not a valid date");
    expect(messageOf({ from: "2024-07-01", to: long, timeframe: "D1" })).toBe("not a valid date");
    expect(messageOf({ from: "2024-07-01", to: "2024-07-05", timeframe: long as never })).toBe(
      "not a valid forex timeframe",
    );
  });
});
