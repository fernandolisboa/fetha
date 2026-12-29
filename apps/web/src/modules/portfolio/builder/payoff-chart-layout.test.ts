import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { centavosSchema, decimalStringSchema } from "@fetha/contracts";

import {
  expiryCurve,
  focusWindow,
  formatAxisPrice,
  guideLabelY,
  guideVisible,
  nearestIndex,
  nearestStrikeAtPixel,
  pnlAt,
  pnlNowAt,
  priceDomain,
  staggeredBelow,
} from "./payoff-chart-layout";

const decimalString = (value: string) => decimalStringSchema.parse(value);
const centavos = (value: number) => centavosSchema.parse(value);

describe("formatAxisPrice", () => {
  it("prints pt-BR decimals without trailing zeros", () => {
    expect(formatAxisPrice(22.5)).toBe("22,5");
    expect(formatAxisPrice(20)).toBe("20");
    expect(formatAxisPrice(1234.567)).toBe("1.234,57");
  });
});

describe("nearestIndex", () => {
  const xs = [18.34, 21.58, 22.62, 23.08, 24.08];

  it("snaps to the engine sample closest to the pointer", () => {
    expect(nearestIndex(xs, 22.9)).toBe(3);
    expect(nearestIndex(xs, 22.7)).toBe(2);
  });

  it("snaps to the ends outside the sampled range", () => {
    expect(nearestIndex(xs, 5)).toBe(0);
    expect(nearestIndex(xs, 99)).toBe(4);
  });

  it("has nothing to snap to without samples", () => {
    expect(nearestIndex([], 10)).toBeNull();
  });
});

describe("nearestStrikeAtPixel", () => {
  // A linear axis from strike 30 to 50 over a 0..200px chart, matching how `xScale` maps the
  // underlying's price onto the plot (ticket #380, drag-to-adjust).
  const axis = { invert: (pixelX: number) => 30 + (pixelX / 200) * 20 };
  const strikes = [32, 36, 38, 40, 44];

  it("inverts the pixel to a price, then snaps to the nearest traded strike", () => {
    // pixel 60 -> price 36; pixel 90 -> price 39, nearer to 38 than 40.
    expect(nearestStrikeAtPixel(axis, 60, strikes)).toBe(36);
    expect(nearestStrikeAtPixel(axis, 90, strikes)).toBe(38);
  });

  it("resolves a tie to the lower strike, same rule as nearestIndex over ascending input", () => {
    // pixel 70 -> price 37, exactly between 36 and 38.
    expect(nearestStrikeAtPixel(axis, 70, strikes)).toBe(36);
  });

  it("clamps to an end strike for a pointer outside the plotted range", () => {
    expect(nearestStrikeAtPixel(axis, -50, strikes)).toBe(32);
    expect(nearestStrikeAtPixel(axis, 500, strikes)).toBe(44);
  });

  it("has nothing to snap to without any traded strike", () => {
    expect(nearestStrikeAtPixel(axis, 60, [])).toBeNull();
  });
});

describe("staggeredBelow", () => {
  it("keeps labels far apart above the line", () => {
    expect(staggeredBelow([10, 100, 200], 40)).toEqual([false, false, false]);
  });

  it("drops a crowded label below, then the next crowded one back above", () => {
    expect(staggeredBelow([10, 30, 50], 40)).toEqual([false, true, false]);
  });

  it("puts a label above again once it clears the one before", () => {
    expect(staggeredBelow([10, 30, 120], 40)).toEqual([false, true, false]);
  });
});

describe("guideVisible", () => {
  it("draws a guide inside the plotted range", () => {
    expect(guideVisible(4600, 10400)).toBe(true);
    expect(guideVisible(-10400, 10400)).toBe(true);
  });

  it("skips a guide past the plotted range or on the zero line", () => {
    expect(guideVisible(-250000, 50000)).toBe(false);
    expect(guideVisible(0, 10400)).toBe(false);
  });
});

