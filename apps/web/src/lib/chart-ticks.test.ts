import { scaleLinear } from "@visx/scale";
import { describe, expect, it } from "vitest";

import {
  DATE_TICK_SPACING,
  evenlySpaced,
  percentTick,
  percentTickDecimals,
  ticksThatFit,
  ticksWithRoom,
} from "./chart-ticks";

describe("ticksThatFit", () => {
  it("keeps the two end ticks on a phone-width axis", () => {
    expect(ticksThatFit(180, DATE_TICK_SPACING, 6)).toBe(2);
  });

  it("caps a wide axis at the requested maximum", () => {
    expect(ticksThatFit(1200, DATE_TICK_SPACING, 6)).toBe(6);
  });

  it("adds a tick for every spacing that fits in between", () => {
    expect(ticksThatFit(300, DATE_TICK_SPACING, 6)).toBe(4);
  });
});

describe("evenlySpaced", () => {
  const sessions = Array.from({ length: 53 }, (_, index) => index);

  it("always keeps the first and the last value", () => {
    expect(evenlySpaced(sessions, 2)).toEqual([0, 52]);
  });

  it("spreads the ticks in between evenly", () => {
    expect(evenlySpaced(sessions, 5)).toEqual([0, 13, 26, 39, 52]);
  });

  it("never puts two labels closer than one step, even next to the last", () => {
    expect(evenlySpaced(sessions, 6)).toEqual([0, 11, 22, 33, 52]);
    expect(
      evenlySpaced(
        Array.from({ length: 10 }, (_, index) => index),
        7,
      ),
    ).toEqual([0, 2, 4, 6, 9]);
  });

  it("returns every value when there are fewer than asked for", () => {
    expect(evenlySpaced([1, 2, 3], 6)).toEqual([1, 2, 3]);
  });
});

describe("percentTick", () => {
  it("labels a 1.6% drawdown in half points, each label distinct", () => {
    const yScale = scaleLinear<number>({ domain: [0, 0.016], range: [0, 120], nice: true });
    const ticks = yScale.ticks(3);
    const labels = ticks.map((tick) => percentTick(-tick * 100, percentTickDecimals(ticks)));
    expect(labels).toEqual(["0,0%", "−0,5%", "−1,0%", "−1,5%"]);
  });

  it.each([0.00005, 0.0001, 0.0002, 0.003, 0.02, 0.5])(
    "prints distinct labels and no signed zero for a %s drawdown",
    (maxDrawdown) => {
      const yScale = scaleLinear<number>({
        domain: [0, maxDrawdown],
        range: [0, 120],
        nice: true,
      });
      const ticks = yScale.ticks(3);
      const labels = ticks.map((tick) => percentTick(-tick * 100, percentTickDecimals(ticks)));
      expect(new Set(labels).size).toBe(labels.length);
      expect(labels.some((label) => /^−0(,0+)?%$/.test(label))).toBe(false);
    },
  );

  it("keeps whole percents for a deep drawdown", () => {
    expect(percentTickDecimals([0, 0.1, 0.2])).toBe(0);
    expect(percentTick(-10, 0)).toBe("−10%");
  });
});

describe("ticksWithRoom", () => {
  const label = (value: number) => value.toFixed(1);
  const scaled = (domain: [number, number], length: number) =>
    scaleLinear<number>({ domain, range: [0, length] });

  it("asks for fewer ticks when the scale returns more than wanted and they would touch", () => {
    const scale = scaled([14.1, 14.9], 190);
    expect(scale.ticks(4).length).toBeGreaterThan(3);

    const ticks = ticksWithRoom(scale, 4, label, 7, 12);

    expect(ticks.length).toBeGreaterThanOrEqual(2);
    ticks.slice(1).forEach((tick, index) => {
      const previous = ticks[index] as number;
      const widths = (label(previous).length + label(tick).length) * 7;
      expect(scale(tick) - scale(previous) - widths / 2).toBeGreaterThanOrEqual(12);
    });
  });

  it("keeps the wanted ticks when they already have room", () => {
    const scale = scaled([0, 100], 800);

    expect(ticksWithRoom(scale, 5, label, 7, 12)).toEqual(scale.ticks(5));
  });
});
