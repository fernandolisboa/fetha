import { describe, expect, it } from "vitest";
import { chartBar, flatBars, pathThrough } from "../../test/chart-fixture";
import type { ChartBar } from "./chart-series";
import { findFigures } from "./figures";
import { findSwings } from "./swings";

const figuresOf = (bars: readonly (ChartBar | undefined)[]) =>
  findFigures(bars, findSwings(bars)).map((f) => ({
    kind: f.kind,
    points: f.points.map((p) => p.position),
    confirmed: f.confirmed,
    until: f.until,
    neckline: f.neckline.to.price.toNumber(),
  }));
const figures = (prices: readonly (number | null)[]) => figuresOf(flatBars(prices));

type Corners = [number, number][];
// Mirrors a path around 100, so every top is the same distance above it as a bottom is below.
const mirrored = (corners: Corners): Corners => corners.map(([i, price]) => [i, 200 - price]);

// Shoulders at 110, head at 120, neckline at 100, last swing at session 50.
const headAndShoulders = (over: Partial<Record<"e1" | "e2" | "e3" | "e4" | "e5", number>> = {}) => {
  const { e1 = 110, e2 = 100, e3 = 120, e4 = 100, e5 = 110 } = over;
  return [
    [0, 95],
    [10, e1],
    [20, e2],
    [30, e3],
    [40, e4],
    [50, e5],
    [70, 90],
  ] as Corners;
};

describe("head and shoulders", () => {
  it("is confirmed at the first close below its neckline", () => {
    // From 110 at session 50 down a point a session: 100 at 60, 99 at 61.
    expect(figures(pathThrough(headAndShoulders()))).toEqual([
      {
        kind: "head_and_shoulders",
        points: [10, 20, 30, 40, 50],
        confirmed: 61,
        until: 80,
        neckline: 100,
      },
    ]);
  });

  it("reads the inverse figure as its mirror", () => {
    expect(figures(pathThrough(mirrored(headAndShoulders())))).toEqual([
      {
        kind: "inverse_head_and_shoulders",
        points: [10, 20, 30, 40, 50],
        confirmed: 61,
        until: 80,
        neckline: 100,
      },
    ]);
  });

  it("extends a sloping neckline to the session that crosses it", () => {
    // 100 at 20 and 102 at 40 make 104.1 at 61 and 103.9 at 59; the close is 109 - (s - 51).
    const [figure] = figures(pathThrough(headAndShoulders({ e4: 102 })));
    expect(figure).toMatchObject({ kind: "head_and_shoulders", confirmed: 57, neckline: 103.7 });
  });

  it("stops holding the session before a close back above the last shoulder", () => {
    const failed = pathThrough([...headAndShoulders().slice(0, 6), [62, 98], [70, 111], [90, 111]]);
    const [figure] = figures(failed);
    expect(figure).toMatchObject({ confirmed: 61, until: 69 });
  });

  it("waits for the last shoulder to be known, even when the neckline gave way before", () => {
    const steep = pathThrough([...headAndShoulders().slice(0, 6), [53, 95], [70, 90]]);
    expect(figures(steep)).toMatchObject([{ confirmed: 55 }]);
  });

  it("skips sessions without a candle after the last shoulder is known", () => {
    const prices: (number | null)[] = pathThrough(headAndShoulders());
    prices[61] = null;
    expect(figures(prices)).toMatchObject([{ confirmed: 62 }]);
  });

  it("keeps only the furthest of two highs with no swing low between them", () => {
    // Highs at 24 (118) and 30 (120) with a dip too short to be a swing low of its own.
    const prices = pathThrough([
      [0, 95],
      [10, 110],
      [18, 100],
      [24, 118],
      [27, 117],
      [30, 117.5],
      [36, 120],
      [44, 100],
      [54, 110],
      [74, 90],
    ]);
    expect(figures(prices)).toMatchObject([
      { kind: "head_and_shoulders", points: [10, 18, 36, 44, 54] },
    ]);
  });

  it("leaves out a session that is both a swing high and a swing low", () => {
    const bars = flatBars(pathThrough(headAndShoulders()));
    bars[50] = chartBar({ high: 110, low: 90, close: 109 });
    expect(figuresOf(bars)).toEqual([]);
  });

  it("does not reach back past its 120-session lookback", () => {
    const stretched = (first: number): Corners => [
      [0, 95],
      [first, 110],
      [first + 30, 100],
      [first + 60, 120],
      [first + 85, 100],
      [140, 110],
      [160, 90],
    ];
    // The last shoulder is known at 145, so the window opens at 26 and its first swing needs 31.
    expect(figures(pathThrough(stretched(31)))).toHaveLength(1);
    expect(figures(pathThrough(stretched(30)))).toHaveLength(0);
  });
});

// Tops at 110 on sessions 10 and `second`, trough at 100 halfway.
const doubleTop = (second = 40, over: Partial<Record<"first" | "trough" | "last", number>> = {}) =>
  [
    [0, 95],
    [10, over.first ?? 110],
    [Math.floor((10 + second) / 2), over.trough ?? 100],
    [second, over.last ?? 110],
    [second + 20, 90],
  ] as Corners;