describe("guideLabelY", () => {
  it("writes a gain above its line and a loss below it", () => {
    expect(guideLabelY(100, "gain", 200, 12)).toBe(96);
    expect(guideLabelY(100, "loss", 200, 12)).toBe(112);
  });

  it("flips a label that would leave the plot", () => {
    expect(guideLabelY(0, "gain", 200, 12)).toBe(12);
    expect(guideLabelY(200, "loss", 200, 12)).toBe(196);
  });
});

// A PETR4 bull call spread two sessions from expiry: strikes 52,86/53,86, spot 52,79, break-even
// 53,31, sampled by the engine from 0.8x to 1.2x of spot.
const spread = [
  { underlying: 42.232, pnl: -4500 },
  { underlying: 52.79, pnl: -4500 },
  { underlying: 52.86, pnl: -4500 },
  { underlying: 53.31, pnl: 0 },
  { underlying: 53.86, pnl: 5500 },
  { underlying: 63.348, pnl: 5500 },
];

describe("focusWindow", () => {
  it("frames the strikes, break-even and spot with at least 5% of spot each side", () => {
    const [low, high] = focusWindow(spread, 52.79, [53.31]);
    expect(low).toBeCloseTo(52.79 - 52.79 * 0.05, 6);
    expect(high).toBeCloseTo(53.86 + 52.79 * 0.05, 6);
  });

  it("widens the margin to three quarters of a wide structure's span", () => {
    const butterfly = [
      { underlying: 10, pnl: -100 },
      { underlying: 20, pnl: -100 },
      { underlying: 25, pnl: 400 },
      { underlying: 30, pnl: -100 },
      { underlying: 40, pnl: -100 },
    ];
    expect(focusWindow(butterfly, 25, [21, 29])).toEqual([12.5, 37.5]);
  });

  it("never leaves the sampled range", () => {
    const longCall = [
      { underlying: 9.9, pnl: -50 },
      { underlying: 10, pnl: -50 },
      { underlying: 10.1, pnl: -40 },
    ];
    expect(focusWindow(longCall, 10, [])).toEqual([9.9, 10.1]);
  });
});

describe("pnlAt", () => {
  it("reads the line between two engine samples", () => {
    expect(pnlAt(spread, 53.585)).toBeCloseTo(2750, 6);
  });

  it("holds the end values outside the samples", () => {
    expect(pnlAt(spread, 10)).toBe(-4500);
    expect(pnlAt(spread, 99)).toBe(5500);
  });
});

// 100 shares bought at 30,50 with the stock at 39,00: the lowest sample is the break-even itself.
const profitableStock = [
  { underlying: 30.5, pnl: 0 },
  { underlying: 31.2, pnl: 7000 },
  { underlying: 39, pnl: 85000 },
  { underlying: 46.8, pnl: 163000 },
];

