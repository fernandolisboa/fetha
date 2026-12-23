import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { exchangeRateWindow, type ExchangeRatePeriod } from "./exchange-rate-window";

const point = (date: string, rate: string) => ({
  date: sessionDateSchema.parse(date),
  rate: decimalStringSchema.parse(rate),
});

const window = (
  series: ReturnType<typeof point>[],
  period: ExchangeRatePeriod,
  today = "2026-12-22",
) => exchangeRateWindow(series, period, sessionDateSchema.parse(today));

const series = [
  point("2025-12-31", "5.000000"),
  point("2026-01-02", "5.100000"),
  point("2026-11-30", "5.300000"),
  point("2026-12-01", "5.350000"),
  point("2026-12-02", "5.290000"),
  point("2026-12-15", "5.480000"),
  point("2026-12-21", "5.432100"),
];

describe("exchangeRateWindow", () => {
  it("starts this month at the last PTAX before it, which is not a high or a low", () => {
    expect(window(series, "month_to_date")).toEqual({
      rates: series.slice(3),
      startingPoint: series[2],
      startingPointIs: "before_period",
      last: series[6],
      highest: series[5],
      lowest: series[4],
    });
  });

  it("starts January at the previous year's last PTAX", () => {
    const january = [point("2025-12-31", "9.000000"), point("2026-01-02", "5.100000")];
    expect(window(january, "month_to_date", "2026-01-05")).toMatchObject({
      rates: [january[1]],
      startingPoint: january[0],
      highest: january[1],
      lowest: january[1],
    });
  });

  it("reads December as the previous month in January", () => {
    expect(window(series, "previous_month", "2027-01-05")).toMatchObject({
      rates: series.slice(3),
      startingPoint: series[2],
      last: series[6],
    });
    expect(window(series, "previous_month", "2026-01-05")).toMatchObject({
      rates: [series[0]],
      startingPointIs: "first_of_period",
    });
  });

  it("leaves this month out of the previous one", () => {
    expect(window(series, "previous_month")).toMatchObject({
      rates: [series[2]],
      startingPoint: series[1],
      last: series[2],
    });
  });

  it("counts the year from the last PTAX of the year before", () => {
    expect(window(series, "year_to_date")).toMatchObject({
      rates: series.slice(1),
      startingPoint: series[0],
      startingPointIs: "before_period",
    });
  });

  it("starts at the first of the period when the series begins inside it", () => {
    expect(window(series.slice(3), "month_to_date")).toMatchObject({
      startingPoint: series[3],
      startingPointIs: "first_of_period",
    });
  });

  it("is null for a period with no PTAX yet, never last month's figures", () => {
    expect(window(series, "month_to_date", "2027-01-01")).toBeNull();
    expect(window([], "last_20")).toBeNull();
  });

  it("takes the earliest of equal highs and lows", () => {
    const tied = [
      point("2026-12-01", "5.000000"),
      point("2026-12-02", "5.200000"),
      point("2026-12-03", "5.000000"),
      point("2026-12-04", "5.200000"),
    ];
    expect(window(tied, "month_to_date")).toMatchObject({ highest: tied[1], lowest: tied[0] });
  });

  it("reads one rate as its own start, end, high and low", () => {
    const only = point("2026-12-01", "5.000000");
    expect(window([only], "month_to_date")).toEqual({
      rates: [only],
      startingPoint: only,
      startingPointIs: "first_of_period",
      last: only,
      highest: only,
      lowest: only,
    });
  });

  it("counts the last rates from the first of them", () => {
    const long = Array.from({ length: 30 }, (_, index) =>
      point(`2026-11-${String(index + 1).padStart(2, "0")}`, `5.${String(index + 10)}0000`),
    );
    expect(window(long, "last_20")).toMatchObject({
      rates: long.slice(10),
      startingPoint: long[10],
      startingPointIs: "first_of_period",
    });
  });

  it("takes every rate when there are fewer than asked", () => {
    expect(window(series, "last_250")).toMatchObject({ rates: series, startingPoint: series[0] });
  });
});
