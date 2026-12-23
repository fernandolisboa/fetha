import { describe, expect, it } from "vitest";
import {
  bandsAround,
  comparisonOf,
  isInside,
  rangeTests,
  recentVolatilities,
  recordOf,
  type PriceSegment,
} from "./range-series";

// Prices whose log returns are exactly the ones given, up to floating point.
function pricesFrom(returns: readonly number[], start = 100): number[] {
  const prices = [start];
  for (const r of returns) prices.push((prices.at(-1) ?? start) * Math.exp(r));
  return prices;
}

const alternating = (count: number, size: number): number[] =>
  Array.from({ length: count }, (_, i) => (i % 2 === 0 ? size : -size));

const lastOf = (segments: PriceSegment[]): number | undefined =>
  recentVolatilities(segments)[Math.max(...segments.map((s) => s.length)) - 1];

describe("recentVolatilities", () => {
  it("weighs each squared return 0.94 of the next one, with a mean of zero", () => {
    // 80 returns, all zero but the last two: 0.02 (weight 1) and -0.03 before it (weight 0.94).
    // The weights sum to (1 - 0.94^80) / (1 - 0.94), so
    // variance = (0.02^2 + 0.94 x 0.03^2) x 0.06 / (1 - 0.94^80).
    const returns = [...Array<number>(78).fill(0), -0.03, 0.02];
    const expected = Math.sqrt(((0.02 ** 2 + 0.94 * 0.03 ** 2) * 0.06) / (1 - 0.94 ** 80));
    expect(lastOf([pricesFrom(returns)])).toBeCloseTo(expected, 12);
  });

  it("gives r when every return has the absolute size r", () => {
    expect(lastOf([pricesFrom(alternating(100, 0.01))])).toBeCloseTo(0.01, 12);
  });

  it("reads nothing from 79 returns and something from 80", () => {
    expect(lastOf([pricesFrom(alternating(79, 0.01))])).toBeUndefined();
    expect(lastOf([pricesFrom(alternating(80, 0.01))])).toBeCloseTo(0.01, 12);
  });

  it("reads the returns inside the last 101 sessions and no earlier one", () => {
    const calm = alternating(100, 0.01);
    expect(lastOf([pricesFrom([0.5, ...calm])])).toBeCloseTo(0.01, 12);
    expect(lastOf([pricesFrom([0.5, ...calm.slice(1)])])).toBeGreaterThan(0.01);
  });

  it("counts a return over n sessions as n of them", () => {
    // One return of 0.03 ending the series covers 4 sessions (3 without a price); the 80 before
    // it, of size 0.01, cover one each.
    const prices: (number | undefined)[] = pricesFrom(alternating(80, 0.01));
    const last = prices.at(-1) ?? 0;
    prices.push(undefined, undefined, undefined, last * Math.exp(0.03));
    let squares = 0.03 ** 2;
    let sessions = 4;
    for (let i = 0; i < 80; i += 1) {
      squares += 0.94 ** (4 + i) * 0.01 ** 2;
      sessions += 0.94 ** (4 + i);
    }
    expect(lastOf([prices])).toBeCloseTo(Math.sqrt(squares / sessions), 12);
  });

  it("leaves out a return that starts before the last 101 sessions", () => {
    // Sessions 0 and 2 have prices, session 1 has none; read at session 101 the return from 0 to 2
    // starts outside the window.
    const prices: (number | undefined)[] = [50, undefined, ...pricesFrom(alternating(99, 0.01))];
    expect(prices).toHaveLength(102);
    expect(lastOf([prices])).toBeCloseTo(0.01, 12);
  });

  it("gives none when the price never moved", () => {
    expect(lastOf([Array<number>(120).fill(10)])).toBeUndefined();
  });

  it("reads only the segment holding the session", () => {
    const first = pricesFrom(alternating(90, 0.05));
    const second: (number | undefined)[] = [];
    pricesFrom(alternating(90, 0.01)).forEach((price, i) => (second[first.length + i] = price));
    const volatilities = recentVolatilities([first, second]);
    expect(volatilities[first.length - 1]).toBeCloseTo(0.05, 12);
    expect(volatilities[first.length + 79]).toBeUndefined();
    expect(volatilities[first.length + 80]).toBeCloseTo(0.01, 12);
  });
});

