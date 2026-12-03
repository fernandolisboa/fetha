import { describe, expect, it } from "vitest";
import type { DecimalString, ForexTimeframe, MinorUnits } from "@fetha/contracts";
import { engine, MAX_FOREX_BACKTEST_BARS, type Candle, type MarketView } from "@fetha/engine";

import { forexStrategyCatalog } from "./strategy-catalog";

// The engine refuses a run whose indicator work (bars up to the period's end x each reading's
// window, weighted by kind) is over its budget, before computing a reading. Every reference
// strategy must fit at the largest series a run accepts: here the view holds
// MAX_FOREX_BACKTEST_BARS bars and the period is only the last session, so the engine counts
// every bar but computes readings for a handful.

const FROM: Record<ForexTimeframe, string> = {
  "60m": "2000-01-03",
  "240m": "2000-01-03",
  D1: "1987-01-02",
};
const TO = "2099-12-30";

function flatBars(timeframe: ForexTimeframe): Candle[] {
  const calendar = engine.forexCalendar({ from: FROM[timeframe], to: TO, timeframe });
  if (!calendar.ok) throw new Error(`test setup: ${calendar.error.code}`);
  const slots = calendar.value.slots.slice(0, MAX_FOREX_BACKTEST_BARS);
  if (slots.length !== MAX_FOREX_BACKTEST_BARS) throw new Error("test setup: too few slots");
  const price = "1.10000" as DecimalString;
  return slots.map((slot) => ({
    ticker: "EURUSD",
    timeframe,
    session: slot.session,
    asOf: slot.close,
    open: price,
    high: price,
    low: price,
    close: price,
    tradedQuantity: 0,
  }));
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

describe("the reference strategies fit the engine's indicator work budget", () => {
  it.each(forexStrategyCatalog.map((entry) => [entry.id, entry] as const))(
    "%s runs at MAX_FOREX_BACKTEST_BARS bars",
    async (_, entry) => {
      const candles = flatBars(entry.definition.timeframe);
      const last = candles.at(-1)?.session ?? "";
      const result = await engine.runForexBacktest({
        view: viewOf(candles),
        config: {
          strategy: { id: entry.id, definition: entry.definition },
          instrument: { pair: "EURUSD", spreadPips: "1" as DecimalString },
          account: { currency: "USD" },
          period: { from: last, to: last },
          initialCapital: 10_000_000 as MinorUnits,
          slippagePips: "0.5" as DecimalString,
          walkForward: null,
        },
      });
      expect(result.ok ? null : result.error).toBeNull();
    },
  );
});