describe("double top and bottom", () => {
  it("is confirmed at the first close below the trough between the tops", () => {
    expect(figures(pathThrough(doubleTop()))).toEqual([
      { kind: "double_top", points: [10, 25, 40], confirmed: 51, until: 70, neckline: 100 },
    ]);
    expect(figures(pathThrough(mirrored(doubleTop())))).toEqual([
      { kind: "double_bottom", points: [10, 25, 40], confirmed: 51, until: 70, neckline: 100 },
    ]);
  });

  it("uses the nearest earlier top that qualifies", () => {
    const three = pathThrough([
      [0, 95],
      [10, 110],
      [22, 100],
      [35, 110],
      [47, 101],
      [60, 110],
      [80, 90],
    ]);
    expect(figures(three)).toContainEqual(
      expect.objectContaining({ kind: "double_top", points: [35, 47, 60] }),
    );
  });
});

// The engine reads a figure of lows with the opposite comparisons, so each rule is checked on both.
describe.each([
  { of: "highs", kinds: ["head_and_shoulders", "double_top"], place: (price: number) => price },
  {
    of: "lows",
    kinds: ["inverse_head_and_shoulders", "double_bottom"],
    place: (price: number) => 400 - price,
  },
])("a shape that comes close to a figure of $of", ({ kinds: [five, two], place }) => {
  const read = (corners: Corners) =>
    figures(pathThrough(corners.map(([i, price]) => [i, place(price)])));
  const kindsOf = (corners: Corners) => read(corners).map((f) => f.kind);
  // Around 200, where 1.5% of the average of a pair is the same on either side of it.
  const lift = (corners: Corners): Corners =>
    corners.map(([i, price]) => [i, price < 180 ? price + 90 : price]);
  const shoulders = (over: Parameters<typeof headAndShoulders>[0] = {}) =>
    lift(headAndShoulders({ e1: 210, e2: 190, e3: 230, e4: 190, e5: 210, ...over }));
  const upToTheLastShoulder = shoulders().slice(0, 6);
  const tops = (second = 40, over: Parameters<typeof doubleTop>[1] = {}) =>
    lift(doubleTop(second, { first: 210, trough: 190, last: 210, ...over }));

  it("matches as the shape it comes close to", () => {
    expect(kindsOf(shoulders())).toEqual([five]);
    expect(kindsOf(tops())).toEqual([two]);
  });

  it.each([
    ["the shoulders differ by more than the tolerance", { e5: 217 }],
    ["the troughs differ by more than the tolerance", { e4: 196.5 }],
    ["the head is no further than a shoulder", { e3: 210 }],
    ["the head is short of the shoulders", { e3: 205 }],
  ])("does not match when %s", (_, over) => {
    expect(kindsOf(shoulders(over))).not.toContain(five);
  });

  it("matches shoulders at the tolerance and not a cent past it", () => {
    // 203 and 197 are each 1.5% from 200.
    const at = (e1: number, e5: number) => kindsOf(shoulders({ e1, e2: 186, e4: 186, e5 }));
    expect(at(203, 197)).toEqual([five]);
    expect(at(203.01, 197)).toEqual([]);
  });

  it("is not a figure while no close is past the neckline", () => {
    expect(read([...upToTheLastShoulder, [90, 190]])).toEqual([]);
  });

  it("expires when the neckline is not crossed within 20 sessions of the last shoulder", () => {
    const slow = (reach: number) =>
      read([...upToTheLastShoulder, [reach - 1, 190], [reach, 189], [90, 189]]);
    expect(slow(70)).toMatchObject([{ kind: five, confirmed: 70 }]);
    expect(slow(71)).toEqual([]);
  });

  it("is undone by a close past the last shoulder before the neckline gives way", () => {
    expect(read([...upToTheLastShoulder, [56, 200], [60, 210.5], [66, 185]])).toEqual([]);
  });

  it("does not count a neckline break the price has taken back by the time the shoulder is known", () => {
    expect(read([...upToTheLastShoulder, [52, 185], [54, 200], [75, 199]])).toEqual([]);
  });

  it("needs the two ends of a double more than 22 sessions apart", () => {
    expect(kindsOf(tops(33))).toEqual([two]);
    expect(kindsOf(tops(32))).toEqual([]);
  });

  it("needs the two ends of a double within tolerance of each other", () => {
    expect(kindsOf(tops(40, { first: 203, trough: 186, last: 197 }))).toEqual([two]);
    expect(kindsOf(tops(40, { first: 203.01, trough: 186, last: 197 }))).toEqual([]);
  });

  it("needs a middle further from the two ends than the tolerance", () => {
    expect(kindsOf(tops(40, { trough: 205 }))).toEqual([]);
    expect(kindsOf(tops(40, { trough: 202 }))).toEqual([two]);
  });

  it("does not match with a further extreme between the two ends", () => {
    const between: Corners = [
      [0, 185],
      [10, 210],
      [17, 190],
      [24, 216],
      [31, 190],
      [40, 210],
      [60, 180],
    ];
    expect(kindsOf(between)).not.toContain(two);
  });

  it("is undone by a close past the further of the two ends", () => {
    const failed: Corners = [
      [0, 185],
      [10, 210],
      [25, 190],
      [40, 209],
      [47, 200],
      [54, 218],
      [59, 185],
    ];
    expect(read(failed)).toEqual([]);
  });
});
