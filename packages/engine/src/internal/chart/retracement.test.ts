import { describe, expect, it } from "vitest";
import { flatBars, pathThrough } from "../../test/chart-fixture";
import { isInRetracementZone, retracementAt, retracementPrice } from "./retracement";
import { findSwings, swingsWithin } from "./swings";

const read = (prices: readonly number[]) => {
  const bars = flatBars(prices);
  const at = prices.length - 1;
  return retracementAt(bars, swingsWithin(findSwings(bars), 0, at), at);
};

// Down to 100, up to 200, then back to `close`.
const upswing = (close: number): number[] =>
  pathThrough([
    [0, 130],
    [8, 100],
    [28, 200],
    [38, close],
  ]);

const downswing = (close: number): number[] =>
  pathThrough([
    [0, 170],
    [8, 200],
    [28, 100],
    [38, close],
  ]);

describe("retracementAt", () => {
  it("measures how much of the rise from 100 to 200 the close has given back", () => {
    const reading = read(upswing(150));
    expect(reading).toMatchObject({
      direction: "up",
      start: { position: 8 },
      end: { position: 28 },
    });
    expect(reading?.retraced.toNumber()).toBe(0.5);
  });

  it("measures a fall as its mirror", () => {
    const reading = read(downswing(138.2));
    expect(reading).toMatchObject({
      direction: "down",
      start: { position: 8 },
      end: { position: 28 },
    });
    expect(reading?.retraced.toNumber()).toBe(0.382);
  });

  it("places each ratio between the end of the swing and its start", () => {
    const rise = read(upswing(150));
    const fall = read(downswing(150));
    const prices = (r: typeof rise) =>
      ["0.382", "0.5", "0.618"].map((ratio) => r && retracementPrice(r, ratio).toNumber());
    expect(prices(rise)).toEqual([161.8, 150, 138.2]);
    expect(prices(fall)).toEqual([138.2, 150, 161.8]);
  });

  it("is in the zone from 38.2% to 61.8%, both included", () => {
    const inZone = (close: number) => {
      const reading = read(upswing(close));
      return reading && isInRetracementZone(reading);
    };
    expect(inZone(161.8)).toBe(true);
    expect(inZone(138.2)).toBe(true);
    expect(inZone(161.81)).toBe(false);
    expect(inZone(138.19)).toBe(false);
  });

  it("is null once the price goes past either end of the swing", () => {
    expect(read(upswing(100))).not.toBeNull();
    expect(read(upswing(99.99))).toBeNull();
    const resumed = pathThrough([
      [0, 130],
      [8, 100],
      [28, 200],
      [38, 150],
      [42, 201],
      [44, 170],
    ]);
    expect(read(resumed)).toBeNull();
  });

  it("is null without both a swing high and a swing low", () => {
    expect(
      read(
        pathThrough([
          [0, 100],
          [30, 200],
        ]),
      ),
    ).toBeNull();
    expect(read(upswing(150).slice(8))).toBeNull();
  });

  it("is null when one session is both extremes", () => {
    const bars = flatBars(Array.from({ length: 11 }, () => 10));
    const both = findSwings(
      bars.map((bar, i) =>
        i === 5 && bar ? { ...bar, high: bar.high.add(1), low: bar.low.sub(1) } : bar,
      ),
    );
    expect(both).toHaveLength(2);
    expect(retracementAt(bars, both, 10)).toBeNull();
  });
});
