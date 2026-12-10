import { describe, expect, it } from "vitest";
import type { Candle, ImpliedVolatilityIndexPoint, IndicatorsInput } from "../api";
import Decimal from "decimal.js";
import { computeIndicators, lastRecursiveValue } from "./indicators-computation";
import { decimalString } from "../test/support";
import { forexView, instrument } from "../test/forex-support";
import { forexSessionForDate } from "./forex/calendar";

const candle = (session: string, close: string): Candle => ({
  ticker: "PETR4",
  timeframe: "D1",
  session,
  asOf: `${session}T21:00:00.000Z`,
  open: decimalString(close),
  high: decimalString(close),
  low: decimalString(close),
  close: decimalString(close),
  tradedQuantity: 1000,
});

const ohlcCandle = (session: string, high: string, low: string, close: string): Candle => ({
  ...candle(session, close),
  high: decimalString(high),
  low: decimalString(low),
});

const emptyView: IndicatorsInput["view"] = {
  calendar: [],
  candles: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

describe("computeIndicators", () => {
  it("computes SMA over the adjusted close and reports warm-up as null", () => {
    const candles = [
      candle("2024-01-02", "10.00"),
      candle("2024-01-03", "11.00"),
      candle("2024-01-04", "12.00"),
    ];
    const result = computeIndicators({
      view: { ...emptyView, candles },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at: "2024-01-04T23:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.series).toEqual([
      { indicator: { kind: "sma", length: 2 }, values: [null, "10.50", "11.50"] },
    ]);
    expect(result.value.form).toBe("adjusted");
    expect(result.value.candles).toHaveLength(3);
    expect(result.value.provenance.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("returns nominal candles when form is nominal, but still computes indicators on the adjusted series", () => {
    const candles = [candle("2024-01-02", "10.00"), candle("2024-01-03", "5.00")];
    const result = computeIndicators({
      view: {
        ...emptyView,
        candles,
        corporateActions: [
          {
            ticker: "PETR4",
            exDate: "2024-01-03",
            asOf: "2024-01-03T13:00:00.000Z",
            factor: decimalString("0.5"),
          },
        ],
      },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at: "2024-01-03T23:00:00.000Z",
      form: "nominal",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.candles.map((c) => c.close)).toEqual(["10.00", "5.00"]);
    expect(result.value.series).toEqual([
      { indicator: { kind: "sma", length: 2 }, values: [null, "5.00"] },
    ]);
  });

  it("computes iv_rank aligned to each candle session from the implied-volatility index", () => {
    const candles = [
      candle("2024-01-02", "10.00"),
      candle("2024-01-03", "10.00"),
      candle("2024-01-04", "10.00"),
    ];
    const point = (session: string, iv: string): ImpliedVolatilityIndexPoint => ({
      underlying: "PETR4",
      session,
      asOf: `${session}T21:00:00.000Z`,
      impliedVolatility: decimalString(iv),
    });
    const result = computeIndicators({
      view: {
        ...emptyView,
        candles,
        impliedVolatilityIndex: [
          point("2024-01-02", "0.10"),
          point("2024-01-03", "0.30"),
          point("2024-01-04", "0.20"),
        ],
      },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "iv_rank", lookbackSessions: 3 }],
      at: "2024-01-04T23:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // window [0.10, 0.30, 0.20], current 0.20: below = {0.10} -> 100*1/2 = 50
    expect(result.value.series).toEqual([
      { indicator: { kind: "iv_rank", lookbackSessions: 3 }, values: [null, null, "50.000000"] },
    ]);
  });

  it("aligns a restated daily candle's iv_rank to its session as first published (#38)", () => {
    const restated: Candle = {
      ...candle("2024-01-03", "12.00"),
      asOf: "2024-01-05T22:00:00.000Z",
    };
    const point = (session: string, iv: string): ImpliedVolatilityIndexPoint => ({
      underlying: "PETR4",
      session,
      asOf: `${session}T21:00:00.000Z`,
      impliedVolatility: decimalString(iv),
    });
    const result = computeIndicators({
      view: {
        ...emptyView,
        candles: [
          candle("2024-01-02", "10.00"),
          candle("2024-01-03", "10.00"),
          candle("2024-01-04", "10.00"),
          candle("2024-01-05", "10.00"),
          restated,
        ],
        impliedVolatilityIndex: [
          point("2024-01-02", "0.10"),
          point("2024-01-03", "0.30"),
          point("2024-01-04", "0.20"),
          point("2024-01-05", "0.40"),
        ],
      },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "iv_rank", lookbackSessions: 2 }],
      at: "2024-01-05T23:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.candles.map((c) => [c.session, c.close])).toEqual([
      ["2024-01-02", "10.00"],
      ["2024-01-03", "12.00"],
      ["2024-01-04", "10.00"],
      ["2024-01-05", "10.00"],
    ]);
    expect(result.value.series).toEqual([
      {
        indicator: { kind: "iv_rank", lookbackSessions: 2 },
        values: [null, "100.000000", "0.000000", "100.000000"],
      },
    ]);
  });

  it("aligns intraday iv_rank to the latest IV point with asOf <= candle.asOf, never a same-session point published at the close", () => {
    const midSessionCandle: Candle = {
      ticker: "PETR4",
      timeframe: "15m",
      session: "2024-01-02",
      asOf: "2024-01-02T14:15:00.000Z",
      open: decimalString("10.00"),
      high: decimalString("10.00"),
      low: decimalString("10.00"),
      close: decimalString("10.00"),
      tradedQuantity: 100,
    };
    const points: ImpliedVolatilityIndexPoint[] = [
      {
        underlying: "PETR4",
        session: "2024-01-01",
        asOf: "2024-01-01T21:00:00.000Z",
        impliedVolatility: decimalString("0.10"),
      },
      {
        underlying: "PETR4",
        session: "2024-01-02",
        asOf: "2024-01-02T21:00:00.000Z",
        impliedVolatility: decimalString("0.90"),
      },
    ];
    const result = computeIndicators({
      view: { ...emptyView, candles: [midSessionCandle], impliedVolatilityIndex: points },
      ticker: "PETR4",
      timeframe: "15m",
      indicators: [{ kind: "iv_rank", lookbackSessions: 2 }],
      at: "2024-01-02T21:05:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Only the prior-session point (0.10) is visible at 14:15; the same-session
    // point published at 21:00 must not apply, so with a single visible point and
    // lookbackSessions = 2 the rank is still null.
    expect(result.value.series).toEqual([
      { indicator: { kind: "iv_rank", lookbackSessions: 2 }, values: [null] },
    ]);
  });

  it("rejects an indicator length below 1 as invalid_input, without NaN or a throw", () => {
    const result = computeIndicators({
      view: emptyView,
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 0 }],
      at: "2024-01-02T23:00:00.000Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "indicators[0].length",
      message: "length must be at least 1",
    });
  });

  it("rejects an iv_rank lookbackSessions below 2 as invalid_input, without NaN or a throw", () => {
    const result = computeIndicators({
      view: emptyView,
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "iv_rank", lookbackSessions: 1 }],
      at: "2024-01-02T23:00:00.000Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "indicators[0].lookbackSessions",
      message: "lookbackSessions must be at least 2",
    });
  });

  it("rejects a duplicate implied-volatility index point as invalid_input", () => {
    const candles = [candle("2024-01-02", "10.00")];
    const point = (session: string, iv: string): ImpliedVolatilityIndexPoint => ({
      underlying: "PETR4",
      session,
      asOf: `${session}T21:00:00.000Z`,
      impliedVolatility: decimalString(iv),
    });
    const result = computeIndicators({
      view: {
        ...emptyView,
        candles,
        impliedVolatilityIndex: [point("2024-01-02", "0.10"), point("2024-01-02", "0.20")],
      },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "iv_rank", lookbackSessions: 2 }],
      at: "2024-01-02T23:00:00.000Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("rejects a duplicate candle row as invalid_input", () => {
    const candles = [candle("2024-01-02", "10.00"), candle("2024-01-02", "11.00")];
    const result = computeIndicators({
      view: { ...emptyView, candles },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at: "2024-01-02T23:00:00.000Z",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("computes RSI and ATR alongside SMA/EMA in one call", () => {
    const candles = [
      candle("2024-01-02", "10.00"),
      candle("2024-01-03", "11.00"),
      candle("2024-01-04", "12.00"),
      candle("2024-01-05", "11.50"),
    ];
    const result = computeIndicators({
      view: { ...emptyView, candles },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [
        { kind: "ema", length: 2 },
        { kind: "rsi", length: 2 },
        { kind: "atr", length: 2 },
      ],
      at: "2024-01-05T23:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.series).toHaveLength(3);
    for (const s of result.value.series) {
      expect(s.values).toHaveLength(4);
    }
  });

  describe("channel and trend indicators", () => {
    const candles = [
      ohlcCandle("2024-01-02", "10.50", "9.50", "10.00"),
      ohlcCandle("2024-01-03", "11.50", "10.50", "11.00"),
      ohlcCandle("2024-01-04", "13.00", "11.00", "12.00"),
      ohlcCandle("2024-01-05", "12.50", "10.00", "10.00"),
    ];
    const read = (indicators: IndicatorsInput["indicators"]) => {
      const result = computeIndicators({
        view: { ...emptyView, candles },
        ticker: "PETR4",
        timeframe: "D1",
        indicators,
        at: "2024-01-05T23:00:00.000Z",
      });
      if (!result.ok) throw new Error("unexpected engine error");
      return result.value.series.map((s) => s.values);
    };

    it("reads Donchian over the sessions before each candle at price scale", () => {
      expect(
        read([
          { kind: "donchian_high", length: 2 },
          { kind: "donchian_low", length: 2 },
        ]),
      ).toEqual([
        [null, null, "11.50", "13.00"],
        [null, null, "9.50", "10.50"],
      ]);
    });

    it("reads Bollinger as the mean of the last closes plus or minus deviations times the population deviation", () => {
      expect(
        read([
          { kind: "bollinger_upper", length: 2, deviations: decimalString("2") },
          { kind: "bollinger_lower", length: 2, deviations: decimalString("2") },
          { kind: "bollinger_upper", length: 2, deviations: decimalString("1.5") },
        ]),
      ).toEqual([
        [null, "11.50", "12.50", "13.00"],
        [null, "9.50", "10.50", "9.00"],
        [null, "11.25", "12.25", "12.50"],
      ]);
    });

    it("reads adx at ratio scale, null until its first value", () => {
      const [values] = read([{ kind: "adx", length: 2 }]);
      expect(values?.slice(0, 3)).toEqual([null, null, null]);
      expect(values?.[3]).toMatch(/^\d+\.\d{6}$/);
    });

    it("rejects a bollinger length below 2 or non-positive deviations as invalid_input", () => {
      const run = (length: number, deviations: string) =>
        computeIndicators({
          view: emptyView,
          ticker: "PETR4",
          timeframe: "D1",
          indicators: [{ kind: "bollinger_upper", length, deviations: decimalString(deviations) }],
          at: "2024-01-05T23:00:00.000Z",
        });
      const short = run(1, "2");
      expect(short.ok).toBe(false);
      if (!short.ok) expect(short.error).toMatchObject({ path: "indicators[0].length" });
      const flat = run(20, "0");
      expect(flat.ok).toBe(false);
      if (!flat.ok) expect(flat.error).toMatchObject({ path: "indicators[0].deviations" });
    });
  });

  it("copies dataVersion and datasetNotes into provenance", () => {
    const result = computeIndicators({
      view: { ...emptyView, dataVersion: "2024-01-04", datasetNotes: ["b3 cotahist"] },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at: "2024-01-04T23:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.provenance.dataVersion).toBe("2024-01-04");
    expect(result.value.provenance.datasetNotes).toEqual(["b3 cotahist"]);
  });

  it("defaults dataVersion to null and datasetNotes to an empty array when absent", () => {
    const result = computeIndicators({
      view: emptyView,
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at: "2024-01-04T23:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.provenance.dataVersion).toBeNull();
    expect(result.value.provenance.datasetNotes).toEqual([]);
  });
});

describe("lastRecursiveValue", () => {
  const bars = ["10", "11", "10.5", "12", "11.5", "13"].map((close) => ({
    high: new Decimal(close).add(1),
    low: new Decimal(close).sub(1),
    close: new Decimal(close),
  }));

  it("reads the same value computeIndicators ends on for the same candles", () => {
    const view = {
      ...emptyView,
      candles: bars.map((bar, i) => ({
        ...candle(`2024-01-0${String(i + 1)}`, bar.close.toFixed(2)),
        high: decimalString(bar.high.toFixed(2)),
        low: decimalString(bar.low.toFixed(2)),
      })),
    };
    for (const kind of ["ema", "rsi", "atr", "adx"] as const) {
      const series = computeIndicators({
        view,
        ticker: "PETR4",
        timeframe: "D1",
        indicators: [{ kind, length: 3 }],
        at: "2024-01-06T21:00:00.000Z",
      });
      if (!series.ok) throw new Error("unexpected engine error");
      expect(lastRecursiveValue(kind, 3, bars)).toBe(series.value.series[0]?.values.at(-1));
    }
  });

  it("is null when the window is too short to seed the indicator", () => {
    expect(lastRecursiveValue("ema", 3, bars.slice(0, 2))).toBeNull();
    expect(lastRecursiveValue("rsi", 3, bars.slice(0, 3))).toBeNull();
    expect(lastRecursiveValue("atr", 3, bars.slice(0, 3))).toBeNull();
    expect(lastRecursiveValue("adx", 3, bars.slice(0, 5))).toBeNull();
  });
});

describe("computeIndicators on a forex pair (ADR-0089)", () => {
  const forexOhlc = (
    pair: string,
    date: string,
    high: string,
    low: string,
    close: string,
  ): Candle => {
    const session = forexSessionForDate(date);
    if (!session) throw new Error(`no forex session on ${date}`);
    return {
      ...candle(date, close),
      ticker: pair,
      asOf: session.close,
      open: decimalString(close),
      high: decimalString(high),
      low: decimalString(low),
    };
  };

  const dates = ["2024-07-01", "2024-07-02", "2024-07-03", "2024-07-04", "2024-07-05"];
  const eurUsd = dates.map((date, i) =>
    forexOhlc(
      "EURUSD",
      date,
      `1.0${String(8 + i)}1237`,
      `1.0${String(7 + i)}2347`,
      `1.0${String(7 + i)}7891`,
    ),
  );
  const usdJpy = dates.map((date, i) =>
    forexOhlc(
      "USDJPY",
      date,
      `155.${String(40 + i)}1234`,
      `155.${String(10 + i)}2345`,
      `155.${String(20 + i)}6789`,
    ),
  );
  const at = "2024-07-05T22:00:00.000Z";
  const priceKinds = [
    { kind: "sma", length: 2 },
    { kind: "ema", length: 2 },
    { kind: "atr", length: 2 },
    { kind: "donchian_high", length: 2 },
    { kind: "donchian_low", length: 2 },
    { kind: "bollinger_upper", length: 3, deviations: decimalString("2") },
    { kind: "bollinger_lower", length: 3, deviations: decimalString("2") },
  ] as const;
  const decimalsOf = (value: string | null): number => (value?.split(".")[1] ?? "").length;

  for (const [pair, candles, scale] of [
    ["EURUSD", eurUsd, 5],
    ["USDJPY", usdJpy, 3],
  ] as const) {
    it(`rounds every price-unit output of ${pair} to ${String(scale)} decimals`, () => {
      const result = computeIndicators({
        view: forexView({ candles }),
        ticker: pair,
        timeframe: "D1",
        indicators: [...priceKinds],
        at,
        instrument: instrument(pair),
      });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      for (const { indicator, values } of result.value.series) {
        const present = values.filter((v) => v !== null);
        expect(present.length, indicator.kind).toBeGreaterThan(0);
        for (const value of present) expect(decimalsOf(value), indicator.kind).toBe(scale);
      }
    });
  }

  it("rounds half away from zero at the pipette scale, like the B3 price scale does", () => {
    const candles = ["2024-07-01", "2024-07-02"].map((date, i) =>
      forexOhlc("EURUSD", date, "1.00000", "1.00000", i === 0 ? "1.00001" : "1.00004"),
    );
    const result = computeIndicators({
      view: forexView({ candles }),
      ticker: "EURUSD",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at: "2024-07-02T22:00:00.000Z",
      instrument: instrument("EURUSD"),
    });
    expect(result.ok && result.value.series[0]?.values).toEqual([null, "1.00003"]);
  });

  it("keeps rsi and adx at the ratio scale", () => {
    const result = computeIndicators({
      view: forexView({ candles: eurUsd }),
      ticker: "EURUSD",
      timeframe: "D1",
      indicators: [
        { kind: "rsi", length: 2 },
        { kind: "adx", length: 2 },
      ],
      at,
      instrument: instrument("EURUSD"),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const { values } of result.value.series) {
      for (const value of values.filter((v) => v !== null)) expect(decimalsOf(value)).toBe(6);
    }
  });

  it("refuses an instrument whose pair is not the ticker", () => {
    const result = computeIndicators({
      view: forexView({ candles: eurUsd }),
      ticker: "EURUSD",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at,
      instrument: instrument("USDJPY"),
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "instrument.pair" },
    });
  });

  it.each(["15m", "30m"] as const)(
    "refuses the non-forex timeframe %s on an instrument",
    (timeframe) => {
      const result = computeIndicators({
        view: forexView({ candles: eurUsd }),
        ticker: "EURUSD",
        timeframe,
        indicators: [{ kind: "sma", length: 2 }],
        at,
        instrument: instrument("EURUSD"),
      });
      expect(result).toMatchObject({
        ok: false,
        error: { code: "invalid_input", path: "timeframe" },
      });
    },
  );

  it("refuses a corporate action rowed under the pair's ticker", () => {
    const result = computeIndicators({
      view: {
        ...forexView({ candles: eurUsd }),
        corporateActions: [
          {
            ticker: "EURUSD",
            exDate: "2024-07-03",
            asOf: "2024-07-03T12:00:00.000Z",
            factor: decimalString("2"),
          },
        ],
      },
      ticker: "EURUSD",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at,
      instrument: instrument("EURUSD"),
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "view.corporateActions[0]" },
    });
  });

  it("ignores a corporate action rowed under another ticker", () => {
    const result = computeIndicators({
      view: {
        ...forexView({ candles: eurUsd }),
        corporateActions: [
          {
            ticker: "PETR4",
            exDate: "2024-07-03",
            asOf: "2024-07-03T12:00:00.000Z",
            factor: decimalString("2"),
          },
        ],
      },
      ticker: "EURUSD",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at,
      instrument: instrument("EURUSD"),
    });
    expect(result.ok).toBe(true);
  });

  it("refuses iv_rank on a forex instrument", () => {
    const result = computeIndicators({
      view: forexView({ candles: eurUsd }),
      ticker: "EURUSD",
      timeframe: "D1",
      indicators: [
        { kind: "sma", length: 2 },
        { kind: "iv_rank", lookbackSessions: 5 },
      ],
      at,
      instrument: instrument("EURUSD"),
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "indicators[1].kind" },
    });
  });

  it("holds the pair's candles to the rule calendar through forexViewError", () => {
    const [first, ...rest] = eurUsd;
    const offCalendar = { ...first, session: "2024-07-06", asOf: "2024-07-05T20:00:00.000Z" };
    const result = computeIndicators({
      view: forexView({ candles: [offCalendar as Candle, ...rest] }),
      ticker: "EURUSD",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at,
      instrument: instrument("EURUSD"),
    });
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "view.candles[0].session" },
    });
  });

  it("reads a call without an instrument exactly as before", () => {
    const candles = [
      candle("2024-01-02", "10.123456"),
      candle("2024-01-03", "11.987654"),
      candle("2024-01-04", "12.5"),
    ];
    const result = computeIndicators({
      view: { ...emptyView, candles },
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [
        { kind: "sma", length: 2 },
        { kind: "ema", length: 2 },
        { kind: "rsi", length: 2 },
      ],
      at: "2024-01-04T23:00:00.000Z",
    });
    expect(result.ok && result.value.series.map((s) => s.values)).toEqual([
      [null, "11.06", "12.24"],
      [null, "11.06", "12.02"],
      [null, null, "100.000000"],
    ]);
  });
});
