import { describe, expect, it } from "vitest";
import {
  chartOutcomeThresholds,
  chartReadingDirections,
  chartReadingKinds,
  type ChartReadingOutcomes,
  type MarketView,
} from "../../api";
import {
  candle,
  chartView,
  randomWalkMarket,
  sessionAt,
  weekdayCalendar,
} from "../../test/chart-fixture";
import { decimalString } from "../../test/support";
import { computeChartReadingOutcomes } from "./chart-reading-outcomes";

const provenanceBase = {
  engineVersion: "0.0.0-test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [] as string[],
};

function outcomesOf(
  view: MarketView,
  tickers: string[],
  at = sessionAt(view.calendar, -1).close,
): ChartReadingOutcomes {
  const result = computeChartReadingOutcomes({ view, tickers, at }, provenanceBase);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function viewOf(series: Record<string, readonly number[]>): MarketView {
  const calendar = weekdayCalendar(Math.max(...Object.values(series).map((p) => p.length)));
  return chartView(
    calendar,
    Object.entries(series).flatMap(([ticker, prices]) =>
      prices.map((price, i) =>
        candle(ticker, sessionAt(calendar, i), {
          open: price,
          high: price,
          low: price,
          close: price,
        }),
      ),
    ),
  );
}

// Flat at 100 but for a close at 110 on session 180, then 121 five sessions later.
const oneBreakout = (count = 195): number[] =>
  Array.from({ length: count }, (_, i) => (i < 180 ? 100 : i < 185 ? 110 : 121));

describe("chartReadingOutcomes: what the price did after each reading", () => {
  it("lists each occurrence with its return over every horizon the history reaches", () => {
    const view = viewOf({ PETR4: oneBreakout() });
    const { occurrences } = outcomesOf(view, ["PETR4"]);
    expect(occurrences[0]).toEqual({
      kind: "breakout_up",
      ticker: "PETR4",
      session: sessionAt(view.calendar, 180).date,
      returns: [
        { horizon: 5, value: "0.100000" },
        { horizon: 10, value: "0.100000" },
        { horizon: 20, value: null },
      ],
    });
    expect(occurrences.map((o) => o.session)).toEqual(
      [180, 185].map((i) => sessionAt(view.calendar, i).date),
    );
  });

  it("covers a ticker from the first session with enough history before it", () => {
    const view = viewOf({ PETR4: oneBreakout(), VALE3: oneBreakout(120) });
    expect(outcomesOf(view, ["VALE3", "PETR4"]).coverage).toEqual([
      {
        ticker: "PETR4",
        from: sessionAt(view.calendar, 174).date,
        to: sessionAt(view.calendar, 194).date,
        sessions: 21,
      },
    ]);
  });

  it("gives one outcome per kind and horizon, with no figure for a sample too small", () => {
    const { outcomes } = outcomesOf(viewOf({ PETR4: oneBreakout() }), ["PETR4"]);
    expect(outcomes.map((o) => [o.kind, o.horizon])).toEqual(
      chartReadingKinds.flatMap((kind) => [5, 10, 20].map((horizon) => [kind, horizon])),
    );
    expect(outcomes.every((o) => o.direction === chartReadingDirections[o.kind])).toBe(true);
    expect(outcomes.find((o) => o.kind === "breakout_up" && o.horizon === 5)).toEqual({
      kind: "breakout_up",
      direction: "up",
      horizon: 5,
      occurrences: 2,
      sessions: 2,
      verdict: "insufficient_sample",
      statistics: null,
    });
  });

  it("reports rates, edge, interval and returns once the sample is large enough", () => {
    const { view, tickers } = randomWalkMarket({ seed: 11, tickers: 6, sessions: 500 });
    const { outcomes } = outcomesOf(view, tickers);
    const breakout = outcomes.find((o) => o.kind === "breakout_up" && o.horizon === 5);
    if (!breakout?.statistics) throw new Error("expected a large enough sample");
    const { rate, ordinaryRate, edge, interval } = breakout.statistics;
    expect(breakout.sessions).toBeGreaterThanOrEqual(chartOutcomeThresholds.minimumSessions);
    expect(Number(edge)).toBeCloseTo(Number(rate) - Number(ordinaryRate), 3);
    expect(Number(interval.low)).toBeLessThan(Number(edge));
    expect(Number(interval.high)).toBeGreaterThan(Number(edge));
  });

  it("finds no difference where every session goes the same way", () => {
    // Up a tenth every session but for a dip every eighth, so breakouts keep starting and every
    // return is up: a sample with no variance at all.
    const rising = Array.from({ length: 600 }, (_, i) => 100 + i * 0.1 - (i % 8 === 0 ? 0.15 : 0));
    const { outcomes } = outcomesOf(viewOf({ PETR4: rising }), ["PETR4"]);
    expect(
      outcomes
        .filter((o) => o.kind === "breakout_up")
        .map((o) => [o.statistics?.rate, o.statistics?.ordinaryRate, o.verdict]),
    ).toEqual(Array.from({ length: 3 }, () => ["1.0000", "1.0000", "no_difference"]));
  });

  it("counts an unchanged price as going neither way", () => {
    // Every breakout is up to a price that then stands still for longer than every horizon.
    const stairs = Array.from({ length: 1500 }, (_, i) => 100 + Math.floor(i / 25));
    const { outcomes } = outcomesOf(viewOf({ PETR4: stairs }), ["PETR4"]);
    const breakout = outcomes.find((o) => o.kind === "breakout_up" && o.horizon === 20);
    expect(breakout?.statistics?.rate).toBe("0.0000");
    expect(breakout?.verdict).toBe("worse_than_ordinary");
  });

  it("measures no return across a suspected missing corporate action", () => {
    const prices = oneBreakout().map((price, i) => (i < 183 ? price : price / 2));
    const view = viewOf({ PETR4: prices });
    const { occurrences, priceJumps } = outcomesOf(view, ["PETR4"]);
    expect(priceJumps).toEqual([
      {
        ticker: "PETR4",
        session: sessionAt(view.calendar, 183).date,
        ratio: "0.500000",
        interrupts: true,
      },
    ]);
    expect(occurrences[0]?.returns.map((r) => r.value)).toEqual([null, null, null]);
    expect(occurrences.map((o) => o.session)).toEqual([sessionAt(view.calendar, 180).date]);
  });

  it("measures the return across a collapse", () => {
    const prices = oneBreakout().map((price, i) => (i < 183 ? price : price / 2));
    const view = viewOf({ PETR4: prices });
    const collapse = sessionAt(view.calendar, 183).date;
    view.candles = view.candles.map((c) =>
      c.session === collapse ? { ...c, high: decimalString("70.00") } : c,
    );
    const { occurrences, priceJumps } = outcomesOf(view, ["PETR4"]);
    expect(priceJumps).toMatchObject([{ session: collapse, interrupts: false }]);
    expect(occurrences[0]?.returns[0]).toEqual({ horizon: 5, value: "-0.450000" });
  });

  it("reports what it left out", () => {
    const view = viewOf({ PETR4: oneBreakout(), VALE3: oneBreakout() });
    view.corporateActions = [
      {
        ticker: "VALE3",
        exDate: sessionAt(view.calendar, 10).date,
        asOf: sessionAt(view.calendar, 10).open,
        factor: decimalString("0.5"),
      },
    ];
    const at = sessionAt(view.calendar, -2).close;
    expect(outcomesOf(view, ["PETR4"], at).provenance.truncated).toEqual([
      { collection: "candles", ticker: "PETR4", dropped: 1, reason: "after_at" },
      { collection: "candles", ticker: "VALE3", dropped: 195, reason: "unreferenced_instrument" },
      {
        collection: "corporateActions",
        ticker: "VALE3",
        dropped: 1,
        reason: "unreferenced_instrument",
      },
    ]);
  });

  it("answers an empty list of tickers with no coverage", () => {
    const result = outcomesOf(viewOf({ PETR4: oneBreakout() }), []);
    expect(result.coverage).toEqual([]);
    expect(result.outcomes.every((o) => o.verdict === "insufficient_sample")).toBe(true);
  });

  it("refuses a repeated ticker and a broken view, naming where", () => {
    const view = viewOf({ PETR4: oneBreakout(), VALE3: oneBreakout() });
    const at = sessionAt(view.calendar, -1).close;
    const errorFor = (broken: MarketView, tickers: string[]) => {
      const result = computeChartReadingOutcomes({ view: broken, tickers, at }, provenanceBase);
      return result.ok ? null : result.error;
    };
    expect(errorFor(view, ["PETR4", "VALE3", "PETR4"])).toMatchObject({
      code: "invalid_input",
      path: "tickers[2]",
    });
    const candles = view.candles.map((c, i) =>
      i === 200 ? { ...c, close: decimalString("0.00") } : c,
    );
    expect(errorFor({ ...view, candles }, ["VALE3"])).toMatchObject({
      code: "invalid_input",
      path: "view.candles[200].close",
    });
    const [first] = view.candles;
    if (!first) throw new Error("fixture");
    expect(errorFor({ ...view, candles: [first, first] }, ["PETR4"])).toMatchObject({
      code: "invalid_input",
      path: "view.candles",
    });
  });
});
