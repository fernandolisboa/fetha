import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { binTitle, buildHistogram, edgeTicks, percentLabel, type Bin } from "./distribution-chart";

const clustered = [0.001, 0.002, -0.001, 0.0015, -0.0005, 0.0009, -0.0012, 0.0003, 0.0007, -0.0002];

function labelsOf(returns: number[]): string[] {
  const histogram = buildHistogram(returns);
  return edgeTicks(histogram, 100).map((tick) => percentLabel(tick, histogram.decimals));
}

describe("buildHistogram", () => {
  it("leaves unchanged sessions out of the bars and counts them", () => {
    const histogram = buildHistogram([0, 0, 0, 0.01, -0.02]);
    expect(histogram.unchanged).toBe(3);
    expect(histogram.bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(2);
  });

  it("returns no bins for a flat curve instead of fabricating a span no data supports", () => {
    expect(buildHistogram([0, 0, 0])).toMatchObject({ bins: [], unchanged: 3 });
  });

  it("spreads tightly clustered returns over several bars with distinct labels", () => {
    expect(buildHistogram(clustered).bins.filter((bin) => bin.count > 0).length).toBeGreaterThan(1);
    for (const returns of [clustered, clustered.map((value) => value / 10)]) {
      const labels = labelsOf(returns);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });

  it("writes a comma and a true minus, and never a signed zero", () => {
    const labels = labelsOf(clustered.map((value) => value / 10));
    for (const label of labels) {
      expect(label).not.toMatch(/^−0(,0+)?%$/);
      expect(label).not.toContain(".");
      expect(label).not.toContain("-");
    }
    expect(labels.some((label) => label.startsWith("−"))).toBe(true);
  });

  it("keeps one extreme session from squeezing the rest, in a capped end bar", () => {
    const usual = Array.from({ length: 200 }, (_, index) => ((index % 21) - 10) / 1000 + 0.0001);
    const histogram = buildHistogram([...usual, -0.6]);
    const first = histogram.bins[0] as Bin;
    expect(first).toMatchObject({ lower: null, count: 1, tone: "down" });
    expect(histogram.bins.filter((bin) => bin.count > 0).length).toBeGreaterThan(8);
    expect(binTitle(first, histogram.decimals)).toMatch(/^menos de −.*%: 1 pregão$/);
  });

  it("gives a bar its range and count", () => {
    expect(binTitle({ lower: -0.005, upper: 0, count: 3, tone: "down" }, 1)).toBe(
      "de −0,5% a 0,0%: 3 pregões",
    );
  });

  it("has 12 to 40 bars, zero as an edge, no bar mixing losses and gains, every value counted", () => {
    const sessionReturn = fc.integer({ min: -100_000, max: 100_000 }).map((n) => n / 1_000_000);
    fc.assert(
      fc.property(fc.array(sessionReturn, { minLength: 1, maxLength: 300 }), (returns) => {
        const changed = returns.filter((value) => value !== 0);
        const { bins } = buildHistogram(returns);
        if (changed.length === 0) return bins.length === 0;
        expect(bins.length).toBeGreaterThanOrEqual(12);
        expect(bins.length).toBeLessThanOrEqual(40);
        expect(bins.some((bin) => bin.lower === 0 || bin.upper === 0)).toBe(true);
        for (const bin of bins) {
          if (bin.tone === "down") expect(bin.upper ?? 0).toBeLessThanOrEqual(0);
          else expect(bin.lower ?? 0).toBeGreaterThanOrEqual(0);
        }
        const losses = bins.filter((b) => b.tone === "down").reduce((n, b) => n + b.count, 0);
        expect(losses).toBe(changed.filter((value) => value < 0).length);
        expect(bins.reduce((n, b) => n + b.count, 0)).toBe(changed.length);
        return true;
      }),
    );
  });
});
