import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import type {
  DecimalString,
  ForexStrategyDefinition,
  ForexSwapRates,
  ForexTimeframe,
  IndicatorSpec,
  Instant,
  MinorUnits,
  SessionDate,
} from "@fetha/contracts";
import {
  engine,
  forexDefaults,
  type AccountMoney,
  type Candle,
  type ForexBacktestRun,
  type ForexCandleSlot,
  type MarketView,
} from "@fetha/engine";

import { forexStrategyById } from "./strategy-catalog";

// ADR-0089 Delivery item 7: each reference strategy runs through the public
// `runForexBacktest` on a series built here, and every figure below is derived by
// hand from ADR-0089 sections 5 to 9, not snapshotted.
//
// Shared assumptions, all three scenarios:
// - EURUSD in a USD account: pip 0.0001, pipette 0.00001 (prices at 5
//   decimals), and the conversion is 1, so a price move times units is USD.
// - spreadPips 1 (s = 0.00010) and the default slippage 0.5 pips (g = 0.00005):
//   a market buy fills at mid + 0.00010, a market sell at mid - 0.00010, a
//   target's resting limit at its level -/+ 0.00005, a period_end valuation at
//   the mid itself.
// - Every bar spans exactly 49 pips (high - low = 0.00490) and contains the
//   previous close, so every true range is 0.00490 and Wilder's atr(20) is
//   exactly 0.00490: the stop distance 2 x atr(20) is 0.00980.
// - fixed_risk at 0.02 of 100,000.00 USD: each unit risks the stop distance
//   plus the round trip s + 2g = 0.00020, so 0.00980 + 0.00020 = 0.01000 a
//   unit, and 2,000.00 / 0.01 = 200,000 units (a whole number of 1,000-unit
//   steps), well inside the margin bound (about 7,300 USD at 30:1).
// - Rollovers are 17:00 New York on weekdays; June is EDT, so a D1 session
//   closes, and the next opens, at 21:00Z.

const PAIR = "EURUSD";
const RANGE = 490;
const INITIAL_CAPITAL = 10_000_000 as MinorUnits;

const price = (pipettes: number): DecimalString =>
  `${String(Math.trunc(pipettes / 100_000))}.${String(pipettes % 100_000).padStart(5, "0")}` as DecimalString;

const usd = (minorUnits: number): AccountMoney => ({
  currency: "USD",
  minorUnits: minorUnits as MinorUnits,
});

function definitionOf(id: string): ForexStrategyDefinition {
  const entry = forexStrategyById(id);
  if (!entry) throw new Error(`test setup: no catalog entry ${id}`);
  return entry.definition;
}

function slotsOf(from: SessionDate, to: SessionDate, timeframe: ForexTimeframe): ForexCandleSlot[] {
  const calendar = engine.forexCalendar({ from, to, timeframe });
  if (!calendar.ok) throw new Error(`test setup: ${calendar.error.code}`);
  return calendar.value.slots;
}

type Shape = { open: number; close: number; low: number; high: number };

// A 49-pip bar opened at the previous close, its body centred in the range.
function rangeBar(previousClose: number, close: number): Shape {
  const body = Math.abs(close - previousClose);
  const pad = (RANGE - body) / 2;
  if (!Number.isInteger(pad) || pad < 0) throw new Error("test setup: body too wide");
  const low = Math.min(previousClose, close) - pad;
  return { open: previousClose, close, low, high: low + RANGE };
}

function rangeBars(closes: readonly number[], firstOpen: number): Shape[] {
  return closes.map((close, index) => rangeBar(closes[index - 1] ?? firstOpen, close));
}

function candlesOf(
  slots: readonly ForexCandleSlot[],
  shapes: readonly Shape[],
  timeframe: ForexTimeframe,
): Candle[] {
  if (slots.length !== shapes.length) throw new Error("test setup: one shape per slot");
  return shapes.map((shape, index) => {
    const slot = slots[index];
    if (!slot) throw new Error("test setup: a slot per shape");
    return {
      ticker: PAIR,
      timeframe,
      session: slot.session,
      asOf: slot.close,
      open: price(shape.open),
      high: price(shape.high),
      low: price(shape.low),
      close: price(shape.close),
      tradedQuantity: 0,
    };
  });
}