describe("bandsAround", () => {
  it("is symmetric in logs, k times as wide at k deviations", () => {
    const [one, two] = bandsAround(100, 0.05);
    expect([one?.deviations, two?.deviations]).toEqual([1, 2]);
    expect(one?.high).toBeCloseTo(100 * Math.exp(0.05), 12);
    expect(one?.low).toBeCloseTo(100 * Math.exp(-0.05), 12);
    expect(two?.high).toBeCloseTo(100 * Math.exp(0.1), 12);
    expect(two?.low).toBeCloseTo(100 * Math.exp(-0.1), 12);
  });
});

describe("rangeTests and recordOf", () => {
  // Five sessions of hand-picked prices, volatility 0.01 a session at the first three.
  const segment: (number | undefined)[] = [
    100,
    100 * Math.exp(0.009),
    100 * Math.exp(0.025),
    undefined,
    100 * Math.exp(0.009 - 0.021),
  ];
  const volatilities = [0.01, 0.01, 0.01];

  it("tests every session with a range and a price exactly h sessions later", () => {
    const tests = rangeTests([segment], volatilities, 1);
    expect(tests.map((t) => t.position)).toEqual([0, 1]);
    expect(tests[0]?.move).toBeCloseTo(0.009, 12);
    expect(tests[1]?.move).toBeCloseTo(0.016, 12);
    expect(tests.map((t) => [isInside(t, 1, 1), isInside(t, 2, 1)])).toEqual([
      [true, true],
      [false, true],
    ]);
  });

  it("scales the range by the square root of the horizon", () => {
    const tests = rangeTests([segment], volatilities, 2);
    expect(tests.map((t) => t.position)).toEqual([0, 2]);
    const [near, far] = tests;
    if (!near || !far) throw new Error("two tests expected");
    // 0.025 against 0.01 x sqrt(2) = 0.01414 and twice it, 0.02828.
    expect([isInside(near, 1, 2), isInside(near, 2, 2)]).toEqual([false, true]);
    // ln(P4 / P2) = -0.012 - 0.025 = -0.037: outside both.
    expect([isInside(far, 1, 2), isInside(far, 2, 2)]).toEqual([false, false]);
  });

  it("never tests across two segments", () => {
    const later: (number | undefined)[] = [];
    later[1] = 200;
    expect(rangeTests([[100], later], [0.01, 0.01], 1)).toEqual([]);
  });

  it("summarizes the tests: span, separate windows and the share inside", () => {
    const tests = Array.from({ length: 12 }, (_, i) => ({
      position: 3 + i * 5,
      volatility: 0.01,
      move: i < 6 ? 0.01 : i < 9 ? 0.03 : 0.2,
    }));
    // Positions 3 to 58 at h = 5: floor((55 + 5) / 5) = 12 windows; 6 of 12 inside one deviation
    // (0.0224), 9 inside two (0.0447).
    expect(recordOf(tests, 5)).toEqual({
      first: 3,
      last: 58,
      sessions: 12,
      windows: 12,
      inside: [
        { deviations: 1, share: 0.5 },
        { deviations: 2, share: 0.75 },
      ],
    });
  });

  it("counts as windows only tests a whole horizon apart", () => {
    const at = (position: number) => ({ position, volatility: 0.01, move: 0 });
    // Ten tests far apart and, between the first two, 4 more that overlap the first.
    const positions = [0, 1, 2, 3, 4, 100, 105, 110, 115, 120, 125, 130, 135, 140];
    expect(recordOf(positions.map(at), 5)).toMatchObject({ sessions: 14, windows: 10 });
    expect(recordOf(positions.slice(0, -1).map(at), 5)).toBeNull();
  });

  it("has no record below 10 separate windows", () => {
    const tests = (count: number) =>
      Array.from({ length: count }, (_, position) => ({ position, volatility: 0.01, move: 0 }));
    // h = 5 over positions 0..44 spans floor(49 / 5) = 9 windows; 0..45 spans 10.
    expect(recordOf(tests(45), 5)).toBeNull();
    expect(recordOf(tests(46), 5)?.windows).toBe(10);
    expect(recordOf([], 5)).toBeNull();
  });
});

describe("comparisonOf", () => {
  it.each([
    ["0.22", 0.2, "1.100000", "higher"],
    ["0.219999", 0.2, "1.099995", "similar"],
    ["0.18", 0.2, "0.900000", "lower"],
    ["0.180001", 0.2, "0.900005", "similar"],
    ["0.21999999", 0.2, "1.100000", "higher"],
  ])("reads implied %s over recent %d as %s, %s", (implied, recent, ratio, comparison) => {
    expect(comparisonOf(implied, recent)).toEqual({ ratio, comparison });
  });
});
