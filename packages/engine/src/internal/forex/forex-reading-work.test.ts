import { describe, expect, it, vi } from "vitest";
import type { Condition, IndicatorSpec, SessionDate } from "@fetha/contracts";
import { MAX_FOREX_BACKTEST_BARS, type Candle } from "../../api";
import {
  backtestConfig,
  closeAbove as closePriceAbove,
  forexDefinition,
  forexView,
  pipsStop,
} from "../../test/forex-support";
import { decimalString } from "../../test/support";
import { indicatorSpecKey } from "../collect-indicator-specs";
import { forexCandleSlotsInRange, forexSessionsInRange } from "./calendar";
import * as readingsModule from "./forex-readings";
import { READING_WORK_BUDGET, readingWorkError, readingWorkPerBar } from "./forex-reading-work";
import { walkForexBars } from "./forex-bar-loop";

vi.mock("./forex-readings", { spy: true });

const BOLLINGER_LOWER: IndicatorSpec = {
  kind: "bollinger_lower",
  length: 20,
  deviations: decimalString("2"),
};
const BOLLINGER_UPPER: IndicatorSpec = { ...BOLLINGER_LOWER, kind: "bollinger_upper" };
const ATR_20: IndicatorSpec = { kind: "atr", length: 20 };

const REFERENCE_READINGS = {
  "fx-trend-sma-50-200": [{ kind: "sma", length: 50 }, { kind: "sma", length: 200 }, ATR_20],
  "fx-donchian-20-10": [
    { kind: "donchian_high", length: 20 },
    { kind: "donchian_low", length: 20 },
    { kind: "donchian_high", length: 10 },
    { kind: "donchian_low", length: 10 },
    ATR_20,
  ],
  "fx-bollinger-rsi-revert": [
    BOLLINGER_LOWER,
    BOLLINGER_UPPER,
    { kind: "rsi", length: 14 },
    { kind: "adx", length: 14 },
    { kind: "sma", length: 20 },
    ATR_20,
  ],
} as const satisfies Record<string, readonly IndicatorSpec[]>;

describe("readingWorkPerBar: each distinct reading's window, weighted by its kind's cost", () => {
  it("prices the mean-reversion reference's six readings at 5,408 units a bar", () => {
    // bollinger 2 x 20 x 12 + rsi 84 x 4 + adx 168 x 24 + sma 20 x 4 + atr 120 x 4.
    expect(readingWorkPerBar(REFERENCE_READINGS["fx-bollinger-rsi-revert"])).toBe(
      480 + 336 + 4_032 + 80 + 480,
    );
  });

  // ADR-0089 section 11's three references, each spec once; `strategy-catalog-work.test.ts` in
  // apps/web holds the catalog to these lists.
  it.each([
    ["fx-trend-sma-50-200", 1_480],
    ["fx-donchian-20-10", 544],
    ["fx-bollinger-rsi-revert", 5_408],
  ] as const)(
    "admits %s over MAX_FOREX_BACKTEST_BARS walked bars, at %i units a bar",
    (id, perBar) => {
      expect(readingWorkPerBar(REFERENCE_READINGS[id])).toBe(perBar);
      expect(readingWorkError(REFERENCE_READINGS[id], MAX_FOREX_BACKTEST_BARS)).toBeNull();
    },
  );

  it("weighs each kind by window candle", () => {
    expect(
      [
        { kind: "donchian_high", length: 9 },
        { kind: "donchian_low", length: 9 },
        { kind: "ema", length: 10 },
        { kind: "sma", length: 30 },
        { kind: "atr", length: 5 },
        { kind: "rsi", length: 5 },
        BOLLINGER_LOWER,
        { kind: "adx", length: 1 },
      ].map((spec) => readingWorkPerBar([spec as IndicatorSpec])),
    ).toEqual([10, 10, 60, 120, 120, 120, 240, 288]);
  });

  it("has no weight for iv_rank, which no forex definition admits", () => {
    expect(() => readingWorkPerBar([{ kind: "iv_rank", lookbackSessions: 252 }])).toThrow(
      /iv_rank does not exist for forex/,
    );
  });

  it("admits work equal to the budget and refuses one bar more", () => {
    // atr(500) reads 3,000 bars at 4 units each: 12,000 a bar, so 10,000 bars spend 120,000,000.
    const atr500: IndicatorSpec[] = [{ kind: "atr", length: 500 }];
    expect(READING_WORK_BUDGET).toBe(120_000_000);
    expect(readingWorkError(atr500, 10_000)).toBeNull();
    expect(readingWorkError(atr500, 10_001)).toEqual({
      code: "invalid_input",
      path: "config.strategy.definition",
      message:
        "the run's indicator work exceeds what one run may compute: use a shorter period, a longer timeframe or shorter indicators",
    });
  });

  it("refuses adx(500) on 20,000 bars", () => {
    expect(readingWorkError([{ kind: "adx", length: 500 }], 20_000)).not.toBeNull();
  });
});

