import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { chartBar, flatBars, pathThrough } from "../../test/chart-fixture";
import { confirmedAt, findSwings, isWithinTolerance, swingsWithin } from "./swings";

const found = (prices: readonly (number | null)[]): string[] =>
  findSwings(flatBars(prices)).map((s) => `${s.kind}@${String(s.position)}=${s.price.toFixed(2)}`);

describe("swings: an extreme with five sessions clear of it on each side", () => {
  it("finds the high and the low of a zigzag", () => {
    const prices = pathThrough([
      [0, 10],
      [6, 16],
      [14, 8],
      [20, 14],
    ]);
    expect(found(prices)).toEqual(["high@6=16.00", "low@14=8.00"]);
  });

  it("needs all five sessions after it", () => {
    const rising = [10, 11, 12, 13, 14, 15];
    expect(found([...rising, 14, 13, 12, 11])).toEqual([]);
    expect(found([...rising, 14, 13, 12, 11, 10])).toEqual(["high@5=15.00"]);
  });

  it("needs all five sessions before it", () => {
    expect(found([11, 12, 13, 14, 15, 14, 13, 12, 11, 10])).toEqual([]);
  });

  it("reads a run of equal extremes as one swing, at its first session", () => {
    expect(found([10, 11, 12, 13, 14, 15, 15, 15, 14, 13, 12, 11, 10])).toEqual(["high@5=15.00"]);
  });

  it("reads nothing across a session without a candle", () => {
    expect(found([10, 11, null, 13, 14, 15, 14, 13, 12, 11, 10])).toEqual([]);
    expect(found([10, 11, 12, 13, 14, 15, 14, 13, null, 11, 10])).toEqual([]);
  });

  it("takes highs from highs and lows from lows", () => {
    const bars = Array.from({ length: 11 }, () => chartBar({ high: 12, low: 10, close: 11 }));
    bars[5] = chartBar({ high: 13, low: 9, close: 11 });
    expect(findSwings(bars).map((s) => [s.kind, s.price.toNumber()])).toEqual([
      ["high", 13],
      ["low", 9],
    ]);
  });

  it("records the first later session past the swing, an equal price not being past it", () => {
    const swing = (after: number[]) =>
      findSwings(flatBars([10, 11, 12, 13, 14, 15, 14, 13, 12, 11, 10, ...after]))[0];
    expect(swing([15, 15.01, 16])?.exceededAt).toBe(12);
    expect(swing([15])?.exceededAt).toBeNull();
  });
});

describe("swingsWithin", () => {
  const swings = findSwings(flatBars([10, 11, 12, 13, 14, 15, 14, 13, 12, 11, 10]));

  it("shows a swing from the close of its fifth confirming session on", () => {
    expect(swings.map(confirmedAt)).toEqual([10]);
    expect(swingsWithin(swings, 0, 9)).toEqual([]);
    expect(swingsWithin(swings, 0, 10)).toEqual(swings);
  });

  it("drops a swing once a session that shaped it leaves the window", () => {
    expect(swingsWithin(swings, 1, 20)).toEqual([]);
  });
});

describe("isWithinTolerance: 1.5% of the average", () => {
  it("includes exactly 1.5% and excludes a cent more, in either order", () => {
    const [a, b] = [new Decimal(203), new Decimal(197)];
    expect(isWithinTolerance(a, b)).toBe(true);
    expect(isWithinTolerance(b, a)).toBe(true);
    expect(isWithinTolerance(a.add("0.01"), b)).toBe(false);
  });
});
