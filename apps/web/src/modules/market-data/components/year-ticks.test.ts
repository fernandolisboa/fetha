import { describe, expect, it } from "vitest";

import { yearTicks } from "./year-ticks";

const months = Array.from({ length: 333 }, (_, index) =>
  new Date(Date.UTC(1999, index, 1)).toISOString().slice(0, 10),
);
const yearsOf = (ticks: string[]) => ticks.map((month) => month.slice(0, 4));
const years = (count: number, minimumYears = 4) => yearsOf(yearTicks(months, count, minimumYears));

describe("yearTicks", () => {
  it("keeps the labels the same number of years apart, from 1999 to the newest", () => {
    expect(years(7)).toEqual(["1999", "2008", "2017", "2026"]);
    expect(years(10)).toEqual([
      "1999",
      "2002",
      "2005",
      "2008",
      "2011",
      "2014",
      "2017",
      "2020",
      "2023",
      "2026",
    ]);
  });

  it("adds 1999 where no even spacing reaches it and it fits", () => {
    // thirty Januaries: 29 years apart end to end, a prime
    const longer = Array.from({ length: 349 }, (_, index) =>
      new Date(Date.UTC(1999, index, 1)).toISOString().slice(0, 10),
    );
    expect(yearsOf(yearTicks(longer, 10, 2)).slice(0, 3)).toEqual(["1999", "2001", "2004"]);
    expect(yearsOf(yearTicks(longer, 10, 3)).slice(0, 2)).toEqual(["2001", "2004"]);
  });

  it("names every year that fits", () => {
    expect(yearTicks(months.slice(0, 24), 10, 1)).toEqual(["1999-01-01", "2000-01-01"]);
    expect(yearTicks([], 4, 1)).toEqual([]);
  });
});
