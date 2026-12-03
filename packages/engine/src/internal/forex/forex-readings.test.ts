import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { IndicatorSpec } from "@fetha/contracts";
import type { Candle } from "../../api";
import { ohlcArbitrary } from "../../invariants/arbitraries";
import { decimalString } from "../../test/support";
import { warmUpCandleCount } from "../indicator-warm-up";
import {
  forexReadingAt as readingAtBars,
  forexReadingsAt as readingsAtBars,
  toPriceBars,
} from "./forex-readings";

const PIPETTE_SCALE = 5;

const forexReadingAt = (
  indicator: IndicatorSpec,
  bars: readonly Candle[],
  position: number,
  scale: number,
) => readingAtBars(indicator, toPriceBars(bars), position, scale);
const forexReadingsAt = (
  indicators: readonly IndicatorSpec[],
  bars: readonly Candle[],
  position: number,
  scale: number,
) => readingsAtBars(indicators, toPriceBars(bars), position, scale);

type Ohlc = { open: string; high: string; low: string; close: string };

function candleAt(index: number, ohlc: Ohlc): Candle {
  const asOf = new Date(Date.UTC(2024, 6, 1) + index * 3_600_000).toISOString();
  return {
    ticker: "EURUSD",
    timeframe: "60m",
    session: asOf.slice(0, 10),
    asOf,
    open: decimalString(ohlc.open),
    high: decimalString(ohlc.high),
    low: decimalString(ohlc.low),
    close: decimalString(ohlc.close),
    tradedQuantity: 0,
  };
}

function barsOf(count: number, base = 0): Candle[] {
  return Array.from({ length: count }, (_, i) =>
    candleAt(base + i, {
      open: (1.1 + i * 0.0001).toFixed(5),
      high: (1.1005 + i * 0.0001).toFixed(5),
      low: (1.0995 + i * 0.0001).toFixed(5),
      close: (1.1002 + i * 0.0001).toFixed(5),
    }),
  );
}

describe("forexReadingAt: forex readings over bars (ADR-0089 section 5)", () => {
  it("reads an SMA over the last length bars present, rounded to the pipette scale", () => {
    const bars: Candle[] = [
      candleAt(0, { open: "1.10000", high: "1.10100", low: "1.09900", close: "1.10000" }),
      candleAt(1, { open: "1.10000", high: "1.10100", low: "1.09900", close: "1.10020" }),
      candleAt(2, { open: "1.10000", high: "1.10100", low: "1.09900", close: "1.10040" }),
    ];
    const indicator: IndicatorSpec = { kind: "sma", length: 3 };
    expect(forexReadingAt(indicator, bars, 0, PIPETTE_SCALE)).toBeNull();
    expect(forexReadingAt(indicator, bars, 1, PIPETTE_SCALE)).toBeNull();
    expect(forexReadingAt(indicator, bars, 2, PIPETTE_SCALE)).toBe("1.10020");
  });

  it("reads a Donchian high over the N bars before t, excluding t", () => {
    const bars: Candle[] = [
      candleAt(0, { open: "1.1000", high: "1.1050", low: "1.0990", close: "1.1000" }),
      candleAt(1, { open: "1.1000", high: "1.1030", low: "1.0990", close: "1.1000" }),
      candleAt(2, { open: "1.1000", high: "1.1200", low: "1.0990", close: "1.1000" }),
    ];
    const indicator: IndicatorSpec = { kind: "donchian_high", length: 2 };
    expect(forexReadingAt(indicator, bars, 1, PIPETTE_SCALE)).toBeNull();
    // length 2 before t = 2: bars 0 and 1, high 1.1050; bar 2's own high (1.1200) is excluded.
    expect(forexReadingAt(indicator, bars, 2, PIPETTE_SCALE)).toBe("1.10500");
  });

  it("reads Bollinger bands at the pipette scale", () => {
    const bars = barsOf(4);
    const indicator: IndicatorSpec = {
      kind: "bollinger_upper",
      length: 3,
      deviations: decimalString("2"),
    };
    expect(forexReadingAt(indicator, bars, 1, PIPETTE_SCALE)).toBeNull();
    const reading = forexReadingAt(indicator, bars, 2, PIPETTE_SCALE);
    expect(reading).not.toBeNull();
    expect(reading).toMatch(/^\d\.\d{5}$/);
  });

  it("reads a recursive EMA over exactly warmUpCandleCount bars, no fallback to more history", () => {
    const indicator: IndicatorSpec = { kind: "ema", length: 2 };
    const needed = warmUpCandleCount(indicator);
    const bars = barsOf(needed + 10);
    const readingOverEverything = forexReadingAt(indicator, bars, bars.length - 1, PIPETTE_SCALE);
    const readingOverTheWindow = forexReadingAt(
      indicator,
      bars.slice(-needed),
      needed - 1,
      PIPETTE_SCALE,
    );
    expect(readingOverTheWindow).not.toBeNull();
    expect(readingOverTheWindow).toBe(readingOverEverything);
  });

  it("reads RSI and ADX at RATIO_SCALE regardless of the pipette scale", () => {
    const rsi: IndicatorSpec = { kind: "rsi", length: 2 };
    const bars = barsOf(warmUpCandleCount(rsi));
    const reading = forexReadingAt(rsi, bars, bars.length - 1, PIPETTE_SCALE);
    expect(reading).toMatch(/^\d+\.\d{6}$/);

    const adx: IndicatorSpec = { kind: "adx", length: 2 };
    const adxBars = barsOf(warmUpCandleCount(adx));
    const adxReading = forexReadingAt(adx, adxBars, adxBars.length - 1, PIPETTE_SCALE);
    expect(adxReading).toMatch(/^\d+\.\d{6}$/);
  });

  it("throws: iv_rank does not exist for forex", () => {
    const bars = barsOf(5);
    expect(() =>
      forexReadingAt({ kind: "iv_rank", lookbackSessions: 2 }, bars, 4, PIPETTE_SCALE),
    ).toThrow(/iv_rank/);
  });
});

