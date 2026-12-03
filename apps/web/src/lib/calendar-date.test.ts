import { describe, expect, it } from "vitest";

import { addDays, daysBetween } from "./calendar-date";

describe("daysBetween", () => {
  it("counts calendar days from one date to another, negative backwards", () => {
    expect(daysBetween("2026-11-02", "2026-11-12")).toBe(10);
    expect(daysBetween("2026-11-12", "2026-11-02")).toBe(-10);
    expect(daysBetween("2026-11-12", "2026-11-12")).toBe(0);
  });

  it("counts across a month, a year and a leap day", () => {
    expect(daysBetween("2026-01-31", "2026-03-01")).toBe(29);
    expect(daysBetween("2027-12-31", "2028-03-01")).toBe(61);
  });
});

describe("addDays", () => {
  it("moves forward and backward across month and year ends", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  });
});
