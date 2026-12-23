import { describe, expect, it } from "vitest";

import { yearTicks } from "./year-ticks";

const months = Array.from({ length: 333 }, (_, index) =>
  new Date(Date.UTC(1999, index, 1)).toISOString().slice(0, 10),
);
const years = (count: number) => yearTicks(months, count).map((month) => month.slice(0, 4));

describe("yearTicks", () => {
  it("keeps the labels the same number of years apart, ending at the newest", () => {
    expect(years(5)).toEqual(["2002", "2008", "2014", "2020", "2026"]);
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

  it("names every year that fits", () => {
    expect(yearTicks(months.slice(0, 24), 10)).toEqual(["1999-01-01", "2000-01-01"]);
    expect(yearTicks([], 4)).toEqual([]);
  });
});
