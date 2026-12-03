import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { donchianHigh, donchianLow } from "./donchian";

const bar = (high: number, low: number) => ({
  high: new Decimal(high),
  low: new Decimal(low),
  close: new Decimal((high + low) / 2),
});

const strings = (values: (Decimal | null)[]) => values.map((v) => v?.toString() ?? null);

describe("Donchian channel: extremes of the length bars before the current one", () => {
  const bars = [bar(10, 5), bar(12, 6), bar(11, 4), bar(9, 7), bar(20, 1)];

  it("excludes the current bar and is null with fewer than length earlier bars", () => {
    const highWindow2At2 = Decimal.max(10, 12);
    const highWindow2At3 = Decimal.max(12, 11);
    const highWindow2At4 = Decimal.max(11, 9);
    expect(strings(donchianHigh(bars, 2))).toEqual([
      null,
      null,
      highWindow2At2.toString(),
      highWindow2At3.toString(),
      highWindow2At4.toString(),
    ]);
    const lowWindow2At2 = Decimal.min(5, 6);
    const lowWindow2At3 = Decimal.min(6, 4);
    const lowWindow2At4 = Decimal.min(4, 7);
    expect(strings(donchianLow(bars, 2))).toEqual([
      null,
      null,
      lowWindow2At2.toString(),
      lowWindow2At3.toString(),
      lowWindow2At4.toString(),
    ]);
  });

  it("is all null when length exceeds the series, and has one reading with exactly length + 1 bars", () => {
    expect(donchianHigh(bars, 6).every((v) => v === null)).toBe(true);
    expect(donchianLow(bars, 5).every((v) => v === null)).toBe(true);
    expect(donchianHigh(bars, 5).every((v) => v === null)).toBe(true);
    expect(strings(donchianHigh(bars, 4))).toEqual([null, null, null, null, "12"]);
    expect(strings(donchianLow(bars, 4))).toEqual([null, null, null, null, "4"]);
  });

  it("sees the extreme at the oldest bar of the window and at the newest", () => {
    const oldest = [bar(50, 1), bar(10, 5), bar(11, 6), bar(12, 7)];
    expect(donchianHigh(oldest, 3)[3]?.toString()).toBe("50");
    expect(donchianLow(oldest, 3)[3]?.toString()).toBe("1");
    const newest = [bar(10, 5), bar(11, 6), bar(50, 1), bar(12, 7)];
    expect(donchianHigh(newest, 3)[3]?.toString()).toBe("50");
    expect(donchianLow(newest, 3)[3]?.toString()).toBe("1");
  });

  it("drops an extreme once it leaves the window", () => {
    const series = [bar(50, 1), bar(10, 5), bar(11, 6), bar(12, 7), bar(13, 8)];
    expect(donchianHigh(series, 3)[4]?.toString()).toBe("12");
    expect(donchianLow(series, 3)[4]?.toString()).toBe("5");
  });
});
