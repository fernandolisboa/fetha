import { describe, expect, it } from "vitest";
import {
  forexBacktestSummarySchema,
  forexEntrySignalSchema,
  forexOperationPricingSchema,
  forexSimulatedOperationSchema,
  forexUnitsSchema,
  type DecimalString,
  type ForexStrategyDefinition,
  type MinorUnits,
} from "@fetha/contracts";
import { engine, type Candle, type MarketView } from "@fetha/engine";

import { forexCandleSlots } from "./forex-calendar";
import { toForexBacktestSummary } from "./forex-backtest-summary";

// Runs the real engine on a small, hand-built synthetic D1 series and asserts the contracts'
// persisted-envelope schemas (docs/adr/0090 section 12) parse every field it returns: these are
// write-path round trips, the read-path equivalent is `forex-persisted.test.ts` in contracts.

const decimal = (value: string): DecimalString => value as DecimalString;

const PAIR = "EURUSD";

function candle(session: string, asOf: string, ohlc: [string, string, string, string]): Candle {
  const [open, high, low, close] = ohlc;
  return {
    ticker: PAIR,
    timeframe: "D1",
    session,
    asOf,
    open: decimal(open),
    high: decimal(high),
    low: decimal(low),
    close: decimal(close),
    tradedQuantity: 0,
  };
}

const definition: ForexStrategyDefinition = {
  instrument: "fx_pair",
  name: "persisted-envelope fixture",
  timeframe: "D1",
  long: {
    entry: {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimal("1") },
    },
    exit: [{ kind: "stop", level: { kind: "pips", pips: decimal("50") } }],
  },
  sizing: { kind: "fixed_risk", fraction: decimal("0.02") },
};

const emptyView: Omit<MarketView, "candles"> = {
  calendar: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

describe("persisted envelopes round-trip the real engine's forex outputs", () => {
  it("a signal, a card's pricing and a closed operation all parse", async () => {
    const slots = forexCandleSlots(
      new Date("2026-01-05T00:00:00Z"),
      new Date("2026-01-09T00:00:00Z"),
      "D1",
    );
    expect(slots.length).toBeGreaterThanOrEqual(3);
    const [day1, day2, day3] = slots;
    if (!day1 || !day2 || !day3) throw new Error("test setup: not enough D1 slots");

    const view: MarketView = {
      ...emptyView,
      candles: [
        candle(day1.session, day1.close, ["1.1000", "1.1000", "1.1000", "1.1000"]),
        candle(day2.session, day2.close, ["1.1000", "1.1010", "1.1000", "1.0995"]),
        candle(day3.session, day3.close, ["1.0995", "1.0995", "1.0900", "1.0920"]),
      ],
    };

    const run = await engine.runForexBacktest({
      view,
      config: {
        strategy: { id: "fixture", definition },
        instrument: { pair: PAIR, spreadPips: decimal("1") },
        account: { currency: "USD" },
        period: { from: day1.session, to: day3.session },
        initialCapital: 100000 as MinorUnits,
        slippagePips: decimal("0.5"),
        walkForward: null,
      },
    });
    expect(run.ok).toBe(true);
    if (!run.ok) return;

    // The operation opened on day2 and the stop (entry - 50 pips) is crossed intrabar on day3.
    expect(run.value.operations).toHaveLength(1);
    expect(run.value.operations[0]?.closeReason).toBe("stop");
    const parsedOperation = forexSimulatedOperationSchema.parse(run.value.operations[0]);
    expect(parsedOperation.closeReason).toBe("stop");

    // Flat again after the stop, the entry condition (close > 1) still holds at the period's
    // last bar, so `signalAtEnd` reports it rather than a fill (day3 is the period's last bar).
    expect(run.value.signalAtEnd).not.toBeNull();
    const parsedSignal = forexEntrySignalSchema.parse(run.value.signalAtEnd);
    expect(parsedSignal.side).toBe("buy");
    expect(parsedSignal.stop.kind).toBe("distance");

    const pricing = await engine.priceForexOperation({
      view,
      at: day3.close,
      account: { currency: "USD" },
      instrument: { pair: PAIR, spreadPips: decimal("1") },
      side: "buy",
      size: { kind: "units", units: forexUnitsSchema.parse(1000) },
      entry: decimal("1.0920"),
      stop: decimal("1.0870"),
      target: decimal("1.1920"),
    });
    expect(pricing.ok).toBe(true);
    if (!pricing.ok) return;
    const parsedPricing = forexOperationPricingSchema.parse(pricing.value);
    expect(parsedPricing.pair).toBe(PAIR);
    expect(parsedPricing.side).toBe("buy");
  });

  it("a backtest summary reduced from a real walk-forward run parses", async () => {
    const slots = forexCandleSlots(
      new Date("2026-01-05T00:00:00Z"),
      new Date("2026-01-14T00:00:00Z"),
      "D1",
    );
    expect(slots.length).toBeGreaterThanOrEqual(6);
    const sessions = slots.slice(0, 6);
    const view: MarketView = {
      ...emptyView,
      candles: sessions.map((slot, index) =>
        candle(slot.session, slot.close, [
          "1.1000",
          "1.1000",
          "1.1000",
          index % 2 === 0 ? "1.1005" : "1.0995",
        ]),
      ),
    };
    const first = sessions[0];
    const last = sessions.at(-1);
    if (!first || !last) throw new Error("test setup: not enough D1 slots");

    const run = await engine.runForexBacktest({
      view,
      config: {
        strategy: { id: "fixture", definition },
        instrument: { pair: PAIR, spreadPips: decimal("1") },
        account: { currency: "USD" },
        period: { from: first.session, to: last.session },
        initialCapital: 100000 as MinorUnits,
        slippagePips: decimal("0.5"),
        walkForward: { windowSessions: 2 },
      },
    });
    expect(run.ok).toBe(true);
    if (!run.ok) return;

    const summary = toForexBacktestSummary(
      run.value,
      {
        capitalMinor: 100000 as MinorUnits,
        currency: "USD",
        fraction: decimal("0.02"),
        spreadPips: decimal("1"),
        slippagePips: decimal("0.5"),
        swapRatesGiven: false,
      },
      last.close,
    );
    const parsed = forexBacktestSummarySchema.parse(summary);
    expect(parsed.period).toEqual({ from: first.session, to: last.session });
    expect(parsed.walkForward.length).toBeGreaterThan(0);
    expect(parsed.notes.every((code) => typeof code === "string")).toBe(true);
  });
});