describe("priceDomain", () => {
  it("leaves room below a break-even that is the lowest sample", () => {
    const domain = priceDomain(profitableStock, 39, [30.5], true);
    const curve = expiryCurve(profitableStock, domain, {
      maxGain: "unbounded",
      maxLoss: 305000,
    });

    expect(domain[0]).toBeLessThan(30.5);
    expect(pnlAt(curve, domain[0])).toBeLessThan(0);
  });

  it("applies the same room to the unframed chart", () => {
    const [low, high] = priceDomain(profitableStock, 39, [30.5], false);

    expect(low).toBeCloseTo(30.5 - 39 * 0.05, 6);
    expect(high).toBe(46.8);
  });

  it("keeps a kink outside 0.8x to 1.2x of spot in view", () => {
    const samples = [
      { underlying: 20, pnl: -5000 },
      { underlying: 21, pnl: 0 },
      { underlying: 40, pnl: 190000 },
      { underlying: 50, pnl: 290000 },
      { underlying: 60, pnl: 290000 },
    ];
    const [low, high] = priceDomain(samples, 50, [21], true);

    expect(low).toBeLessThan(21);
    expect(high).toBeGreaterThan(50);
  });

  it("never goes below a price of zero", () => {
    const samples = [
      { underlying: 0.1, pnl: 0 },
      { underlying: 10, pnl: 990 },
    ];

    expect(priceDomain(samples, 10, [0.1], true)[0]).toBe(0);
  });

  const price = fc.integer({ min: 500, max: 20000 }).map((cents) => cents / 100);
  const ratio = fc.integer({ min: 60, max: 140 }).map((percent) => percent / 100);

  const scenario = fc
    .record({ spot: price, strikeRatio: ratio, widthRatio: ratio, premiumShare: ratio })
    .map(({ spot, strikeRatio, widthRatio, premiumShare }) => {
      const strike = spot * strikeRatio;
      const width = (spot * widthRatio) / 10;
      const premium = (width * premiumShare) / 2;
      const payoff = (underlying: number) =>
        Math.min(Math.max(underlying - strike, 0), width) - premium;
      const breakEven = strike + premium;
      const samples = [
        ...new Set([spot * 0.8, spot, spot * 1.2, strike, strike + width, breakEven]),
      ]
        .sort((a, b) => a - b)
        .map((underlying) => ({ underlying, pnl: payoff(underlying) }));
      return { spot, breakEven, samples, payoff, bounds: { maxGain: width - premium, premium } };
    });

  it("holds every break-even and the spot strictly inside", () => {
    fc.assert(
      fc.property(scenario, fc.boolean(), ({ spot, breakEven, samples }, framed) => {
        const [low, high] = priceDomain(samples, spot, [breakEven], framed);
        const room = Math.max(spot * 0.05, Math.abs(spot - breakEven) * 0.15);
        const lastStrike = samples.at(-1)?.underlying ?? 0;
        for (const mark of [spot, breakEven]) {
          expect(low).toBeLessThan(mark);
          expect(high).toBeGreaterThan(mark);
          if (high !== lastStrike) expect(high - mark).toBeGreaterThanOrEqual(room - 1e-9);
        }
        expect(low).toBeGreaterThanOrEqual(0);
      }),
    );
  });

  it("draws both the losing and the winning side of a crossing", () => {
    fc.assert(
      fc.property(scenario, ({ spot, breakEven, samples, bounds }) => {
        const domain = priceDomain(samples, spot, [breakEven], true);
        const curve = expiryCurve(samples, domain, {
          maxGain: bounds.maxGain,
          maxLoss: bounds.premium,
        });

        // The chart clips the line at the axis, so the sample on the losing side may sit just outside.
        expect(curve[0]?.underlying).toBeLessThanOrEqual(domain[0]);
        expect(curve.at(-1)?.underlying).toBeGreaterThanOrEqual(domain[1]);
        expect(domain[0]).toBeLessThan(breakEven);
        expect(pnlAt(curve, domain[1])).toBeGreaterThan(0);
        expect(pnlAt(curve, domain[0])).toBeLessThan(0);
      }),
    );
  });

  it("extends a capped spread exactly past its samples", () => {
    fc.assert(
      fc.property(scenario, ({ spot, breakEven, samples, payoff, bounds }) => {
        const domain = priceDomain(samples, spot, [breakEven], true);
        const curve = expiryCurve(samples, domain, {
          maxGain: bounds.maxGain,
          maxLoss: bounds.premium,
        });
        for (const edge of domain) expect(pnlAt(curve, edge)).toBeCloseTo(payoff(edge), 6);
      }),
    );
  });

  type Leg = { strike: number; right: "call" | "put"; units: number };

  function priced(legs: readonly Leg[], credit: number, spot: number, breakEvens: number[]) {
    const payoff = (underlying: number) =>
      legs.reduce(
        (sum, { strike, right, units }) =>
          sum + units * Math.max(right === "call" ? underlying - strike : strike - underlying, 0),
        credit,
      );
    const samples = [
      ...new Set([spot * 0.8, spot, spot * 1.2, ...legs.map((leg) => leg.strike), ...breakEvens]),
    ]
      .sort((a, b) => a - b)
      .map((underlying) => ({ underlying, pnl: payoff(underlying) }));
    return { payoff, samples };
  }

  it.each([
    {
      name: "an iron condor with a wider call wing",
      legs: [
        { strike: 28, right: "put", units: 1 },
        { strike: 30, right: "put", units: -1 },
        { strike: 50, right: "call", units: -1 },
        { strike: 60, right: "call", units: 1 },
      ],
      credit: 1,
      breakEvens: [29, 51],
      bounds: { maxGain: 1, maxLoss: 9 },
    },
    {
      name: "a broken-wing butterfly",
      legs: [
        { strike: 45, right: "call", units: 1 },
        { strike: 49, right: "call", units: -2 },
        { strike: 51, right: "call", units: 1 },
      ],
      credit: -1,
      breakEvens: [46],
      bounds: { maxGain: 3, maxLoss: 1 },
    },
    {
      name: "a call ratio with an unbounded loss",
      legs: [
        { strike: 28, right: "put", units: 1 },
        { strike: 30, right: "put", units: -1 },
        { strike: 50, right: "call", units: -1 },
      ],
      credit: 1,
      breakEvens: [29, 51],
      bounds: { maxGain: 1, maxLoss: "unbounded" },
    },
  ] as const)("draws the true payoff at both edges of $name", (scenario) => {
    const breakEvens = [...scenario.breakEvens];
    const { payoff, samples } = priced(scenario.legs, scenario.credit, 40, breakEvens);
    for (const framed of [true, false]) {
      const domain = priceDomain(samples, 40, breakEvens, framed);
      const curve = expiryCurve(samples, domain, scenario.bounds);

      for (const edge of domain) expect(pnlAt(curve, edge)).toBeCloseTo(payoff(edge), 6);
      expect(domain[0]).toBeLessThan(Math.min(...breakEvens));
      expect(domain[1]).toBeGreaterThan(Math.max(...breakEvens));
    }
  });
});

