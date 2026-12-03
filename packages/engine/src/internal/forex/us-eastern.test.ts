import { describe, expect, it } from "vitest";
import type { SessionDate } from "@fetha/contracts";
import { addDays, isDaylightSavingAt17, isUsWeekday, newYork17ToInstant } from "./us-eastern";

// The runtime's own `America/New_York` zone data, used here as the independent oracle ADR-0083
// says a DST test must cross-check against (`Intl` is allowed in test files only).
function isDstByIntl(date: SessionDate): boolean {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    timeZoneName: "short",
    hour: "numeric",
  }).formatToParts(new Date(`${date}T21:30:00.000Z`));
  const zone = formatted.find((part) => part.type === "timeZoneName")?.value;
  if (zone !== "EDT" && zone !== "EST") throw new Error(`unexpected zone name: ${String(zone)}`);
  return zone === "EDT";
}

describe("isDaylightSavingAt17", () => {
  it("is in DST from the second Sunday of March 2024 through the first Sunday of November", () => {
    expect(isDaylightSavingAt17("2024-03-09")).toBe(false);
    expect(isDaylightSavingAt17("2024-03-10")).toBe(true);
    expect(isDaylightSavingAt17("2024-11-02")).toBe(true);
    expect(isDaylightSavingAt17("2024-11-03")).toBe(false);
  });

  it("is in DST from the first Sunday of April through the last Sunday of October, 1987-2006", () => {
    expect(isDaylightSavingAt17("1995-04-01")).toBe(false);
    expect(isDaylightSavingAt17("1995-04-02")).toBe(true);
    expect(isDaylightSavingAt17("1995-10-28")).toBe(true);
    expect(isDaylightSavingAt17("1995-10-29")).toBe(false);
  });

  it("holds through a northern summer week and a northern winter week", () => {
    for (const date of ["2024-07-01", "2024-07-02", "2024-07-03", "2024-07-04", "2024-07-05"]) {
      expect(isDaylightSavingAt17(date)).toBe(true);
    }
    for (const date of ["2024-01-15", "2024-01-16", "2024-01-17", "2024-01-18", "2024-01-19"]) {
      expect(isDaylightSavingAt17(date)).toBe(false);
    }
  });

  it("exhaustively matches the runtime's America/New_York data from 1987-01-01 to 2040-12-31", () => {
    let date: SessionDate = "1987-01-01";
    let mismatches = 0;
    while (date <= "2040-12-31") {
      if (isDaylightSavingAt17(date) !== isDstByIntl(date)) mismatches += 1;
      date = addDays(date, 1);
    }
    expect(mismatches).toBe(0);
  });
});

describe("newYork17ToInstant", () => {
  it("is 21:00Z in DST and 22:00Z otherwise", () => {
    expect(newYork17ToInstant("2024-07-04")).toBe("2024-07-04T21:00:00.000Z");
    expect(newYork17ToInstant("2024-01-15")).toBe("2024-01-15T22:00:00.000Z");
  });

  it("lands exactly on the DST switch dates", () => {
    expect(newYork17ToInstant("2024-03-10")).toBe("2024-03-10T21:00:00.000Z");
    expect(newYork17ToInstant("2024-11-03")).toBe("2024-11-03T22:00:00.000Z");
  });
});

describe("isUsWeekday", () => {
  it("is true Monday through Friday and false on the weekend", () => {
    expect(isUsWeekday("2024-03-11")).toBe(true);
    expect(isUsWeekday("2024-03-15")).toBe(true);
    expect(isUsWeekday("2024-03-16")).toBe(false);
    expect(isUsWeekday("2024-03-17")).toBe(false);
  });
});

describe("addDays", () => {
  it("carries across a month and year boundary", () => {
    expect(addDays("2024-01-31", 1)).toBe("2024-02-01");
    expect(addDays("2024-12-31", 1)).toBe("2025-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });
});
