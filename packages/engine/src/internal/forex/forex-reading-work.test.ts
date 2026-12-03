import { describe, expect, it, vi } from "vitest";
import type { Condition, IndicatorSpec, SessionDate } from "@fetha/contracts";
import type { Candle } from "../../api";
import {
  backtestConfig,
  closeAbove,
  forexDefinition,
  forexView,
  pipsStop,
} from "../../test/forex-support";
import { decimalString } from "../../test/support";
import { forexCandleSlotsInRange, forexSessionsInRange } from "./calendar";
import * as readingsModule from "./forex-readings";
import { READING_WORK_BUDGET, readingWorkError, readingWorkPerBar } from "./forex-reading-work";
import { walkForexBars } from "./run-forex-backtest";

vi.mock("./forex-readings", { spy: true });

const BOLLINGER_LOWER: IndicatorSpec = {
  kind: "bollinger_lower",
  length: 20,
  deviations: decimalString("2"),
};
const BOLLINGER_UPPER: IndicatorSpec = { ...BOLLINGER_LOWER, kind: "bollinger_upper" };

describe("readingWorkPerBar: each distinct reading's window, weighted by its kind's cost", () => {
  it("prices the mean-reversion reference's six readings at 5,248 units a bar", () => {
    // bollinger 2 x 20 x 8 + rsi 84 x 4 + adx 168 x 24 + sma 20 x 4 + atr 120 x 4.
    expect(
      readingWorkPerBar([
        BOLLINGER_LOWER,
        BOLLINGER_UPPER,
        { kind: "rsi", length: 14 },
        { kind: "adx", length: 14 },
        { kind: "sma", length: 20 },
        { kind: "atr", length: 20 },
      ]),
    ).toBe(320 + 336 + 4_032 + 80 + 480);
  });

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
    ).toEqual([10, 10, 60, 120, 120, 120, 160, 288]);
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
    forexSessionsInRange("1990-01-02", "1993-12-31"),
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

function runOver(candles: Candle[], entry: Condition, exit = [pipsStop("50")]) {
  const last = candles.at(-1)?.session ?? "";
  const period: { from: SessionDate; to: SessionDate } = { from: last, to: last };
  return walkForexBars({
    view: forexView({ candles }),
    config: backtestConfig(forexDefinition({ long: { entry, exit }, timeframe: "60m" }), period),
  });
}

const closeAboveAtr500: Condition = {
  kind: "compare",
  left: { kind: "price", field: "close" },
  comparator: ">",
  right: { kind: "indicator", indicator: { kind: "atr", length: 500 } },
};

describe("walkForexBars: the indicator work budget, checked before any reading", () => {
  it("admits a run whose work equals the budget, every bar up to the period's end counted", () => {
    const result = runOver(hourlyBars(10_000), closeAboveAtr500);
    expect(result.ok).toBe(true);
  });

  it("refuses the same run one bar longer, before computing a single reading", () => {
    vi.mocked(readingsModule.forexReadingsAt).mockClear();
    const result = runOver(hourlyBars(10_001), closeAboveAtr500);
    expect(result).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "config.strategy.definition" },
    });
    expect(readingsModule.forexReadingsAt).not.toHaveBeenCalled();
  });

  it("refuses an `or` of hundreds of distinct readings on a short series", () => {
    const entry: Condition = {
      kind: "or",
      conditions: Array.from({ length: 400 }, (_, index): Condition => ({
        kind: "compare",
        left: { kind: "price", field: "close" },
        comparator: ">",
        right: { kind: "indicator", indicator: { kind: "adx", length: index + 1 } },
      })) as [Condition, ...Condition[]],
    };
    vi.mocked(readingsModule.forexReadingsAt).mockClear();
    expect(runOver(hourlyBars(100), entry)).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "config.strategy.definition" },
    });
    expect(readingsModule.forexReadingsAt).not.toHaveBeenCalled();
  });

  it("does not count a reading the definition does not use", () => {
    expect(runOver(hourlyBars(10_001), closeAbove("1.2")).ok).toBe(true);
  });
});