describe("forexReadingsAt: every reading at a bar, computed once per distinct spec", () => {
  it("keys readings by indicatorSpecKey, deduplicating a repeated spec", () => {
    const bars = barsOf(10);
    const sma3: IndicatorSpec = { kind: "sma", length: 3 };
    const sma4: IndicatorSpec = { kind: "sma", length: 4 };
    const readings = forexReadingsAt([sma3, sma4, sma3], bars, 9, PIPETTE_SCALE);
    expect(readings.size).toBe(2);
    expect(readings.get("sma:3")).toBe(forexReadingAt(sma3, bars, 9, PIPETTE_SCALE));
    expect(readings.get("sma:4")).toBe(forexReadingAt(sma4, bars, 9, PIPETTE_SCALE));
  });
});

const smallLengthArbitrary = fc.integer({ min: 1, max: 3 });
const bollingerLengthArbitrary = fc.integer({ min: 2, max: 3 });

const indicatorArbitrary: fc.Arbitrary<IndicatorSpec> = fc.oneof(
  smallLengthArbitrary.map((length): IndicatorSpec => ({ kind: "sma", length })),
  smallLengthArbitrary.map((length): IndicatorSpec => ({ kind: "ema", length })),
  smallLengthArbitrary.map((length): IndicatorSpec => ({ kind: "rsi", length })),
  smallLengthArbitrary.map((length): IndicatorSpec => ({ kind: "atr", length })),
  smallLengthArbitrary.map((length): IndicatorSpec => ({ kind: "adx", length })),
  smallLengthArbitrary.map((length): IndicatorSpec => ({ kind: "donchian_high", length })),
  smallLengthArbitrary.map((length): IndicatorSpec => ({ kind: "donchian_low", length })),
  bollingerLengthArbitrary.map((length): IndicatorSpec => ({
    kind: "bollinger_upper",
    length,
    deviations: decimalString("2"),
  })),
  bollingerLengthArbitrary.map((length): IndicatorSpec => ({
    kind: "bollinger_lower",
    length,
    deviations: decimalString("2"),
  })),
);

function toCandles(ohlcs: readonly Ohlc[]): Candle[] {
  return ohlcs.map((ohlc, i) => candleAt(i, ohlc));
}

const invarianceCaseArbitrary = fc
  .tuple(indicatorArbitrary, fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 5 }))
  .chain(([indicator, leadingExtra, appendExtra]) => {
    const needed = warmUpCandleCount(indicator);
    return fc
      .tuple(
        fc.array(ohlcArbitrary, {
          minLength: leadingExtra + needed,
          maxLength: leadingExtra + needed,
        }),
        fc.array(ohlcArbitrary, { minLength: appendExtra, maxLength: appendExtra }),
        fc.integer({ min: 0, max: leadingExtra }),
      )
      .map(([baseOhlc, appendOhlc, removedCount]) => ({
        indicator,
        leadingExtra,
        needed,
        baseOhlc,
        appendOhlc,
        removedCount,
      }));
  });

describe("forexReadingAt property: stable at t, null exactly below warm-up", () => {
  it("is unchanged by appending bars after t, and by removing bars before its window", () => {
    fc.assert(
      fc.property(invarianceCaseArbitrary, (draw) => {
        const base = toCandles(draw.baseOhlc);
        const position = base.length - 1;
        const reading = forexReadingAt(draw.indicator, base, position, PIPETTE_SCALE);

        const appended = [
          ...base,
          ...draw.appendOhlc.map((ohlc, i) => candleAt(base.length + i, ohlc)),
        ];
        expect(forexReadingAt(draw.indicator, appended, position, PIPETTE_SCALE)).toBe(reading);

        const trimmed = base.slice(draw.removedCount);
        const trimmedPosition = position - draw.removedCount;
        expect(forexReadingAt(draw.indicator, trimmed, trimmedPosition, PIPETTE_SCALE)).toBe(
          reading,
        );
      }),
    );
  });

  it("is null exactly while fewer than warmUpCandleCount bars end at t, with no fallback", () => {
    fc.assert(
      fc.property(indicatorArbitrary, (indicator) => {
        const needed = warmUpCandleCount(indicator);
        const candles = barsOf(needed + 3);

        const tooFew = candles.slice(0, needed - 1);
        expect(forexReadingAt(indicator, tooFew, tooFew.length - 1, PIPETTE_SCALE)).toBeNull();

        const exactlyEnough = candles.slice(0, needed);
        expect(
          forexReadingAt(indicator, exactlyEnough, exactlyEnough.length - 1, PIPETTE_SCALE),
        ).not.toBeNull();
      }),
    );
  });
});
