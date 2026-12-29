import { scaleLinear } from "@visx/scale";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { formatBRL } from "@/lib/format/brl";

import { equityDomain, nextSessionIndex } from "./equity-curve-chart";

function tickLabels(values: number[]): string[] {
  const scale = scaleLinear<number>({ domain: equityDomain(values), range: [200, 0] });
  return scale.ticks(4).map((tick) => formatBRL(Math.round(tick) as never));
}

describe("equityDomain", () => {
  it("fits the values with a little padding, not forced to zero", () => {
    expect(equityDomain([1_000_000, 1_100_000])).toEqual([994_000, 1_106_000]);
  });

  it("gives a flat curve a range around it", () => {
    const [min, max] = equityDomain([1_000_000, 1_000_000]);
    expect(min).toBeLessThan(1_000_000);
    expect(max).toBeGreaterThan(1_000_000);
  });

  it("keeps tick labels distinct however small the range is", () => {
    const equity = fc.integer({ min: -1_000_000_000, max: 1_000_000_000 });
    fc.assert(
      fc.property(equity, fc.integer({ min: 0, max: 1000 }), (start, move) => {
        const labels = tickLabels([start, start + move]);
        expect(new Set(labels).size).toBe(labels.length);
        expect(labels.length).toBeGreaterThan(1);
      }),
    );
  });
});

describe("nextSessionIndex", () => {
  it.each([
    [null, "ArrowRight", 0],
    [null, "ArrowLeft", 4],
    [4, "ArrowRight", 4],
    [0, "ArrowLeft", 0],
    [2, "Home", 0],
    [2, "End", 4],
    [2, "Tab", null],
  ])("from %s with %s goes to %s", (current, key, expected) => {
    expect(nextSessionIndex(current, key, 5)).toBe(expected);
  });
});
