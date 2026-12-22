import { describe, expect, it } from "vitest";
import { chartReadingThresholds, type Candle, type MarketView } from "../../api";
import {
  candle,
  chartView,
  pathThrough,
  sessionAt,
  weekdayCalendar,
} from "../../test/chart-fixture";
import { decimalString } from "../../test/support";
import { computeChartReadings } from "./chart-readings";

const provenanceBase = {
  engineVersion: "0.0.0-test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [] as string[],
};

const flat = (price: number) => ({ open: price, high: price, low: price, close: price });

// One flat candle per price; the last price is at the calendar's last session.
function viewOf(prices: readonly number[], quantityOfLast = 1000): MarketView {
  const calendar = weekdayCalendar(prices.length);
  return chartView(
    calendar,
    prices.map((price, i) =>
      candle("PETR4", sessionAt(calendar, i), {
        ...flat(price),
        quantity: i === prices.length - 1 ? quantityOfLast : 1000,
      }),
    ),
  );
}

function read(view: MarketView, at = sessionAt(view.calendar, -1).close) {
  const result = computeChartReadings({ view, ticker: "PETR4", at }, provenanceBase);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const dates = (view: MarketView, ...indexes: number[]): string[] =>
  indexes.map((i) => sessionAt(view.calendar, i).date);

// A slow zigzag between 100 and 110, turning every ten sessions.
const zigzag = (count: number): number[] =>
  pathThrough(
    Array.from({ length: Math.ceil(count / 10) + 1 }, (_, i): [number, number] => [
      i * 10,
      i % 2 === 0 ? 100 : 110,
    ]),
  ).slice(0, count);

describe("chartReadings: what one ticker's candles show at a session", () => {
  it("reads levels, with their role from the close and their turns from both ends of the lookback", () => {
    const view = viewOf(zigzag(186));
    const reading = read(view);
    expect(reading).toMatchObject({
      ticker: "PETR4",
      session: dates(view, 185)[0],
      close: "105.00",
    });
    // The lookback is sessions 66 to 185; its first swing needs 71, its last 180.
    expect(reading.lookback).toEqual({ from: dates(view, 66)[0], sessions: 120, candles: 120 });
    expect(reading.levels).toEqual([
      {
        role: "support",
        price: "100.00",
        low: "100.00",
        high: "100.00",
        turns: 6,
        firstTurn: dates(view, 80)[0],
        lastTurn: dates(view, 180)[0],
        test: null,
      },
      {
        role: "resistance",
        price: "110.00",
        low: "110.00",
        high: "110.00",
        turns: 5,
        firstTurn: dates(view, 90)[0],
        lastTurn: dates(view, 170)[0],
        test: null,
      },
    ]);
    expect(reading.swings.at(-1)).toEqual({
      kind: "low",
      session: dates(view, 180)[0],
      price: "100.00",
      confirmedAt: dates(view, 185)[0],
    });
    expect(reading.thresholds).toBe(chartReadingThresholds);
  });

  it("names the level under test and counts the test once, at the session it starts", () => {
    const base = zigzag(186);
    const tested = read(viewOf([...base, 104, 100]));
    expect(tested.levels[0]).toMatchObject({ price: "100.00", test: "support_test" });
    expect(tested.holding).toContain("support_test");
    expect(tested.started).toContain("support_test");
    expect(read(viewOf([...base, 104])).holding).not.toContain("support_test");
  });

  it("reads a breakout with its level and volume, started only on its first session", () => {
    const base = zigzag(186);
    const first = read(viewOf([...base, 111], 2500));
    expect(first.breakout).toEqual({ direction: "up", level: "110.00", volumeRatio: "2.500000" });
    expect(first.holding).toContain("breakout_up");
    expect(first.started).toContain("breakout_up");
    const second = read(viewOf([...base, 111, 112]));
    expect(second.holding).toContain("breakout_up");
    expect(second.started).not.toContain("breakout_up");
    expect(read(viewOf([...base, 99])).started).toContain("breakout_down");
  });

  it("reads where the close sits between the swing's ends, with each ratio's price", () => {
    const view = viewOf(
      pathThrough([
        [0, 130],
        [140, 130],
        [150, 100],
        [170, 200],
        [180, 150],
      ]),
    );
    const reading = read(view);
    expect(reading.retracement).toEqual({
      direction: "up",
      start: { session: dates(view, 150)[0], price: "100.00" },
      end: { session: dates(view, 170)[0], price: "200.00" },
      retraced: "0.500000",
      levels: [
        { ratio: "0.382", price: "161.80" },
        { ratio: "0.5", price: "150.00" },
        { ratio: "0.618", price: "138.20" },
      ],
    });
    expect(reading.holding).toContain("upswing_retracement");
  });

  it("reports the retracement outside the zone without holding it", () => {
    const reading = read(
      viewOf(
        pathThrough([
          [0, 130],
          [140, 130],
          [150, 100],
          [170, 200],
          [180, 190],
        ]),
      ),
    );
    expect(reading.retracement?.retraced).toBe("0.100000");
    expect(reading.holding).not.toContain("upswing_retracement");
  });

  it("holds a figure from the session that confirms it for 20 sessions", () => {
    const prices = pathThrough([
      [0, 95],
      [120, 95],
      [130, 110],
      [140, 100],
      [150, 120],
      [160, 100],
      [170, 110],
      [190, 90],
      [220, 90],
    ]);
    const at = (index: number) => read(viewOf(prices.slice(0, index + 1)));
    const confirmed = at(181);
    const view = viewOf(prices);
    expect(at(180).figures).toEqual([]);
    expect(confirmed.figures).toEqual([
      {
        kind: "head_and_shoulders",
        points: [130, 140, 150, 160, 170].map((i, n) => ({
          session: dates(view, i)[0],
          price: ["110.00", "100.00", "120.00", "100.00", "110.00"][n],
        })),
        neckline: {
          from: { session: dates(view, 140)[0], price: "100.00" },
          to: { session: dates(view, 181)[0], price: "100.00" },
        },
        confirmedAt: dates(view, 181)[0],
      },
    ]);
    expect(confirmed.started).toContain("head_and_shoulders");
    expect(at(182).started).not.toContain("head_and_shoulders");
    expect(at(200).holding).toContain("head_and_shoulders");
    expect(at(201).holding).not.toContain("head_and_shoulders");
  });

  it("is empty, not an error, below the 175 sessions it needs", () => {
    const short = read(viewOf(zigzag(174)));
    expect(short).toMatchObject({
      close: "107.00",
      lookback: null,
      swings: [],
      levels: [],
      breakout: null,
      retracement: null,
      figures: [],
      holding: [],
      started: [],
    });
    expect(read(viewOf(zigzag(175))).lookback).not.toBeNull();
  });

  it("is empty for a ticker with no candle", () => {
    const view = viewOf(zigzag(186));
    const result = computeChartReadings(
      { view, ticker: "VALE3", at: sessionAt(view.calendar, -1).close },
      provenanceBase,
    );
    expect(result).toMatchObject({
      ok: true,
      value: { session: null, close: null, lookback: null },
    });
    expect(result.ok && result.value.provenance.truncated).toEqual([
      { collection: "candles", ticker: "PETR4", dropped: 186, reason: "unreferenced_instrument" },
    ]);
  });

  it("counts the lookback in calendar sessions and says how many had a candle", () => {
    const view = viewOf(zigzag(186));
    const [missing] = dates(view, 120);
    view.candles = view.candles.filter((c) => c.session !== missing);
    expect(read(view).lookback).toMatchObject({ sessions: 120, candles: 119 });
    // The swing low at 120 is gone, and so are the swings its session helped confirm.
    expect(read(view).levels.map((l) => l.turns)).toEqual([5, 5]);
  });

  it("leaves out a candle whose session the calendar does not carry", () => {
    const view = viewOf(zigzag(186));
    const saturday = {
      date: "2024-08-31",
      open: "2024-08-31T13:00:00.000Z",
      close: "2024-08-31T21:00:00.000Z",
    };
    const stray: Candle = candle("PETR4", saturday, flat(500));
    const withStray = { ...view, candles: [...view.candles, stray] };
    expect(read(withStray)).toEqual(read(view));
  });

  it("starts a figure confirmed right after a session without a candle", () => {
    const view = viewOf(
      pathThrough([
        [0, 95],
        [120, 95],
        [130, 110],
        [140, 100],
        [150, 120],
        [160, 100],
        [170, 110],
        [190, 90],
      ]),
    );
    const [missing] = dates(view, 180);
    view.candles = view.candles.filter((c) => c.session !== missing);
    const at = (index: number) => read(view, sessionAt(view.calendar, index).close);
    expect(at(181).started).toEqual(["head_and_shoulders"]);
    expect(at(182).started).toEqual([]);
  });

  it("starts no other kind the session after one without a candle", () => {
    const view = viewOf([...zigzag(186), 104, 100]);
    const [missing] = dates(view, 186);
    view.candles = view.candles.filter((c) => c.session !== missing);
    expect(read(view).started).toEqual([]);
  });

  describe("a split", () => {
    const beforeSplit = zigzag(186);
    // The price halves at session 176, as a 2-for-1 split leaves it.
    const halved = beforeSplit.map((price, i) => (i < 176 ? price : price / 2));

    it("reads through one the view has a factor for as if it had not happened", () => {
      const view = viewOf(halved);
      const exSession = sessionAt(view.calendar, 176);
      view.corporateActions = [
        {
          ticker: "PETR4",
          exDate: exSession.date,
          asOf: exSession.open,
          factor: decimalString("0.5"),
        },
      ];
      const reading = read(view);
      expect(reading.priceJumps).toEqual([]);
      expect(reading.levels.map((l) => [l.price, l.turns])).toEqual([
        ["50.00", 6],
        ["55.00", 5],
      ]);
    });

    it("reads nothing across one the view has no factor for, and says where it is", () => {
      const view = viewOf(halved);
      const at = sessionAt(view.calendar, 177).close;
      const reading = read(view, at);
      expect(reading.priceJumps).toEqual([
        { ticker: "PETR4", session: dates(view, 176)[0], ratio: "0.495238", interrupts: true },
      ]);
      expect(reading.breakout).toBeNull();
      expect(reading.levels).toEqual([]);
      expect(reading.lookback?.candles).toBe(2);
    });

    describe("told from a collapse by the range the session traded over", () => {
      // Every session trades 1% to each side of its close but for the one the price halves at and
      // one before it.
      const halvedWithRange = (widest: number, atTheHalving: number, sessionsBefore = 5) => {
        const view = viewOf(halved);
        view.candles = view.candles.map((c, i) => {
          const share = i === 176 ? atTheHalving : i === 176 - sessionsBefore ? widest : 0.01;
          const close = Number(c.close);
          return candle("PETR4", sessionAt(view.calendar, i), {
            open: close,
            high: close * (1 + share),
            low: close * (1 - share),
            close,
          });
        });
        return view;
      };

      it("reads across a session that ranged wider than the 20 before it, and still lists it", () => {
        const view = halvedWithRange(0.04, 0.05);
        const reading = read(view, sessionAt(view.calendar, 176).close);
        expect(reading.priceJumps).toMatchObject([
          { session: dates(view, 176)[0], interrupts: false },
        ]);
        expect(reading.lookback?.candles).toBe(120);
        expect(reading.started).toContain("breakout_down");
      });

      it("does not read across one that ranged no wider than the widest of them", () => {
        const view = halvedWithRange(0.04, 0.04);
        expect(read(view).priceJumps).toMatchObject([{ interrupts: true }]);
      });

      it("compares with the 20 sessions before it and no earlier", () => {
        expect(read(halvedWithRange(0.06, 0.05, 20)).priceJumps[0]?.interrupts).toBe(true);
        expect(read(halvedWithRange(0.06, 0.05, 21)).priceJumps[0]?.interrupts).toBe(false);
      });

      it("does not read across one with a candle missing among the 20 sessions before it", () => {
        const view = halvedWithRange(0.01, 0.05);
        const [missing] = dates(view, 160);
        view.candles = view.candles.filter((c) => c.session !== missing);
        expect(read(view).priceJumps).toMatchObject([{ interrupts: true }]);
      });
    });

    it.each([
      ["a fall to exactly 70%", 100, 70, 1],
      ["a fall to just above it", 100, 70.01, 0],
      ["a rise whose inverse is exactly 70%", 70, 100, 1],
      ["a rise just short of it", 70.01, 100, 0],
    ])("flags %s", (_, before, after, jumps) => {
      const prices = [...Array.from({ length: 180 }, () => before), after];
      expect(read(viewOf(prices)).priceJumps).toHaveLength(jumps);
    });
  });

  it("reads a restated candle at its latest visible version", () => {
    const view = viewOf([...zigzag(186), 111]);
    const last = sessionAt(view.calendar, -1);
    const restated: Candle = {
      ...candle("PETR4", last, flat(109)),
      asOf: last.close.replace("21:00", "22:00"),
    };
    const both = { ...view, candles: [...view.candles, restated] };
    expect(read(both).breakout).toMatchObject({ direction: "up" });
    expect(read(both, restated.asOf).breakout).toBeNull();
  });

  it("refuses a broken view", () => {
    const view = viewOf(zigzag(186));
    const at = sessionAt(view.calendar, -1).close;
    const [first] = view.candles;
    if (!first) throw new Error("fixture");
    const codeFor = (broken: MarketView) => {
      const result = computeChartReadings({ view: broken, ticker: "PETR4", at }, provenanceBase);
      return result.ok ? null : result.error;
    };
    expect(codeFor({ ...view, candles: [first, ...view.candles] })).toMatchObject({
      code: "invalid_input",
      path: "view.candles",
    });
    expect(codeFor({ ...view, candles: [{ ...first, low: decimalString("0.00") }] })).toMatchObject(
      { code: "invalid_input", path: "view.candles[0].low" },
    );
  });
});
