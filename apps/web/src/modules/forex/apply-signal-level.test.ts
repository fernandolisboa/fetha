import { describe, expect, it } from "vitest";
import type { DecimalString, ForexStrategyDefinition, MinorUnits } from "@fetha/contracts";
import { engine, type Candle, type MarketView } from "@fetha/engine";

import { applySignalLevel } from "./apply-signal-level";
import { forexCandleSlots } from "./forex-calendar";

const decimal = (value: string): DecimalString => value as DecimalString;

describe("applySignalLevel", () => {
  it("places a long's stop below the entry and its target above", () => {
    expect(applySignalLevel(decimal("1.10000"), "buy", "stop", decimal("0.00500"))).toBe("1.09500");
    expect(applySignalLevel(decimal("1.10000"), "buy", "target", decimal("0.01000"))).toBe(
      "1.11000",
    );
  });

  it("places a short's stop above the entry and its target below", () => {
    expect(applySignalLevel(decimal("1.10000"), "sell", "stop", decimal("0.00500"))).toBe(
      "1.10500",
    );
    expect(applySignalLevel(decimal("1.10000"), "sell", "target", decimal("0.01000"))).toBe(
      "1.09000",
    );
  });
});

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

function definitionFor(side: "long" | "short"): ForexStrategyDefinition {
  const entry =
    side === "long"
      ? {
          kind: "compare" as const,
          left: { kind: "price" as const, field: "close" as const },
          comparator: ">" as const,
          right: { kind: "constant" as const, value: decimal("1") },
        }
      : {
          kind: "compare" as const,
          left: { kind: "price" as const, field: "close" as const },
          comparator: "<" as const,
          right: { kind: "constant" as const, value: decimal("10") },
        };
  return {
    instrument: "fx_pair",
    name: `apply-signal-level ${side} fixture`,
    timeframe: "D1",
    [side === "long" ? "long" : "short"]: {
      entry,
      exit: [
        { kind: "stop", level: { kind: "pips", pips: decimal("50") } },
        { kind: "target", level: { kind: "pips", pips: decimal("80") } },
      ],
    },
    sizing: { kind: "fixed_risk", fraction: decimal("0.02") },
  };
}

async function runOneBarFill(side: "long" | "short") {
  const slots = forexCandleSlots(
    new Date("2026-01-05T00:00:00Z"),
    new Date("2026-01-08T00:00:00Z"),
    "D1",
  );
  const [day1, day2] = slots;
  if (!day1 || !day2) throw new Error("test setup: not enough D1 slots");
  const view: MarketView = {
    ...emptyView,
    candles: [
      candle(day1.session, day1.close, ["1.1000", "1.1000", "1.1000", "1.1000"]),
      candle(day2.session, day2.close, ["1.1000", "1.1005", "1.0998", "1.1001"]),
    ],
  };
  const run = await engine.runForexBacktest({
    view,
    config: {
      strategy: { id: "fixture", definition: definitionFor(side) },
      instrument: { pair: PAIR, spreadPips: decimal("1") },
      account: { currency: "USD" },
      period: { from: day1.session, to: day2.session },
      initialCapital: 100000 as MinorUnits,
      slippagePips: decimal("0.5"),
      walkForward: null,
    },
  });
  if (!run.ok) throw new Error("test setup: run failed");
  const operation = run.value.operations[0];
  if (!operation) throw new Error("test setup: no operation opened");
  return operation;
}

describe("applySignalLevel, conformance against the engine's own fills", () => {
  it("matches the engine's resolved stop and target for a long", async () => {
    const operation = await runOneBarFill("long");
    const pipsToDistance = (pips: string) => (Number(pips) * 0.0001).toFixed(5) as DecimalString;
    expect(applySignalLevel(operation.entryReference, "buy", "stop", pipsToDistance("50"))).toBe(
      operation.stop,
    );
    expect(operation.target).not.toBeNull();
    if (operation.target === null) return;
    expect(applySignalLevel(operation.entryReference, "buy", "target", pipsToDistance("80"))).toBe(
      operation.target,
    );
  });

  it("matches the engine's resolved stop and target for a short", async () => {
    const operation = await runOneBarFill("short");
    const pipsToDistance = (pips: string) => (Number(pips) * 0.0001).toFixed(5) as DecimalString;
    expect(applySignalLevel(operation.entryReference, "sell", "stop", pipsToDistance("50"))).toBe(
      operation.stop,
    );
    expect(operation.target).not.toBeNull();
    if (operation.target === null) return;
    expect(applySignalLevel(operation.entryReference, "sell", "target", pipsToDistance("80"))).toBe(
      operation.target,
    );
  });
});
