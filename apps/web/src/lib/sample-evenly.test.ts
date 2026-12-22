import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { sampleEvenly } from "./sample-evenly";

describe("sampleEvenly", () => {
  it("keeps the ends, the order and at most the asked number of points", () => {
    fc.assert(
      fc.property(fc.nat(500), fc.integer({ min: 2, max: 60 }), (length, max) => {
        const points = Array.from({ length }, (_, index) => index);
        const sampled = sampleEvenly(points, max);
        expect(sampled).toHaveLength(Math.min(length, max));
        expect(sampled[0]).toBe(points[0]);
        expect(sampled.at(-1)).toBe(points.at(-1));
        expect(sampled).toEqual([...new Set(sampled)].sort((a, b) => a - b));
      }),
    );
  });
});