describe("expiryCurve", () => {
  it("extends the outermost segments to the domain edges", () => {
    const curve = expiryCurve(profitableStock, [28.5, 50], {
      maxGain: "unbounded",
      maxLoss: 305000,
    });

    expect(curve[0]).toEqual({ underlying: 28.5, pnl: expect.closeTo(-20000, 6) as number });
    expect(curve.at(-1)).toEqual({ underlying: 50, pnl: expect.closeTo(195000, 6) as number });
    expect(curve.slice(1, -1)).toEqual(profitableStock);
  });

  it("never extends past the engine's own maximum loss", () => {
    const samples = [
      { underlying: 30, pnl: -100 },
      { underlying: 30.3, pnl: 0 },
      { underlying: 31, pnl: 233 },
    ];

    expect(expiryCurve(samples, [27, 31], { maxGain: 233, maxLoss: 100 })[0]?.pnl).toBe(-100);
  });

  it("adds nothing inside the samples", () => {
    expect(
      expiryCurve(profitableStock, [31, 40], { maxGain: "unbounded", maxLoss: 305000 }),
    ).toEqual(profitableStock);
  });
});

describe("pnlNowAt", () => {
  const now = [
    { underlying: decimalString("42.23"), pnl: centavos(-4100) },
    { underlying: decimalString("52.79"), pnl: centavos(-1200) },
    { underlying: decimalString("53.31"), pnl: centavos(150) },
  ];

  it("reads the T+0 value the engine computed at the snapped underlying", () => {
    expect(pnlNowAt(now, decimalString("52.79"))).toBe(-1200);
  });

  it("reads nothing where the T+0 curve has no sample", () => {
    expect(pnlNowAt(now, decimalString("52.80"))).toBeNull();
  });

  it("reads nothing from pricing stored without a T+0 curve or with none to draw", () => {
    expect(pnlNowAt(undefined, decimalString("52.79"))).toBeNull();
    expect(pnlNowAt(null, decimalString("52.79"))).toBeNull();
  });
});
