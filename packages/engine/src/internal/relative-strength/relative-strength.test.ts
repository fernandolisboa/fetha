import { describe, expect, it } from "vitest";
import {
  relativeStrengthThresholds,
  type Candle,
  type MarketView,
  type RelativeStrength,
  type RelativeStrengthInput,
} from "../../api";
import {
  AZEV_EX_DATE,
  azevCandles,
  candle,
  chartView,
  sessionAt,
  weekdayCalendar,
  weekdaySessions,
} from "../../test/chart-fixture";
import { decimalString } from "../../test/support";
import { rankMomentums } from "./momentum";
import { computeRelativeStrength } from "./relative-strength";

const provenanceBase = {
  engineVersion: "test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

const calendar = weekdayCalendar(300);
// The reading session, and the two ends of the period it measures.
const s = 270;
const from = s - 252;
const to = s - 21;
const at = sessionAt(calendar, s).close;

type PriceAt = (index: number) => number | null;

// 10 up to the start of the period, 12 from its end on.
const risen: PriceAt = (i) => (i <= from ? 10 : i >= to ? 12 : 11);

const candlesOf = (ticker: string, priceAt: PriceAt, last = s): Candle[] =>
  Array.from({ length: last + 1 }, (_, i) => i).flatMap((i) => {
    const price = priceAt(i);
    return price === null
      ? []
      : [
          candle(ticker, sessionAt(calendar, i), {
            open: price,
            high: price,
            low: price,
            close: price,
          }),
        ];
  });

const without =
  (priceAt: PriceAt, first: number, last: number): PriceAt =>
  (i) =>
    i >= first && i <= last ? null : priceAt(i);

function read(input: RelativeStrengthInput): RelativeStrength {
  const result = computeRelativeStrength(input, provenanceBase);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

function readOne(priceAt: PriceAt, patch: Partial<MarketView> = {}) {
  const view = { ...chartView(calendar, candlesOf("AAAA3", priceAt)), ...patch };
  const reading = read({ view, tickers: ["AAAA3"], at });
  return { momentum: reading.ranked[0]?.momentum, reason: reading.excluded[0]?.reason };
}

describe("computeRelativeStrength", () => {
  it("measures the close 21 sessions ago over the close 252 sessions ago", () => {
    const reading = read({
      view: chartView(calendar, candlesOf("AAAA3", risen)),
      tickers: ["AAAA3"],
      at,
    });
    expect(reading).toEqual({
      session: sessionAt(calendar, s).date,
      from: sessionAt(calendar, from).date,
      to: sessionAt(calendar, to).date,
      ranked: [{ ticker: "AAAA3", momentum: "0.200000", rank: 1, group: null }],
      excluded: [],
      median: "0.200000",
      thresholds: relativeStrengthThresholds,
      notes: [],
      provenance: { ...provenanceBase, truncated: [] },
    });
  });

  it("is unchanged by what the skipped month did, a jump included", () => {
    expect(readOne((i) => (i > to ? 6 : risen(i)))).toEqual({ momentum: "0.200000" });
    expect(readOne((i) => (i > to ? 40 : risen(i)))).toEqual({ momentum: "0.200000" });
  });

  it("needs a candle among the last 6 sessions", () => {
    expect(readOne(without(risen, s - 4, s))).toEqual({ momentum: "0.200000" });
    expect(readOne(without(risen, s - 5, s))).toEqual({ reason: "no_recent_price" });
  });

  it("takes a close up to 5 sessions older at either end of the period", () => {
    expect(readOne(without(risen, to - 4, to))).toEqual({ momentum: "0.100000" });
    expect(readOne(without(risen, to - 5, to))).toEqual({ reason: "short_history" });
    expect(readOne(without(risen, from - 4, from))).toEqual({ momentum: "0.200000" });
    expect(readOne(without(risen, from - 5, from))).toEqual({ reason: "short_history" });
  });

  it("needs a candle on 80% of the 253 sessions", () => {
    // 202 candles are under 80% of 253; 203 are not.
    expect(readOne(without(risen, from + 1, from + 50))).toEqual({ momentum: "0.200000" });
    expect(readOne(without(risen, from + 1, from + 51))).toEqual({ reason: "thin_trading" });
  });

  it("is not ranked across a missing split, and the typed factor restores it", () => {
    const split = from + 100;
    const prices: PriceAt = (i) => (i >= split ? (risen(i) ?? 0) / 2 : risen(i));
    expect(readOne(prices)).toEqual({ reason: "price_jump" });
    expect(
      readOne(prices, {
        corporateActions: [
          {
            ticker: "AAAA3",
            exDate: sessionAt(calendar, split).date,
            asOf: sessionAt(calendar, split).open,
            factor: decimalString("0.5"),
          },
        ],
      }),
    ).toEqual({ momentum: "0.200000" });
  });

  it("leaves AZEV3 out across its unrecorded reverse split, and ranks it with the factor", () => {
    const sessions = weekdaySessions("2025-11-03", "2026-12-22", ["2026-06-04"]);
    const view = chartView(sessions, azevCandles(sessions));
    const input = { view, tickers: ["AZEV3"], at: sessionAt(sessions, -1).close };
    const without = read(input);
    expect(without.ranked).toEqual([]);
    expect(without.excluded).toEqual([{ ticker: "AZEV3", reason: "price_jump" }]);

    const exSession = sessions.find((session) => session.date === AZEV_EX_DATE);
    const factored = read({
      ...input,
      view: {
        ...view,
        corporateActions: [
          {
            ticker: "AZEV3",
            exDate: AZEV_EX_DATE,
            asOf: exSession?.open ?? "",
            factor: decimalString("20"),
          },
        ],
      },
    });
    expect(factored.excluded).toEqual([]);
    expect(factored.ranked.map((r) => r.ticker)).toEqual(["AZEV3"]);
  });

  it("gives the first reason that applies", () => {
    const jumped: PriceAt = (i) => (i >= from + 100 ? 40 : risen(i));
    const thin = without(jumped, from + 1, from + 90);
    expect(readOne(thin)).toEqual({ reason: "thin_trading" });
    const shortToo = without(thin, from - 5, from);
    expect(readOne(shortToo)).toEqual({ reason: "short_history" });
    expect(readOne(without(shortToo, s - 5, s))).toEqual({ reason: "no_recent_price" });
  });

  it("ranks by momentum with ties by ticker, and lists the excluded by ticker", () => {
    const view = chartView(calendar, [
      ...candlesOf("CCCC3", risen),
      ...candlesOf("BBBB3", risen),
      ...candlesOf("AAAA3", (i) => (i >= to ? 11 : 10)),
    ]);
    const reading = read({ view, tickers: ["ZZZZ3", "CCCC3", "AAAA3", "DDDD3", "BBBB3"], at });
    expect(reading.ranked.map((r) => [r.ticker, r.momentum, r.rank])).toEqual([
      ["BBBB3", "0.200000", 1],
      ["CCCC3", "0.200000", 2],
      ["AAAA3", "0.100000", 3],
    ]);
    expect(reading.excluded).toEqual([
      { ticker: "DDDD3", reason: "no_recent_price" },
      { ticker: "ZZZZ3", reason: "no_recent_price" },
    ]);
    expect(reading.median).toBe("0.200000");
  });

  it("reads the last session closed at the instant, and reports what it dropped", () => {
    const view = chartView(calendar, [
      ...candlesOf("AAAA3", risen, s + 3),
      ...candlesOf("OUTR3", risen, 1),
    ]);
    view.corporateActions = [
      {
        ticker: "OUTR3",
        exDate: sessionAt(calendar, 1).date,
        asOf: sessionAt(calendar, 1).open,
        factor: decimalString("0.5"),
      },
    ];
    const reading = read({ view, tickers: ["AAAA3"], at: sessionAt(calendar, s + 1).open });
    expect(reading.session).toBe(sessionAt(calendar, s).date);
    expect(reading.provenance.truncated).toEqual([
      { collection: "candles", ticker: "AAAA3", dropped: 3, reason: "after_at" },
      { collection: "candles", ticker: "OUTR3", dropped: 2, reason: "unreferenced_instrument" },
      {
        collection: "corporateActions",
        ticker: "OUTR3",
        dropped: 1,
        reason: "unreferenced_instrument",
      },
    ]);
  });

  it("is short_history for every ticker when fewer than 253 sessions closed", () => {
    const view = chartView(calendar, candlesOf("AAAA3", risen));
    for (const [index, session] of [
      [251, sessionAt(calendar, 251).date],
      [-1, null],
    ] as const) {
      const reading = read({
        view,
        tickers: ["BBBB3", "AAAA3"],
        at: index < 0 ? "2023-01-01T00:00:00.000Z" : sessionAt(calendar, index).close,
      });
      expect(reading).toMatchObject({
        session,
        from: null,
        to: null,
        ranked: [],
        median: null,
        excluded: [
          { ticker: "AAAA3", reason: "short_history" },
          { ticker: "BBBB3", reason: "short_history" },
        ],
      });
    }
    expect(read({ view, tickers: [], at: sessionAt(calendar, 252).close }).from).toBe(
      sessionAt(calendar, 0).date,
    );
  });

  it.each<[string, string[], Partial<MarketView>, string]>([
    ["a ticker listed twice", ["AAAA3", "AAAA3"], {}, "tickers[1]"],
    ["a repeated calendar date", [], { calendar: [...calendar, ...calendar] }, "view.calendar"],
    [
      "a repeated candle",
      [],
      { candles: [...candlesOf("AAAA3", risen, 0), ...candlesOf("AAAA3", risen, 0)] },
      "view.candles",
    ],
    ["a price of zero", [], { candles: candlesOf("AAAA3", () => 0, 0) }, "view.candles[0].open"],
  ])("refuses %s", (_, tickers, patch, path) => {
    const view = { ...chartView(calendar, []), ...patch };
    const result = computeRelativeStrength({ view, tickers, at }, provenanceBase);
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input", path } });
  });
});

describe("rankMomentums", () => {
  const momentumsOf = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      ticker: `T${String(100 + i)}`,
      momentum: decimalString((i / 100).toFixed(6)),
    }));
  const sizes = (count: number) => {
    const { ranked } = rankMomentums(momentumsOf(count));
    return ["strongest", "middle", "weakest", null].map(
      (group) => ranked.filter((r) => r.group === group).length,
    );
  };

  it.each([
    [29, [0, 0, 0, 29]],
    [30, [10, 10, 10, 0]],
    [31, [10, 11, 10, 0]],
    [32, [10, 12, 10, 0]],
  ])("splits %d ranked as %j", (count, expected) => {
    expect(sizes(count)).toEqual(expected);
  });

  it("puts the highest momentum first among the strongest", () => {
    const { ranked } = rankMomentums(momentumsOf(30));
    expect(ranked[0]).toEqual({
      ticker: "T129",
      momentum: "0.290000",
      rank: 1,
      group: "strongest",
    });
    expect(ranked.at(-1)).toMatchObject({ ticker: "T100", rank: 30, group: "weakest" });
  });

  it("has the middle momentum as median, or the rounded mean of the two middle ones", () => {
    const median = (...values: string[]) =>
      rankMomentums(
        values.map((value, i) => ({ ticker: `T${String(i)}`, momentum: decimalString(value) })),
      ).median;
    expect(median()).toBeNull();
    expect(median("0.300000", "-0.100000", "0.100000")).toBe("0.100000");
    expect(median("0.300000", "0.000002", "0.000001", "-0.100000")).toBe("0.000002");
  });
});