// 60m bars of EURUSD at a flat 1.1, from 2 January 1990 on: enough slots for any count below.
function hourlyBars(count: number): Candle[] {
  const slots = forexCandleSlotsInRange(
    forexSessionsInRange("1990-01-02", "1994-12-31"),
    "60m",
  ).slice(0, count);
  if (slots.length !== count) throw new Error("hourlyBars: not enough slots");
  return slots.map((slot) => ({
    ticker: "EURUSD",
    timeframe: "60m",
    session: slot.session,
    asOf: slot.close,
    open: decimalString("1.1"),
    high: decimalString("1.1"),
    low: decimalString("1.1"),
    close: decimalString("1.1"),
    tradedQuantity: 0,
  }));
}

// The period runs from the session of bar `fromIndex` (a multiple of 24 starts a session) to the
// last bar's: the bars before it are warm-up, read but not walked.
function runOver(candles: Candle[], entry: Condition, fromIndex = 0) {
  const from = candles[fromIndex]?.session ?? "";
  const to = candles.at(-1)?.session ?? "";
  const period: { from: SessionDate; to: SessionDate } = { from, to };
  return walkForexBars({
    view: forexView({ candles }),
    config: backtestConfig(
      forexDefinition({ long: { entry, exit: [pipsStop("50")] }, timeframe: "60m" }),
      period,
    ),
  });
}

const closeAbove = (indicator: IndicatorSpec): Condition => ({
  kind: "compare",
  left: { kind: "price", field: "close" },
  comparator: ">",
  right: { kind: "indicator", indicator },
});

const actualReadings = await vi.importActual<typeof readingsModule>("./forex-readings");

// An admitted run at the budget computes about two minutes of readings; with every reading
// `null` it walks the same bars in milliseconds, which is all an admission test needs.
function withNullReadings<T>(run: () => T): T {
  vi.mocked(readingsModule.forexReadingsAt).mockImplementation(
    (indicators) => new Map(indicators.map((spec) => [indicatorSpecKey(spec), null])),
  );
  try {
    return run();
  } finally {
    vi.mocked(readingsModule.forexReadingsAt).mockImplementation(actualReadings.forexReadingsAt);
  }
}

const ATR_500: IndicatorSpec = { kind: "atr", length: 500 };
const ADX_200: IndicatorSpec = { kind: "adx", length: 200 };

describe("walkForexBars: the indicator work budget, on the bars walked, checked before any reading", () => {
  it("admits a run whose walked work equals the budget", () => {
    // atr(500): 12,000 units a bar, so 10,000 walked bars spend 120,000,000.
    const result = withNullReadings(() => runOver(hourlyBars(10_000), closeAbove(ATR_500)));
    expect(result.ok).toBe(true);
  });

  it("refuses the same run one walked bar longer, before computing a single reading", () => {
    vi.mocked(readingsModule.forexReadingsAt).mockClear();
    const result = runOver(hourlyBars(10_001), closeAbove(ATR_500));
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "config.strategy.definition" },
    });
    expect(readingsModule.forexReadingsAt).not.toHaveBeenCalled();
  });

  it("does not count the warm-up bars before the period, which the loop reads but never walks", () => {
    // adx(200): 57,600 units a bar. All 3,144 bars would be 181M, over the budget; the 120 bars
    // of the last five sessions are 6.9M.
    const bars = hourlyBars(3_144);
    expect(readingWorkError([ADX_200], bars.length)).not.toBeNull();
    const result = withNullReadings(() => runOver(bars, closeAbove(ADX_200), 3_144 - 120));
    expect(result.ok).toBe(true);
  });

  it("refuses adx(500) over 20,000 walked bars", () => {
    vi.mocked(readingsModule.forexReadingsAt).mockClear();
    expect(runOver(hourlyBars(20_000), closeAbove({ kind: "adx", length: 500 }))).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "config.strategy.definition" },
    });
    expect(readingsModule.forexReadingsAt).not.toHaveBeenCalled();
  });

  it("refuses an `or` of 199 distinct readings on a short series", () => {
    const entry: Condition = {
      kind: "or",
      conditions: Array.from({ length: 199 }, (_, index) =>
        closeAbove({ kind: "adx", length: index + 1 }),
      ) as [Condition, ...Condition[]],
    };
    vi.mocked(readingsModule.forexReadingsAt).mockClear();
    expect(runOver(hourlyBars(100), entry)).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "config.strategy.definition" },
    });
    expect(readingsModule.forexReadingsAt).not.toHaveBeenCalled();
  });

  it("does not count a reading the definition does not use", () => {
    expect(runOver(hourlyBars(10_001), closePriceAbove("1.2")).ok).toBe(true);
  });
});
