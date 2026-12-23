import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  chartReadingThresholds,
  exchangeRateReadingThresholds,
  type ExchangeRateObservation,
  type ExchangeRateReading,
} from "../api";
import { pathThrough, weekdayCalendar } from "../test/chart-fixture";
import { decimalString } from "../test/support";
import { computeExchangeRateReading } from "./exchange-rate-reading";

const provenanceBase = {
  engineVersion: "0.0.0-test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [] as string[],
};

const calendar = weekdayCalendar(800);
const dateOf = (index: number): string => calendar[index]?.date ?? "";
const asOfOf = (index: number): string => `${dateOf(index)}T16:00:00.000Z`;
const END = "2030-01-01T00:00:00.000Z";

const observations = (values: readonly (number | string)[]): ExchangeRateObservation[] =>
  values.map((value, i) => ({
    date: dateOf(i),
    asOf: asOfOf(i),
    rate: decimalString(typeof value === "number" ? value.toFixed(4) : value),
  }));

function read(rates: ExchangeRateObservation[], at = END): ExchangeRateReading {
  const result = computeExchangeRateReading({ rates, at }, provenanceBase);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const reading = (values: readonly (number | string)[]) => read(observations(values));

// 5.0000, 5.0010, 5.0020, ...
const ramp = (count: number, start: number, step: number): number[] =>
  Array.from({ length: count }, (_, i) => start + i * step);

const latestOf = (r: ExchangeRateReading): (string | null)[] => r.averages.map((a) => a.latest);

describe("exchangeRateReading: averages and trend", () => {
  it("averages the last 20, 50 and 200 published rates and reads a rise as up", () => {
    const r = reading(ramp(200, 5, 0.001));
    expect(r).toMatchObject({ date: dateOf(199), rate: "5.1990", trend: "up" });
    expect(r.averages.map((a) => a.length)).toEqual([20, 50, 200]);
    // The mean of a ramp's last n rates is the one (n - 1) / 2 steps before the last.
    expect(latestOf(r)).toEqual(["5.1895", "5.1745", "5.0995"]);
    expect(r.averages.map((a) => a.points.length)).toEqual([181, 151, 1]);
    expect(r.averages[0]?.points[0]).toEqual({ date: dateOf(19), value: "5.0095" });
  });

  it("reads a fall as down", () => {
    const r = reading(ramp(200, 6, -0.001));
    expect(latestOf(r)).toEqual(["5.8105", "5.8255", "5.9005"]);
    expect(r.trend).toBe("down");
  });

  it("reads anything else as sideways", () => {
    expect(reading(ramp(200, 5, 0)).trend).toBe("sideways");
    expect(reading([...ramp(199, 5, 0.001), 5.1]).trend).toBe("sideways");
  });

  it("has no 200 average and no trend at 199 rates", () => {
    const r = reading(ramp(199, 5, 0.001));
    expect(r.trend).toBeNull();
    expect(r.averages[2]).toEqual({ length: 200, latest: null, points: [] });
  });

  it("rounds to the four places a PTAX rate is published with", () => {
    const r = reading([...ramp(19, 5, 0), 5.0007]);
    expect(r.rate).toBe("5.0007");
    expect(r.averages[0]?.latest).toBe("5.0000");
    expect(reading([...ramp(19, 5, 0), 5.0011]).averages[0]?.latest).toBe("5.0001");
  });

  it("is an empty reading, not an error, without rates", () => {
    expect(reading([])).toEqual({
      date: null,
      rate: null,
      averages: [20, 50, 200].map((length) => ({ length, latest: null, points: [] })),
      trend: null,
      lookback: null,
      levels: [],
      thresholds: exchangeRateReadingThresholds,
      notes: [],
      provenance: { ...provenanceBase, truncated: [] },
    });
  });

  it("shares the turn's size and the count of turns with the chart readings", () => {
    expect(exchangeRateReadingThresholds.turnRates).toBe(chartReadingThresholds.swingSessions);
    expect(exchangeRateReadingThresholds.levelTurns).toBe(chartReadingThresholds.levelTurns);
    expect(exchangeRateReadingThresholds.lookbackRates).toBe(
      chartReadingThresholds.lookbackSessions,
    );
  });
});

// Falls to 5.00, rises to 5.60, falls back to 5.01: two turns at the bottom and one at the top.
const twoTurns = pathThrough([
  [0, 6],
  [30, 5],
  [60, 5.6],
  [90, 5.01],
  [119, 5.3],
]);

// The same two turns, ending with the two rates that test the zone from 5.00 to 5.01.
const ending = (previous: number, latest: number): number[] => [
  ...pathThrough([
    [0, 6],
    [30, 5],
    [60, 5.6],
    [90, 5.01],
    [105, 5.3],
  ]),
  ...ramp(12, 5.3, 0),
  previous,
  latest,
];

const onlyLevel = (values: readonly number[]) => {
  const { levels } = reading(values);
  expect(levels).toHaveLength(1);
  return levels[0];
};

describe("exchangeRateReading: supports and resistances", () => {
  it("makes a level of two turns, with their dates and its zone", () => {
    expect(onlyLevel(twoTurns)).toEqual({
      role: "support",
      rate: "5.0050",
      low: "5.0000",
      high: "5.0100",
      turns: 2,
      firstTurn: dateOf(30),
      lastTurn: dateOf(90),
      test: null,
    });
    expect(reading(twoTurns).lookback).toEqual({ from: dateOf(0), rates: 120 });
  });

  it("averages three turns into one level", () => {
    const threeTurns = pathThrough([
      [0, 6],
      [20, 5],
      [40, 5.6],
      [60, 5.01],
      [80, 5.9],
      [100, 5.02],
      [119, 5.3],
    ]);
    expect(onlyLevel(threeTurns)).toMatchObject({
      rate: "5.0100",
      low: "5.0000",
      high: "5.0200",
      turns: 3,
      firstTurn: dateOf(20),
      lastTurn: dateOf(100),
    });
  });

  it("groups two rates 0.75% from their average and not one tick further", () => {
    const bottoms = (second: number) =>
      reading(
        pathThrough([
          [0, 5],
          [30, 3.97],
          [60, 4.5],
          [90, second],
          [119, 4.3],
        ]).map((price, i) => (i === 90 ? second : price)),
      ).levels;
    expect(bottoms(4.03)).toHaveLength(1);
    expect(bottoms(4.0301)).toEqual([]);
  });

  it("reads no level from 119 rates", () => {
    const short = reading(twoTurns.slice(1));
    expect(short.lookback).toBeNull();
    expect(short.levels).toEqual([]);
  });

  it("forgets a turn that left the last 120 rates", () => {
    // The first turn is at rate 30: the lookback holds its five earlier rates up to 145 rates.
    const later = (count: number) => [...twoTurns, ...ramp(count, 5.3, 0)];
    expect(reading(later(25)).levels).toHaveLength(1);
    expect(reading(later(26)).levels).toEqual([]);
  });

  it("knows a turn only once the fifth later rate is out", () => {
    const upTo = (after: number) =>
      pathThrough([
        [0, 6],
        [60, 5],
        [90, 5.6],
        [115, 5.01],
        [115 + after, 5.01 + after * 0.02],
      ]);
    expect(reading(upTo(4)).levels).toEqual([]);
    expect(reading(upTo(5)).levels).toMatchObject([{ turns: 2, lastTurn: dateOf(115) }]);
  });

  it("reads a support test when the rate comes down into the zone", () => {
    expect(onlyLevel(ending(5.05, 5.005))).toMatchObject({
      role: "support",
      test: "support_test",
    });
    expect(onlyLevel(ending(5.05, 5.01))).toMatchObject({ test: "support_test" });
    expect(onlyLevel(ending(5.05, 5))).toMatchObject({
      role: "resistance",
      test: "support_test",
    });
    expect(onlyLevel(ending(5.05, 5.0101))).toMatchObject({ test: null });
  });

  it("reads a resistance test when the rate comes up into the zone", () => {
    expect(onlyLevel(ending(4.95, 5))).toMatchObject({
      role: "resistance",
      test: "resistance_test",
    });
    expect(onlyLevel(ending(4.95, 5.01))).toMatchObject({
      role: "support",
      test: "resistance_test",
    });
    expect(onlyLevel(ending(4.95, 4.9999))).toMatchObject({ test: null });
  });

  it("reads neither when the rate jumps through the whole zone", () => {
    expect(onlyLevel(ending(5.05, 4.95))).toMatchObject({ role: "resistance", test: null });
    expect(onlyLevel(ending(4.95, 5.05))).toMatchObject({ role: "support", test: null });
  });
});

// Multiples of 0.02, so every average is exact at four places.
const walk = fc
  .array(fc.integer({ min: -3, max: 3 }), { minLength: 1, maxLength: 260 })
  .map((steps) => {
    let ticks = 250;
    return steps.map((step) => {
      ticks += step;
      return new Decimal(ticks).mul("0.02").toFixed(4);
    });
  });

describe("exchangeRateReading: invariants", () => {
  it("never reads a rate published after `at`", () => {
    fc.assert(
      fc.property(walk, fc.nat(), walk, (values, cut, others) => {
        const known = (cut % values.length) + 1;
        const at = asOfOf(known - 1);
        const past = observations(values).slice(0, known);
        const future = observations([...values.slice(0, known), ...others]).slice(known);
        expect(read([...past, ...future], at)).toEqual(read(past, at));
      }),
    );
  });

  it("does not depend on the order the rates come in", () => {
    fc.assert(
      fc.property(
        walk.chain((values) => {
          const rows = observations(values);
          return fc.tuple(
            fc.constant(rows),
            fc.shuffledSubarray(rows, { minLength: rows.length, maxLength: rows.length }),
          );
        }),
        ([rows, shuffled]) => {
          expect(read(shuffled)).toEqual(read(rows));
        },
      ),
    );
  });

  it("scales with the rate: doubling every rate doubles the figures and keeps the labels", () => {
    fc.assert(
      fc.property(walk, (values) => {
        const once = reading(values);
        const twice = reading(values.map((v) => new Decimal(v).mul(2).toFixed(4)));
        const doubled = (value: string | null): string | null =>
          value === null ? null : new Decimal(value).mul(2).toFixed(4);
        expect(twice.trend).toBe(once.trend);
        expect(latestOf(twice)).toEqual(latestOf(once).map(doubled));
        expect(twice.levels.map((l) => [l.role, l.turns, l.test, l.firstTurn, l.lastTurn])).toEqual(
          once.levels.map((l) => [l.role, l.turns, l.test, l.firstTurn, l.lastTurn]),
        );
        for (const [i, level] of twice.levels.entries()) {
          const base = once.levels[i];
          if (!base) throw new Error("level");
          // A level is a mean of turns, which need not be exact at four places.
          expect(
            new Decimal(level.rate).sub(new Decimal(base.rate).mul(2)).abs().toNumber(),
          ).toBeLessThanOrEqual(0.0002);
          expect([level.low, level.high]).toEqual([doubled(base.low), doubled(base.high)]);
        }
      }),
    );
  });
});

describe("exchangeRateReading: errors", () => {
  const errorOf = (rates: ExchangeRateObservation[], at = END) => {
    const result = computeExchangeRateReading({ rates, at }, provenanceBase);
    return result.ok ? null : result.error;
  };
  const [first, second] = observations([5, 5.1]) as [
    ExchangeRateObservation,
    ExchangeRateObservation,
  ];

  it("refuses two visible rows for one date", () => {
    expect(errorOf([first, { ...second, date: first.date }])).toEqual({
      code: "invalid_input",
      path: "rates[1].date",
      message: "a date must have one rate",
    });
  });

  it("accepts a second row for a date that is not out yet", () => {
    expect(errorOf([first, { ...first, asOf: END }], first.asOf)).toBeNull();
  });

  it.each(["0", "0.0000", "-5.1", "abc", "", "Infinity", "NaN"])("refuses the rate %j", (rate) => {
    expect(errorOf([first, { ...second, rate: decimalString(rate) }])).toEqual({
      code: "invalid_input",
      path: "rates[1].rate",
      message: "a rate must be a strictly positive decimal",
    });
  });
});
