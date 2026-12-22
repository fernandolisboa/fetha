import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { chartBar } from "../../test/chart-fixture";
import { findLevels, levelTest } from "./levels";
import type { Swing } from "./swings";

const swing = (position: number, price: number, kind: Swing["kind"] = "low"): Swing => ({
  kind,
  position,
  price: new Decimal(price),
  exceededAt: null,
});

const levels = (...swings: Swing[]) =>
  findLevels(swings).map((l) => ({
    price: l.price.toNumber(),
    zone: [l.low.toNumber(), l.high.toNumber()],
    turns: l.turns,
  }));

describe("findLevels", () => {
  it("groups swings within tolerance, highs and lows alike, and averages their prices", () => {
    expect(levels(swing(10, 20.0), swing(30, 20.2, "high"), swing(50, 20.4))).toEqual([
      { price: 20.2, zone: [20, 20.4], turns: [10, 30, 50] },
    ]);
  });

  it("needs two turns", () => {
    expect(levels(swing(10, 20), swing(30, 25))).toEqual([]);
    expect(levels()).toEqual([]);
  });

  it("counts one session once, even as both a high and a low", () => {
    expect(levels(swing(10, 20), swing(10, 20.2, "high"))).toEqual([]);
  });

  it("includes a swing exactly 1.5% from the average of the two and excludes one a cent past it", () => {
    expect(levels(swing(10, 197), swing(30, 203))).toHaveLength(1);
    expect(levels(swing(10, 197), swing(30, 203.01))).toEqual([]);
  });

  it("keeps the group with the most turns and never lets two levels share a swing", () => {
    expect(
      levels(swing(10, 19.9), swing(20, 20.0), swing(30, 20.1), swing(40, 20.4), swing(50, 20.9)),
    ).toEqual([{ price: 20.1, zone: [19.9, 20.4], turns: [10, 20, 30, 40] }]);
  });

  it("prefers the group turned at last when two have as many turns", () => {
    expect(levels(swing(10, 19.6), swing(20, 20.1), swing(50, 20.6))).toEqual([
      { price: 20.35, zone: [20.1, 20.6], turns: [20, 50] },
    ]);
  });

  it("returns levels from the lowest up, whatever order swings come in", () => {
    const swings = [swing(60, 30), swing(10, 20), swing(20, 30.1), swing(40, 20.1)];
    const result = levels(...swings);
    expect(result.map((l) => l.price)).toEqual([20.05, 30.05]);
    expect(levels(...[...swings].reverse())).toEqual(result);
  });
});

describe("levelTest", () => {
  const level = {
    price: new Decimal(20),
    low: new Decimal(19.9),
    high: new Decimal(20.1),
    turns: [1, 2],
  };
  const previous = (close: number) => chartBar({ high: close, low: close, close });

  it("reads a support test when the price comes down to the zone and does not close through it", () => {
    const bar = (low: number, close: number) => chartBar({ high: 21, low, close });
    expect(levelTest(level, previous(20.5), bar(20.1, 20.4))).toBe("support_test");
    expect(levelTest(level, previous(20.5), bar(19.5, 19.9))).toBe("support_test");
    expect(levelTest(level, previous(20.5), bar(20.11, 20.4))).toBeNull();
    expect(levelTest(level, previous(20.5), bar(19.5, 19.89))).toBeNull();
    expect(levelTest(level, previous(20.1), bar(20.0, 20.4))).toBeNull();
  });

  it("reads a resistance test as its mirror", () => {
    const bar = (high: number, close: number) => chartBar({ high, low: 19, close });
    expect(levelTest(level, previous(19.5), bar(19.9, 19.6))).toBe("resistance_test");
    expect(levelTest(level, previous(19.5), bar(20.5, 20.1))).toBe("resistance_test");
    expect(levelTest(level, previous(19.5), bar(19.89, 19.6))).toBeNull();
    expect(levelTest(level, previous(19.5), bar(20.5, 20.11))).toBeNull();
    expect(levelTest(level, previous(19.9), bar(20.0, 19.6))).toBeNull();
  });

  it("reads nothing when the session before has no candle", () => {
    expect(levelTest(level, undefined, chartBar({ high: 21, low: 20, close: 20.4 }))).toBeNull();
  });
});
