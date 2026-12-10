import { describe, expect, it } from "vitest";
import type { DecimalString, ForexStrategyDefinition, Instant, MinorUnits } from "@fetha/contracts";
import { forexDefaults, type Candle, type MarketView } from "@fetha/engine";

import { createReplayForexProvider } from "./e2e-forex-replay";
import { findForexIdea } from "./find-forex-ideas";
import { forexCandleSlots } from "./forex-calendar";
import { buildForexView } from "./forex-view";
import type { ForexHourlyBar, ForexPair } from "./forex-types";
import { forexStrategyById } from "./strategy-catalog";

const until = new Date("2026-12-02T22:00:00Z");
const clock = new Date("2026-12-03T05:30:00Z");

async function replayHours(pair: ForexPair, count: number): Promise<ForexHourlyBar[]> {
  const result = await createReplayForexProvider("twelve_data", "a".repeat(32)).hourlyBars(
    pair,
    { kind: "newest", count },
    clock,
  );
  if (result.kind !== "ok") throw new Error("test setup: replay failed");
  return result.value;
}

function emptyView(candles: Candle[]): MarketView {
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

function d1Candles(pair: ForexPair, closes: readonly string[]): Candle[] {
  const slots = forexCandleSlots(
    new Date("2026-11-20T00:00:00Z"),
    new Date("2026-12-05T00:00:00Z"),
    "D1",
  );
  const chosen = slots.slice(0, closes.length);
  return chosen.map((slot, index) => ({
    ticker: pair,
    timeframe: "D1",
    session: slot.session,
    asOf: slot.close,
    open: closes[index] as DecimalString,
    high: closes[index] as DecimalString,
    low: closes[index] as DecimalString,
    close: closes[index] as DecimalString,
    tradedQuantity: 0,
  }));
}

const alwaysTrueBuy: ForexStrategyDefinition = {
  instrument: "fx_pair",
  name: "always true",
  timeframe: "D1",
  long: {
    entry: {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: "0" as DecimalString },
    },
    exit: [{ kind: "stop", level: { kind: "pips", pips: "50" as DecimalString } }],
  },
  sizing: { kind: "fixed_risk", fraction: "0.02" as DecimalString },
};

const targetBehindEntry: ForexStrategyDefinition = {
  instrument: "fx_pair",
  name: "target behind entry",
  timeframe: "D1",
  long: {
    entry: {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "indicator", indicator: { kind: "sma", length: 3 } },
    },
    exit: [
      { kind: "target", level: { kind: "indicator", indicator: { kind: "sma", length: 3 } } },
      { kind: "stop", level: { kind: "pips", pips: "50" as DecimalString } },
    ],
  },
  sizing: { kind: "fixed_risk", fraction: "0.02" as DecimalString },
};

const baseJob = {
  pair: "EURUSD" as ForexPair,
  timeframe: "D1" as const,
  instrument: { pair: "EURUSD" as ForexPair, spreadPips: "1" as DecimalString },
  hasSpread: true,
  account: { currency: "USD" as const },
  capitalMinor: 1_000_000 as MinorUnits,
  riskFraction: "0.02" as DecimalString,
  slippagePips: forexDefaults.slippagePips as DecimalString,
};

