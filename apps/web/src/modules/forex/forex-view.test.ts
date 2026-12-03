import { Decimal } from "decimal.js";
import { describe, expect, it, vi } from "vitest";
import type { DecimalString, MinorUnits } from "@fetha/contracts";
import { engine, forexDefaults } from "@fetha/engine";

import { createReplayForexProvider } from "./e2e-forex-replay";
import { barsOf } from "./forex-bars";
import { buildForexView, conversionCandidates, forexDeskViews } from "./forex-view";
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

describe("conversionCandidates", () => {
  it("lists ADR-0088 section 5's route without repeats, the own pair or its reciprocal", () => {
    expect(conversionCandidates("EURJPY", "USD")).toEqual(["JPYUSD", "USDJPY"]);
    expect(conversionCandidates("EURGBP", "BRL")).toEqual([
      "GBPBRL",
      "BRLGBP",
      "GBPUSD",
      "USDGBP",
      "USDBRL",
      "BRLUSD",
    ]);
    expect(conversionCandidates("USDJPY", "USD")).toEqual([]);
    expect(conversionCandidates("EURUSD", "USD")).toEqual([]);
    expect(conversionCandidates("EURUSD", "EUR")).toEqual([]);
  });
});

describe("buildForexView", () => {
  it("a view runForexBacktest and priceForexOperation accept, cut at until, conversion candidates included", async () => {
    const hourly = new Map<ForexPair, ForexHourlyBar[]>([
      ["EURJPY", await replayHours("EURJPY", 5000)],
      ["USDJPY", await replayHours("USDJPY", 200)],
      ["GBPUSD", await replayHours("GBPUSD", 200)],
    ]);

    const view = buildForexView({
      pair: "EURJPY",
      timeframe: "D1",
      until,
      source: "twelve_data",
      accountCurrency: "USD",
      hourly,
    });

    expect(view.calendar).toEqual([]);
    expect(view.quotes).toEqual([]);
    expect(view.datasetNotes?.length).toBeGreaterThan(0);
    const tickers = new Set(view.candles.map((candle) => `${candle.ticker} ${candle.timeframe}`));
    expect(tickers).toEqual(new Set(["EURJPY D1", "USDJPY 60m"]));
    expect(view.candles.every((candle) => Date.parse(candle.asOf) <= until.getTime())).toBe(true);
    expect(view.candles.filter((candle) => candle.ticker === "EURJPY").at(-1)?.asOf).toBe(
      until.toISOString(),
    );

    const last = view.candles.filter((candle) => candle.ticker === "EURJPY").at(-1);
    if (!last) throw new Error("test setup: no EURJPY candle");
    const priced = await engine.priceForexOperation({
      view,
      at: until.toISOString(),
      account: { currency: "USD" },
      instrument: { pair: "EURJPY", spreadPips: "1" as DecimalString },
      side: "buy",
      size: {
        kind: "fixed_risk",
        fraction: "0.02" as DecimalString,
        capital: 1_000_000 as MinorUnits,
      },
      entry: last.close,
      stop: new Decimal(last.close).minus("0.5").toFixed(3) as DecimalString,
    });
    expect(priced.ok ? "ok" : JSON.stringify(priced.error)).toBe("ok");

    const trend = forexStrategyById("fx-trend-sma-50-200");
    if (!trend) throw new Error("test setup: no trend strategy");
    const run = await engine.runForexBacktest({
      view,
      config: {
        strategy: { id: trend.id, definition: trend.definition },
        instrument: { pair: "EURJPY", spreadPips: "1" as DecimalString },
        account: { currency: "USD" },
        period: { from: last.session, to: last.session },
        initialCapital: 1_000_000 as MinorUnits,
        slippagePips: forexDefaults.slippagePips as DecimalString,
        walkForward: null,
      },
    });
    expect(run.ok ? "ok" : JSON.stringify(run.error)).toBe("ok");
    expect(run.ok && run.value.signalAtEnd?.side).toBe("buy");
  });

  it("serves hourly bars for a 60m strategy and leaves out pairs outside the route", async () => {
    const hourly = new Map<ForexPair, ForexHourlyBar[]>([
      ["EURUSD", await replayHours("EURUSD", 48)],
      ["USDJPY", await replayHours("USDJPY", 48)],
    ]);
    const view = buildForexView({
      pair: "EURUSD",
      timeframe: "60m",
      until: new Date("2026-12-02T20:00:00Z"),
      source: "oanda",
      accountCurrency: "USD",
      hourly,
    });
    expect(new Set(view.candles.map((candle) => candle.ticker))).toEqual(new Set(["EURUSD"]));
    expect(view.candles.at(-1)?.asOf).toBe("2026-12-02T20:00:00.000Z");
    expect(view.candles.every((candle) => candle.timeframe === "60m")).toBe(true);
  });
});

describe("forexDeskViews", () => {
  it("aggregates each cached series once per pair and timeframe across a multi-pair desk", async () => {
    const pairs: ForexPair[] = ["EURJPY", "GBPJPY", "USDJPY", "GBPUSD"];
    const hourly = new Map<ForexPair, ForexHourlyBar[]>(
      await Promise.all(pairs.map(async (pair) => [pair, await replayHours(pair, 300)] as const)),
    );
    const aggregate = vi.fn(barsOf);

    const views = forexDeskViews(
      { pairs, until, source: "twelve_data", accountCurrency: "USD", hourly },
      aggregate,
    );

    const calls = aggregate.mock.calls.map(([bars, timeframe]) => {
      const pair = [...hourly].find(([, series]) => series === bars)?.[0];
      return `${String(pair)}:${timeframe}`;
    });
    expect(calls.sort()).toEqual(
      ["EURJPY:D1", "GBPJPY:D1", "USDJPY:D1", "GBPUSD:D1", "USDJPY:60m"].sort(),
    );
    for (const pair of pairs) {
      expect(views.get(pair)).toEqual(
        buildForexView({
          pair,
          timeframe: "D1",
          until,
          source: "twelve_data",
          accountCurrency: "USD",
          hourly,
        }),
      );
    }
  });
});