function viewOf(candles: Candle[]): MarketView {
  return {
    calendar: [],
    candles,
    corporateActions: [],
    optionSeries: [],
    optionPrices: [],
    quotes: [],
    macro: [],
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

async function run(
  strategyId: string,
  view: MarketView,
  period: { from: SessionDate; to: SessionDate },
  swap?: ForexSwapRates,
): Promise<ForexBacktestRun> {
  const result = await engine.runForexBacktest({
    view,
    config: {
      strategy: { id: strategyId, definition: definitionOf(strategyId) },
      instrument: { pair: PAIR, spreadPips: "1" as DecimalString, ...(swap ? { swap } : {}) },
      account: { currency: "USD" },
      period,
      initialCapital: INITIAL_CAPITAL,
      slippagePips: forexDefaults.slippagePips as DecimalString,
      walkForward: null,
    },
  });
  if (!result.ok) throw new Error(`runForexBacktest failed: ${JSON.stringify(result.error)}`);
  return result.value;
}

// The premise of a scenario, read through the public `indicators` with the pair's
// instrument set: each spec's value at the bar closing at `at`.
async function readingsAt(
  view: MarketView,
  timeframe: ForexTimeframe,
  at: Instant,
  indicators: IndicatorSpec[],
): Promise<(DecimalString | null)[]> {
  const result = await engine.indicators({
    view,
    ticker: PAIR,
    timeframe,
    at,
    instrument: { pair: PAIR },
    indicators,
  });
  if (!result.ok) throw new Error(`indicators failed: ${JSON.stringify(result.error)}`);
  return result.value.series.map((series) => series.values.at(-1) ?? null);
}

const noteCodes = (run: ForexBacktestRun) => run.notes.map((note) => note.code);

const SMA_50: IndicatorSpec = { kind: "sma", length: 50 };
const SMA_200: IndicatorSpec = { kind: "sma", length: 200 };
const ATR_20: IndicatorSpec = { kind: "atr", length: 20 };

describe("fx-trend-sma-50-200 on a committed D1 series (ADR-0089 section 11)", () => {
  // Shape: 220 flat D1 bars closing at 1.10000, then eight period sessions
  // (Mon 2 to Wed 11 June 2025) closing at +10, +10, +10, -30, -30, -30, -30, -30 pips.
  //
  // Every bar of the period sits inside both windows (50 and 200 bars), and every
  // other bar in them closes at 1.10000, so with S the running sum of the period's
  // close offsets, sma50 = 1.10000 + S/50 and sma200 = 1.10000 + S/200: the long
  // signals exactly while S > 0 and the short while S < 0. S runs +10, +20, +30,
  // 0, -30, -60, -90, -120 pips over P1..P8.
  const slots = slotsOf("2024-06-03", "2025-06-11", "D1").slice(-228);
  const closes = [
    ...Array.from({ length: 220 }, () => 110_000),
    110_100,
    110_100,
    110_100,
    109_700,
    109_700,
    109_700,
    109_700,
    109_700,
  ];
  const view = viewOf(candlesOf(slots, rangeBars(closes, 110_000), "D1"));
  const swap: ForexSwapRates = {
    kind: "pips_per_night",
    long: "-0.5" as DecimalString,
    short: "0.2" as DecimalString,
  };
  const period = { from: "2025-06-02", to: "2025-06-11" };

  it("lays the period on Mon 2 to Wed 11 June 2025", () => {
    expect(slots.slice(-8).map((slot) => slot.session)).toEqual([
      "2025-06-02",
      "2025-06-03",
      "2025-06-04",
      "2025-06-05",
      "2025-06-06",
      "2025-06-09",
      "2025-06-10",
      "2025-06-11",
    ]);
  });

  it("reads the averages the signals rely on", async () => {
    const specs = [SMA_50, SMA_200, ATR_20];
    // P1, S = +10 pips: 1.10000 + 0.00010/50 = 1.10002 > 1.100005, rounded half up to 1.10001.
    expect(await readingsAt(view, "D1", "2025-06-02T21:00:00.000Z", specs)).toEqual([
      "1.10002",
      "1.10001",
      "0.00490",
    ]);
    // P4, S = 0: equal averages, neither side signals, so the long is not reversed.
    expect(await readingsAt(view, "D1", "2025-06-05T21:00:00.000Z", specs)).toEqual([
      "1.10000",
      "1.10000",
      "0.00490",
    ]);
    // P5, S = -30 pips: 1.10000 - 0.00030/50 = 1.09994 < 1.099985, rounded half up to 1.09999.
    expect(await readingsAt(view, "D1", "2025-06-06T21:00:00.000Z", specs)).toEqual([
      "1.09994",
      "1.09999",
      "0.00490",
    ]);
  });

  it("goes long on the first cross, reverses short on the opposite cross, and values the short at period_end", async () => {
    const result = await run("fx-trend-sma-50-200", view, period, swap);

    expect(result.operations).toEqual([
      {
        // Signal at P1's close (Mon 2 June), filled at P2's open, the same instant.
        id: "fx-trend-sma-50-200:EURUSD:1",
        side: "buy",
        // Equity at P1's close is 100,000.00: 2,000.00 / 0.01000 = 200,000 units.
        units: 200_000,
        lots: "2.00",
        signalAt: "2025-06-02T21:00:00.000Z",
        openedAt: "2025-06-02T21:00:00.000Z",
        entryReference: "1.10100",
        // 1.10100 + 0.00005 + 0.00005.
        entry: "1.10110",
        // 1.10100 - 0.00980, the distance applied to the open mid, not the fill.
        stop: "1.09120",
        target: null,
        // (0.00980 + 0.00020) x 200,000 = 2,000.00.
        risk: usd(200_000),
        limitedBy: "risk",
        // P5 (Fri 6 June) closes with S < 0: opposite_signal queued, filled at
        // P6's open, Sunday 8 June 17:00 New York.
        closedAt: "2025-06-08T21:00:00.000Z",
        exitReference: "1.09700",
        // 1.09700 - 0.00005 - 0.00005.
        exit: "1.09690",
        closeReason: "opposite_signal",
        // (1.09690 - 1.10110) x 200,000 = -840.00.
        pricePnl: usd(-84_000),
        // Opened at Monday's rollover itself, so the first booked is Tuesday's:
        // Tue 1 + Wed 3 (the triple) + Thu 1 + Fri 1 = 6 nights, none over the
        // weekend. One night is -0.5 x 0.0001 x 200,000 = -10.00, so
        // -10.00 - 30.00 - 10.00 - 10.00 = -60.00.
        swap: { nights: 6, amount: usd(-6_000) },
        // Half a spread at each of two market fills: 0.00010 x 200,000 = 20.00.
        spread: usd(2_000),
        // One slippage at each of two market fills: 0.00010 x 200,000 = 20.00.
        slippage: usd(2_000),
        // -840.00 - 60.00.
        pnl: usd(-90_000),
      },
      {
        // The reversal's entry, queued with the exit at P5's close and filled at P6's open.
        id: "fx-trend-sma-50-200:EURUSD:2",
        side: "sell",
        // Sized on the equity at P5's close: 100,000.00 cash, plus
        // (1.09700 - 1.10110) x 200,000 = -820.00 marked, plus the -60.00 of swap
        // booked through Friday's rollover = 99,120.00; 2% is 1,982.40, and
        // 1,982.40 / 0.01000 = 198,240, so 198 steps of 1,000 units.
        units: 198_000,
        lots: "1.98",
        signalAt: "2025-06-06T21:00:00.000Z",
        openedAt: "2025-06-08T21:00:00.000Z",
        entryReference: "1.09700",
        entry: "1.09690",
        // 1.09700 + 0.00980.
        stop: "1.10680",
        target: null,
        // 0.01000 x 198,000 = 1,980.00.
        risk: usd(198_000),
        limitedBy: "risk",
        // Still held at P8's close (Wed 11 June), the last bar: valued at its mid.
        closedAt: "2025-06-11T21:00:00.000Z",
        exitReference: "1.09700",
        exit: "1.09700",
        closeReason: "period_end",
        // (1.09690 - 1.09700) x 198,000 = -19.80.
        pricePnl: usd(-1_980),
        // Mon 1 + Tue 1 + Wed 3 (the triple, booked through P8's close) = 5 nights.
        // One night is 0.2 x 0.0001 x 198,000 = 3.96, the triple 11.88:
        // 3.96 + 3.96 + 11.88 = 19.80.
        swap: { nights: 5, amount: usd(1_980) },
        // Only the entry pays: 0.00005 x 198,000 = 9.90 each.
        spread: usd(990),
        slippage: usd(990),
        pnl: usd(0),
      },
    ]);
    expect(result.missedEntries).toEqual([]);

    // First, mid and last points: P1 flat; P5 the 99,120.00 the short was sized
    // on, drawdown 880 / 100,000; P8 the cash after -900.00 and a short marked at
    // -19.80 + 19.80, drawdown 900 / 100,000.
    expect(result.equityCurve).toHaveLength(8);
    expect(result.equityCurve[0]).toEqual({
      session: "2025-06-02",
      at: "2025-06-02T21:00:00.000Z",
      equity: usd(10_000_000),
      cash: usd(10_000_000),
      drawdown: "0.000000",
    });
    expect(result.equityCurve[4]).toEqual({
      session: "2025-06-06",
      at: "2025-06-06T21:00:00.000Z",
      equity: usd(9_912_000),
      cash: usd(10_000_000),
      drawdown: "0.008800",
    });
    expect(result.equityCurve[7]).toEqual({
      session: "2025-06-11",
      at: "2025-06-11T21:00:00.000Z",
      equity: usd(9_910_000),
      cash: usd(9_910_000),
      drawdown: "0.009000",
    });

    // P1 is already tradable (no warm-up note); eight sessions are under 126.
    expect(noteCodes(result)).toEqual([
      "short_window_not_annualized",
      "risk_free_rate_defaulted",
      "forex_costs_simplified",
    ]);

    // P8, read as if flat: S = -120 pips, so sma50 = 1.10000 - 0.01200/50 =
    // 1.09976 and sma200 = 1.10000 - 0.01200/200 = 1.09994; the short signals,
    // its atr stop a distance of 0.00980 with no price until a fill.
    expect(result.signalAtEnd).toEqual({
      side: "sell",
      at: "2025-06-11T21:00:00.000Z",
      session: "2025-06-11",
      stop: { kind: "distance", distance: "0.00980" },
      target: null,
      indicators: [
        { indicator: SMA_50, value: "1.09976" },
        { indicator: SMA_200, value: "1.09994" },
        { indicator: ATR_20, value: "0.00490" },
      ],
    });
  });
});

describe("fx-donchian-20-10 on a committed D1 series (ADR-0089 section 11)", () => {
  // Shape: 130 flat D1 bars closing at 1.10000 (highs 1.10245, lows 1.09755),
  // then a breakout to 1.10300, a climb of 40 pips a bar to 1.11500, ten flat
  // bars there, one bar back down to 1.11100, and two flat bars (17 sessions,
  // Mon 2 to Tue 24 June 2025).
  const slots = slotsOf("2024-11-01", "2025-06-24", "D1").slice(-147);
  const closes = [
    ...Array.from({ length: 130 }, () => 110_000),
    110_300,
    110_700,
    111_100,
    111_500,
    ...Array.from({ length: 10 }, () => 111_500),
    111_100,
    111_100,
    111_100,
  ];
  const view = viewOf(candlesOf(slots, rangeBars(closes, 110_000), "D1"));
  const period = { from: "2025-06-02", to: "2025-06-24" };
  const DONCHIAN_HIGH_20: IndicatorSpec = { kind: "donchian_high", length: 20 };
  const DONCHIAN_LOW_20: IndicatorSpec = { kind: "donchian_low", length: 20 };
  const DONCHIAN_LOW_10: IndicatorSpec = { kind: "donchian_low", length: 10 };

  it("lays the period on 17 sessions from Mon 2 June 2025", () => {
    expect(slots.at(-17)?.session).toBe("2025-06-02");
    expect(slots.at(-3)?.session).toBe("2025-06-20");
    expect(slots.at(-1)?.session).toBe("2025-06-24");
  });

  it("reads the channels the signals rely on, each excluding its own bar", async () => {
    // P1: the previous 20 bars are the flat ones, high 1.10245 and low 1.09755,
    // and the bar closes at 1.10300 above the high.
    expect(
      await readingsAt(view, "D1", "2025-06-02T21:00:00.000Z", [
        DONCHIAN_HIGH_20,
        DONCHIAN_LOW_20,
        ATR_20,
      ]),
    ).toEqual(["1.10245", "1.09755", "0.00490"]);
    // P15 (Fri 20 June): the previous ten bars are the flat ones at 1.11500, lows
    // 1.11500 - 0.00245 = 1.11255, so the close at 1.11100 is below the 10-bar
    // low; the previous 20 still reach back to the flat bars before the breakout,
    // low 1.09755, so the close is not below the 20-bar low and no short signals.
    expect(
      await readingsAt(view, "D1", "2025-06-20T21:00:00.000Z", [DONCHIAN_LOW_10, DONCHIAN_LOW_20]),
    ).toEqual(["1.11255", "1.09755"]);
  });

  it("enters on the 20-bar breakout and leaves on the 10-bar opposite breakout", async () => {
    const result = await run("fx-donchian-20-10", view, period);

    expect(result.operations).toEqual([
      {
        id: "fx-donchian-20-10:EURUSD:1",
        side: "buy",
        units: 200_000,
        lots: "2.00",
        signalAt: "2025-06-02T21:00:00.000Z",
        openedAt: "2025-06-02T21:00:00.000Z",
        entryReference: "1.10300",
        entry: "1.10310",
        // 1.10300 - 0.00980; no bar of the hold has a low below 1.09905.
        stop: "1.09320",
        target: null,
        risk: usd(200_000),
        limitedBy: "risk",
        // The condition exit queued at P15's close fills at P16's open,
        // Sunday 22 June 17:00 New York. opposite_signal is listed first but the
        // short entry is false at P15, so the bar's exit is the condition.
        closedAt: "2025-06-22T21:00:00.000Z",
        exitReference: "1.11100",
        exit: "1.11090",
        closeReason: "condition",
        // (1.11090 - 1.10310) x 200,000 = 1,560.00.
        pricePnl: usd(156_000),
        // No swap rates on the instrument.
        swap: null,
        spread: usd(2_000),
        slippage: usd(2_000),
        pnl: usd(156_000),
      },
    ]);
    expect(result.missedEntries).toEqual([]);

    // Mid point P8 (Wed 11 June): marked at 1.11500, (1.11500 - 1.10310) x
    // 200,000 = 2,380.00 open, the peak; last point P17: 101,560.00 in cash,
    // drawdown 820 / 102,380 = 0.008009 at six decimals.
    expect(result.equityCurve).toHaveLength(17);
    expect(result.equityCurve[0]?.equity).toEqual(usd(10_000_000));
    expect(result.equityCurve[7]).toEqual({
      session: "2025-06-11",
      at: "2025-06-11T21:00:00.000Z",
      equity: usd(10_238_000),
      cash: usd(10_000_000),
      drawdown: "0.000000",
    });
    expect(result.equityCurve[16]).toEqual({
      session: "2025-06-24",
      at: "2025-06-24T21:00:00.000Z",
      equity: usd(10_156_000),
      cash: usd(10_156_000),
      drawdown: "0.008009",
    });

    expect(noteCodes(result)).toEqual([
      "short_window_not_annualized",
      "risk_free_rate_defaulted",
      "swap_not_modeled",
      "forex_costs_simplified",
    ]);

    // P17 closes at 1.11100: below the 20-bar high (1.11745 from the flat bars)
    // and above the 20-bar low, so neither side signals.
    expect(result.signalAtEnd).toBeNull();
  });
});

describe("fx-bollinger-rsi-revert on a committed 240m series (ADR-0089 section 11)", () => {
  // Shape: 240m bars with a constant high 1.10245 and low 1.09755. Closes
  // alternate 1.10110 / 1.10090 for 191 bars, fall 4 pips a bar for eight bars
  // to 1.09790, then the signal bar closes back up at 1.09830; four bars follow
  // (1.10000, 1.10010, 1.09990, 1.10010). The first 168 bars (28 sessions) are
  // warm-up, so adx(14)'s 168-bar window is full at the period's first bar; the
  // period is Mon 2 to Mon 9 June 2025, and the signal bar is Monday 9 June's
  // second slot, 01:00Z to 05:00Z.
  //
  // With every high and every low equal, no bar has a directional move, so
  // +DM = -DM = 0 throughout, every DX is 0 and adx(14) is exactly 0, below 20 at
  // every bar. Every low (1.09755) is at or below the lower band once the band
  // is above it, so the entry is gated by the close and the RSI: through the
  // decline the RSI falls under 30 but each close lands below its lower band (a
  // close outside the band, which Bollinger's rule 8 calls a continuation); the
  // signal bar is the first that both closes back inside and keeps rsi(14) < 30.
  const SESSION_SLOTS = 6;
  const calendar = slotsOf("2025-04-01", "2025-06-09", "240m");
  const periodStart = calendar.findIndex((slot) => slot.session === "2025-06-02");
  const slots = calendar.slice(periodStart - 28 * SESSION_SLOTS);
  const alternating = Array.from({ length: 191 }, (_, index) =>
    index % 2 === 0 ? 110_110 : 110_090,
  );
  const decline = Array.from({ length: 8 }, (_, index) => 110_070 - 40 * index);
  const closes = [...alternating, ...decline, 109_830, 110_000, 110_010, 109_990, 110_010];
  const shapes = closes.map((close, index): Shape => ({
    open: closes[index - 1] ?? 110_100,
    close,
    low: 109_755,
    high: 110_245,
  }));
  const view = viewOf(candlesOf(slots, shapes, "240m"));
  const period = { from: "2025-06-02", to: "2025-06-09" };
  const SIGNAL = 199;
  const RSI_14: IndicatorSpec = { kind: "rsi", length: 14 };
  const ADX_14: IndicatorSpec = { kind: "adx", length: 14 };
  const LOWER: IndicatorSpec = {
    kind: "bollinger_lower",
    length: 20,
    deviations: "2" as DecimalString,
  };
  const SMA_20: IndicatorSpec = { kind: "sma", length: 20 };

  it("lays the signal bar on Monday 9 June 2025, 01:00Z to 05:00Z, after 168 warm-up bars", () => {
    expect(periodStart).toBeGreaterThanOrEqual(28 * SESSION_SLOTS);
    expect(slots).toHaveLength(closes.length);
    expect(slots[168]?.session).toBe("2025-06-02");
    expect(slots[SIGNAL]).toEqual({
      session: "2025-06-09",
      open: "2025-06-09T01:00:00.000Z",
      close: "2025-06-09T05:00:00.000Z",
    });
  });

  it("reads rsi under 30, adx under 20 and a band tag that closed back inside at the signal bar", async () => {
    const at = slots[SIGNAL]?.close ?? "";
    const [rsi, adx, lower, sma, atr] = await readingsAt(view, "240m", at, [
      RSI_14,
      ADX_14,
      LOWER,
      SMA_20,
      ATR_20,
    ]);
    expect(new Decimal(rsi ?? "100").lt(30)).toBe(true);
    expect(adx).toBe("0.000000");
    // The 20 closes: six 1.10110 and five 1.10090, the eight of the decline
    // (1.10070 down to 1.09790) and 1.09830. Their sum is 22.00380, so
    // sma(20) = 1.10019 exactly. Squared deviations from it, in pipettes,
    // 6 x 91^2 + 5 x 71^2 + 51^2 + 11^2 + 29^2 + 69^2 + 109^2 + 149^2 + 189^2
    // + 229^2 + 189^2 = 241,180, so the population variance is 12,059 pipettes^2,
    // sigma = 109.81 and the lower band 1.10019 - 2 x 0.0010981 = 1.097994,
    // 1.09799 at five decimals: the low 1.09755 tags it, the close 1.09830 is
    // back above it.
    expect(sma).toBe("1.10019");
    expect(lower).toBe("1.09799");
    expect(atr).toBe("0.00490");
    // The bar before, the decline's last, closed outside its band, as did each
    // decline bar whose RSI was already under 30.
    for (const index of [SIGNAL - 3, SIGNAL - 2, SIGNAL - 1]) {
      const [before] = await readingsAt(view, "240m", slots[index]?.close ?? "", [LOWER]);
      expect(new Decimal(price(closes[index] ?? 0)).lt(before ?? "0")).toBe(true);
    }
  });

  it("buys the tag and takes the middle band in the fill bar", async () => {
    const result = await run("fx-bollinger-rsi-revert", view, period);

    expect(result.operations).toEqual([
      {
        id: "fx-bollinger-rsi-revert:EURUSD:1",
        side: "buy",
        units: 200_000,
        lots: "2.00",
        signalAt: "2025-06-09T05:00:00.000Z",
        openedAt: "2025-06-09T05:00:00.000Z",
        entryReference: "1.09830",
        entry: "1.09840",
        // 1.09830 - 0.00980.
        stop: "1.08850",
        // The middle band read at the signal bar, a resting price.
        target: "1.10019",
        risk: usd(200_000),
        limitedBy: "risk",
        // The fill bar counts (section 5, step 2): it opens below the target and
        // above the stop, its low 1.09755 never reaches 1.08850, and its high
        // 1.10245 reaches 1.10019, so the target fills, closing at the bar's close.
        closedAt: "2025-06-09T09:00:00.000Z",
        exitReference: "1.10019",
        // A resting limit: the level less half a spread, no slippage.
        exit: "1.10014",
        closeReason: "target",
        // (1.10014 - 1.09840) x 200,000 = 348.00.
        pricePnl: usd(34_800),
        swap: null,
        // Half a spread at the entry and half at the limit: 0.00010 x 200,000 = 20.00.
        spread: usd(2_000),
        // The market entry only: 0.00005 x 200,000 = 10.00.
        slippage: usd(1_000),
        pnl: usd(34_800),
      },
    ]);
    expect(result.missedEntries).toEqual([]);

    // Six sessions: flat at 100,000.00 until Monday 9 June, whose last bar is
    // marked with the 348.00 banked.
    expect(result.equityCurve).toHaveLength(6);
    expect(result.equityCurve[0]).toEqual({
      session: "2025-06-02",
      at: "2025-06-02T21:00:00.000Z",
      equity: usd(10_000_000),
      cash: usd(10_000_000),
      drawdown: "0.000000",
    });
    expect(result.equityCurve[3]?.equity).toEqual(usd(10_000_000));
    expect(result.equityCurve[5]).toEqual({
      session: "2025-06-09",
      at: "2025-06-09T21:00:00.000Z",
      equity: usd(10_034_800),
      cash: usd(10_034_800),
      drawdown: "0.000000",
    });

    expect(noteCodes(result)).toEqual([
      "short_window_not_annualized",
      "risk_free_rate_defaulted",
      "swap_not_modeled",
      "forex_costs_simplified",
    ]);

    // The last bar closes at 1.10010 after a climb back to the middle band:
    // the RSI is far from 30 or 70, so neither side signals.
    expect(result.signalAtEnd).toBeNull();
  });
});