describe("findForexIdea", () => {
  it("prices a real signal at the newest closed slot (docs/adr/0090 section 6)", async () => {
    const hourly = new Map<ForexPair, ForexHourlyBar[]>([
      ["EURJPY", await replayHours("EURJPY", 5000)],
      ["USDJPY", await replayHours("USDJPY", 200)],
    ]);
    const view = buildForexView({
      pair: "EURJPY",
      timeframe: "D1",
      until,
      source: "twelve_data",
      accountCurrency: "USD",
      hourly,
    });
    const trend = forexStrategyById("fx-trend-sma-50-200");
    if (!trend) throw new Error("test setup: no trend strategy");

    const result = await findForexIdea(
      {
        pair: "EURJPY",
        strategyId: trend.id,
        definition: trend.definition,
        timeframe: "D1",
        view,
        instrument: { pair: "EURJPY", spreadPips: "1" as DecimalString },
        hasSpread: true,
        account: { currency: "USD" },
        capitalMinor: 1_000_000 as MinorUnits,
        riskFraction: "0.02" as DecimalString,
        slippagePips: forexDefaults.slippagePips as DecimalString,
      },
      until.toISOString(),
    );

    if (result.kind !== "idea") throw new Error(`expected an idea, got ${result.kind}`);
    expect(result.signal.side).toBe("buy");
    expect(result.signal.at).toBe(until.toISOString());
    expect(result.pricing.side).toBe("buy");
    expect(result.pricing.units).toBeGreaterThan(0);
    expect(result.pricing.risk).not.toBeNull();
    // No time exit on the trend's long side: the default 20-bar limit applies.
    expect(result.timeLimit.bars).toBe(20);
    expect(Date.parse(result.timeLimit.endAt)).toBeGreaterThan(Date.parse(result.signal.at));
    expect(result.signalBar.close).toBe(
      view.candles.filter((candle) => candle.ticker === "EURJPY").at(-1)?.close,
    );
  });

  it("spread_missing before any read", async () => {
    const result = await findForexIdea(
      {
        ...baseJob,
        strategyId: "x",
        definition: alwaysTrueBuy,
        view: emptyView([]),
        hasSpread: false,
      },
      "2026-12-02T21:00:00.000Z",
    );
    expect(result.kind).toBe("spread_missing");
  });

  it("awaiting_data when the pair was never fetched", async () => {
    const result = await findForexIdea(
      { ...baseJob, strategyId: "x", definition: alwaysTrueBuy, view: emptyView([]) },
      "2026-12-02T21:00:00.000Z",
    );
    expect(result.kind).toBe("awaiting_data");
  });

  it("awaiting_data when the newest cached bar is older than the newest closed slot", async () => {
    const candles = d1Candles("EURUSD", ["1.00000", "1.00000", "1.05000", "1.10000"]);
    const now = candles.at(-1)?.asOf as Instant;
    const stale = emptyView(candles.slice(0, 2));
    const result = await findForexIdea(
      { ...baseJob, strategyId: "x", definition: alwaysTrueBuy, view: stale },
      now,
    );
    expect(result.kind).toBe("awaiting_data");
  });

  it("no_signal when the strategy's entry never fires", async () => {
    const candles = d1Candles("EURUSD", ["1.00000", "1.00000", "1.05000", "1.10000"]);
    const now = candles.at(-1)?.asOf as Instant;
    const neverBuy: ForexStrategyDefinition = {
      ...alwaysTrueBuy,
      long: {
        entry: {
          kind: "compare",
          left: { kind: "price", field: "close" },
          comparator: ">",
          right: { kind: "constant", value: "999999" as DecimalString },
        },
        exit: [{ kind: "stop", level: { kind: "pips", pips: "50" as DecimalString } }],
      },
    };
    const result = await findForexIdea(
      { ...baseJob, strategyId: "x", definition: neverBuy, view: emptyView(candles) },
      now,
    );
    expect(result.kind).toBe("no_signal");
  });

  it("no_room when the engine refuses a target on the losing side of the entry", async () => {
    const candles = d1Candles("EURUSD", ["1.00000", "1.00000", "1.05000", "1.10000"]);
    const now = candles.at(-1)?.asOf as Instant;
    const result = await findForexIdea(
      { ...baseJob, strategyId: "x", definition: targetBehindEntry, view: emptyView(candles) },
      now,
    );
    expect(result.kind).toBe("no_room");
  });

  it("insufficient_data when the account currency has no conversion route in the view", async () => {
    const candles = d1Candles("EURUSD", ["1.10000"]);
    const now = candles.at(-1)?.asOf as Instant;
    const result = await findForexIdea(
      {
        ...baseJob,
        pair: "EURUSD",
        strategyId: "x",
        definition: alwaysTrueBuy,
        view: emptyView(candles),
        account: { currency: "JPY" },
      },
      now,
    );
    expect(result.kind).toBe("insufficient_data");
    if (result.kind !== "insufficient_data") return;
    expect(result.needed.instruments).not.toContain("EURUSD");
  });

  it("engine_error carries only the code and path, never a message", async () => {
    const candles = d1Candles("EURUSD", ["1.10000"]);
    const now = candles.at(-1)?.asOf as Instant;
    const invalid: ForexStrategyDefinition = {
      ...alwaysTrueBuy,
      sizing: { kind: "fixed_risk", fraction: "2" as DecimalString },
    };
    const result = await findForexIdea(
      { ...baseJob, strategyId: "x", definition: invalid, view: emptyView(candles) },
      now,
    );
    expect(result.kind).toBe("engine_error");
    expect(result).not.toHaveProperty("message");
  });
});
