import { describe, expect, it } from "vitest";
import type {
  Condition,
  IndicatorSpec,
  LegTemplate,
  StrategyDefinition,
  Structure,
} from "@fetha/contracts";
import {
  ENGINE_VERSION,
  type Candle,
  type CorporateActionFactor,
  type DividendYieldPoint,
  type EvaluateStrategyInput,
  type ImpliedVolatilityIndexPoint,
  type MacroPoint,
  type MarketView,
  type Operation,
  type OptionDayPrice,
  type OptionSeries,
  type Signal,
  type StrategyVersion,
  type TradingSession,
} from "../api";
import { centavos, decimalString, quantity } from "../test/support";
import { dataWindow } from "./data-window";
import { createStrategyEvaluator, evaluateStrategy } from "./evaluate-strategy";
import { priceLegsAt } from "./price-operation";

const emptyView: MarketView = {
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

const sessionAt = (index: number): string => {
  const d = new Date(Date.UTC(2024, 0, 1 + index));
  return d.toISOString().slice(0, 10);
};

const dailyCandle = (ticker: string, index: number, close: string): Candle => {
  const session = sessionAt(index);
  return {
    ticker,
    timeframe: "D1",
    session,
    asOf: `${session}T21:00:00.000Z`,
    open: decimalString(close),
    high: decimalString(close),
    low: decimalString(close),
    close: decimalString(close),
    tradedQuantity: 1000,
  };
};

const calendarSessions = (count: number): TradingSession[] =>
  Array.from({ length: count }, (_, i) => {
    const session = sessionAt(i);
    return { date: session, open: `${session}T13:00:00.000Z`, close: `${session}T21:00:00.000Z` };
  });

const callSeries = (
  ticker: string,
  strike: string,
  expiry: string,
  asOf: string,
): OptionSeries => ({
  ticker,
  underlying: "PETR4",
  right: "call",
  strike: decimalString(strike),
  expiry,
  style: "european",
  asOf,
});

const optionClose = (ticker: string, session: string, close: string): OptionDayPrice => ({
  ticker,
  session,
  asOf: `${session}T21:00:00.000Z`,
  average: null,
  close: decimalString(close),
  trades: 1,
  tradedQuantity: 10,
});

const alwaysTrue: Condition = {
  kind: "compare",
  left: { kind: "price", field: "close" },
  comparator: ">",
  right: { kind: "constant", value: decimalString("0") },
};

const stockStructure: Structure = {
  id: "stock",
  name: "Stock",
  expiry: "shared",
  legs: [{ role: "stock", side: "buy", ratio: 1 }] as LegTemplate[],
};

const definition = (
  overrides: Partial<StrategyDefinition> & Pick<StrategyDefinition, "entry">,
): StrategyDefinition => ({
  name: "test",
  timeframe: "D1",
  structureId: "stock",
  strikes: [],
  sizing: { kind: "fixed_fractional", fraction: decimalString("0.5") },
  exit: [],
  adjustments: [],
  ...overrides,
});

const strategyVersion = (
  def: StrategyDefinition,
  structure: Structure = stockStructure,
): StrategyVersion => ({
  id: "v1",
  definition: def,
  structure,
});

const riskProfile = {
  declaredCapital: centavos(100_000_00),
  limits: {
    maxLossPerOperation: decimalString("1"),
    maxExposurePerOperation: decimalString("1"),
    maxOpenOperations: 5,
    maxPremiumBought: decimalString("1"),
  },
};

const closeAboveSma = (length: number): Condition => ({
  kind: "compare",
  left: { kind: "price", field: "close" },
  comparator: ">",
  right: { kind: "indicator", indicator: { kind: "sma", length } },
});

describe("evaluateStrategy — stock-only strategies", () => {
  it("fires an entry signal when close > sma(3) holds at the latest close", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      riskProfile: {
        declaredCapital: centavos(100_000_00),
        limits: {
          maxLossPerOperation: decimalString("1"),
          maxExposurePerOperation: decimalString("1"),
          maxOpenOperations: 5,
          maxPremiumBought: decimalString("1"),
        },
      },
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations).toEqual([
      {
        ticker: "PETR4",
        at: "2024-01-04T21:00:00.000Z",
        session: "2024-01-04",
        outcome: "signal",
        reason: "signal",
      },
    ]);
    expect(result.value.signals).toHaveLength(1);
    const signal = result.value.signals[0] as Extract<Signal, { kind: "entry" }>;
    expect(signal.kind).toBe("entry");
    expect(signal.indicators).toEqual([
      { indicator: { kind: "sma", length: 3 }, value: decimalString("11.00") },
    ]);
    // budget = 0.5 * 100_000_00 = 5_000_000 centavos; price 13.00 -> 1300 centavos; units = floor(5_000_000/1300) = 3846
    expect(signal.proposal.legs).toEqual([
      { role: "stock", side: "buy", ticker: "PETR4", quantity: quantity(3846) },
    ]);
    expect(signal.proposal.pricing.maxLoss).toBe(centavos(13_00 * 3846));
    expect(signal.proposal.pricing.maxGain).toBe("unbounded");
  });

  it("matches the published Wilder RSI(14) reference series for an rsi < 71 entry", () => {
    const closes = [
      44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61,
      46.28, 46.28,
    ].map((n) => n.toFixed(2));
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const entry: Condition = {
      kind: "compare",
      left: { kind: "indicator", indicator: { kind: "rsi", length: 14 } },
      comparator: "<",
      right: { kind: "constant", value: decimalString("71") },
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry })),
      instruments: ["PETR4"],
      at: `${sessionAt(14)}T21:00:00.000Z`,
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    const signal = result.value.signals[0] as Extract<Signal, { kind: "entry" }>;
    expect(signal.indicators).toEqual([
      { indicator: { kind: "rsi", length: 14 }, value: decimalString("70.464135") },
    ]);
  });

  it("evaluates an and/or/not condition tree", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const entry: Condition = {
      kind: "and",
      conditions: [
        closeAboveSma(3),
        {
          kind: "not",
          condition: {
            kind: "or",
            conditions: [
              {
                kind: "compare",
                left: { kind: "price", field: "close" },
                comparator: "<",
                right: { kind: "constant", value: decimalString("0") },
              },
              {
                kind: "compare",
                left: { kind: "price", field: "tradedQuantity" },
                comparator: "<",
                right: { kind: "constant", value: decimalString("500") },
              },
            ],
          },
        },
      ],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
  });

  it("records conditions_not_met when the entry condition does not hold", () => {
    const closes = ["10.00", "10.00", "10.00", "9.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations).toEqual([
      {
        ticker: "PETR4",
        at: "2024-01-04T21:00:00.000Z",
        session: "2024-01-04",
        outcome: "conditions_not_met",
        reason: "conditions_not_met",
      },
    ]);
    expect(result.value.signals).toEqual([]);
  });

  it("records insufficient_data when the indicator has not warmed up", () => {
    const closes = ["10.00", "11.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(20) })),
      instruments: ["PETR4"],
      at: "2024-01-02T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("insufficient_data");
    expect(result.value.evaluations[0]?.reason).toBe("entry_condition_warmup");
    expect(result.value.signals).toEqual([]);
  });

  const stockOperation = (id: string): Operation => ({
    id,
    underlying: "PETR4",
    legs: [
      {
        role: "stock",
        side: "buy",
        ticker: "PETR4",
        quantity: quantity(100),
        entryPrice: decimalString("10.00"),
      },
    ],
    expiry: null,
    openedAt: "2024-01-01",
    strategyVersionId: "v1",
    rolledFrom: null,
  });

  it("fires an exit signal when the profit target is reached", () => {
    const closes = ["10.00", "10.00", "10.00", "16.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    expect(result.value.signals).toEqual([
      {
        kind: "exit",
        strategyVersionId: "v1",
        ticker: "PETR4",
        timeframe: "D1",
        at: "2024-01-04T21:00:00.000Z",
        session: "2024-01-04",
        indicators: [],
        operationId: "op-1",
        rule: { kind: "profit_target", fractionOfPremium: decimalString("0.5") },
      },
    ]);
  });

  it("fires an exit signal when the stop loss is reached", () => {
    const closes = ["10.00", "10.00", "10.00", "5.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "stop_loss", multipleOfMaxLoss: decimalString("0.3") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    expect(result.value.signals[0]).toMatchObject({ kind: "exit", operationId: "op-1" });
  });

  it("does not fire an exit signal when neither exit rule threshold is reached", () => {
    const closes = ["10.00", "10.00", "10.00", "10.50"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [
            { kind: "profit_target", fractionOfPremium: decimalString("0.5") },
            { kind: "stop_loss", multipleOfMaxLoss: decimalString("0.5") },
          ],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("conditions_not_met");
    expect(result.value.evaluations[0]?.reason).toBe("conditions_not_met");
    expect(result.value.signals).toEqual([]);
  });

  it("scales the close (not the quantity) by a 2:1 split factor, so a true +R$200 gain fires a 5% profit_target", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [dailyCandle("PETR4", 3, "16.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T13:00:00.000Z",
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
    };
    const preSplitOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("30.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.05") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [preSplitOperation],
    };
    // Each pre-split share became 2 post-split shares: 100 old shares are worth what 200 shares
    // at the post-split close represent, i.e. close / factor = 16.00 / 0.5 = 32.00 per old share.
    // True pnl = 100 * (32.00 - 30.00) = +R$200, well past a 5% target on a R$3000 premium base.
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    expect(result.value.signals[0]).toMatchObject({ kind: "exit", operationId: "op-1" });
  });

  it("scales the close (not the quantity) by a 10:1 reverse split factor, so a true −R$100 loss does not fire a 10% stop_loss", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [dailyCandle("PETR4", 3, "29.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T13:00:00.000Z",
          factor: decimalString("10"),
        } satisfies CorporateActionFactor,
      ],
    };
    const preSplitOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(1000),
          entryPrice: decimalString("3.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "stop_loss", multipleOfMaxLoss: decimalString("0.1") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [preSplitOperation],
    };
    // Every 10 pre-split shares became 1 post-split share: close / factor = 29.00 / 10 = 2.90 per
    // old share. True pnl = 1000 * (2.90 - 3.00) = -R$100, short of a 10% stop on a R$3000 base.
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("conditions_not_met");
    expect(result.value.evaluations[0]?.reason).toBe("conditions_not_met");
    expect(result.value.signals).toEqual([]);
  });

  it("does not enter when an open operation already exists for the instrument", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // No exit rules on the definition, so exit is never evaluated: conditions_not_met.
    expect(result.value.evaluations[0]?.outcome).toBe("conditions_not_met");
    expect(result.value.evaluations[0]?.reason).toBe("conditions_not_met");
    expect(result.value.signals).toEqual([]);
  });

  it("records no_series_match for a structure with option legs when no listed series matches", () => {
    const optionStructure: Structure = {
      id: "covered_call",
      name: "Covered call",
      expiry: "shared",
      legs: [
        { role: "stock", side: "buy", ratio: 1 },
        { role: "call", side: "sell", ratio: 1, strikeRank: 1 },
      ] as LegTemplate[],
    };
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00")],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "moneyness", percent: decimalString("0.05") }],
          expiry: { kind: "business_days", min: 1, max: 20 },
        }),
        optionStructure,
      ),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("no_series_match");
    expect(result.value.evaluations[0]?.reason).toBe("no_series_match");
    expect(result.value.signals).toEqual([]);
  });

  it("rejects a stock-only definition with strikes as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          strikes: [{ kind: "moneyness", percent: decimalString("0") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "strategy.definition.strikes",
      message: "a stock-only structure cannot select strikes",
    });
  });

  it("rejects mismatched structureId as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3), structureId: "other" })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "strategy.definition.structureId",
      message: "definition.structureId must match structure.id",
    });
  });

  it("rejects since >= at as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      since: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "since",
      message: "since must be strictly before at",
    });
  });

  it("rejects an open operation whose underlying is not among the instruments", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["VALE3"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[0].underlying",
      message: "an open operation's underlying must be among the batch's instruments",
    });
  });

  it("evaluates at every close in (since, at] on catch-up", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00", "14.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      since: "2024-01-03T21:00:00.000Z",
      at: "2024-01-05T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations.map((e) => e.at)).toEqual([
      "2024-01-04T21:00:00.000Z",
      "2024-01-05T21:00:00.000Z",
    ]);
  });

  it("records one insufficient_data evaluation per instrument when there are no candles for it", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations).toEqual([
      {
        ticker: "PETR4",
        at: "2024-01-04T21:00:00.000Z",
        session: "2024-01-04",
        outcome: "insufficient_data",
        reason: "no_candles",
      },
    ]);
    expect(result.value.signals).toEqual([]);
  });

  it("resolves the record's session from the calendar rather than slicing at's own date", () => {
    const view: MarketView = {
      ...emptyView,
      calendar: [
        { date: "2024-01-04", open: "2024-01-05T00:30:00.000Z", close: "2024-01-05T03:00:00.000Z" },
      ],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-05T01:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.session).toBe("2024-01-04");
  });

  it("falls back to slicing at's own date when the view carries no calendar row", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-05T01:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.session).toBe("2024-01-05");
  });

  it("records insufficient_data when no candle falls in (since, at], distinct from no candles at all", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [dailyCandle("PETR4", 0, "10.00")],
    };
    const since = "2024-01-01T21:00:00.000Z";
    const at = "2024-01-01T21:00:00.001Z";
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      since,
      at,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations).toEqual([
      {
        ticker: "PETR4",
        at,
        session: "2024-01-01",
        outcome: "insufficient_data",
        reason: "no_candles_in_catch_up_window",
      },
    ]);
    expect(result.value.signals).toEqual([]);
  });

  it("validates the whole view for duplicates even when instruments is empty", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [dailyCandle("PETR4", 0, "10.00"), dailyCandle("PETR4", 0, "11.00")],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: [],
      at: "2024-01-01T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("rejects a stock-only definition with an expiry selection as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(
        definition({ entry: closeAboveSma(3), expiry: { kind: "business_days", min: 5, max: 10 } }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "strategy.definition.expiry",
      message: "a stock-only structure has no expiry to select",
    });
  });

  it("rejects a stock-only definition with a days_before_expiry exit rule as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "days_before_expiry", businessDays: 3 }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "strategy.definition.exit",
      message: "days_before_expiry is meaningless for a stock-only structure",
    });
  });

  it("rejects a stock-only definition with a roll adjustment as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 3 },
              expiry: { kind: "business_days", min: 5, max: 10 },
              strikes: [{ kind: "moneyness", percent: decimalString("0") }],
            },
          ],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "strategy.definition.adjustments",
      message: "roll is meaningless for a stock-only structure",
    });
  });

  const optionStructure: Structure = {
    id: "covered_call",
    name: "Covered call",
    expiry: "shared",
    legs: [
      { role: "stock", side: "buy", ratio: 1 },
      { role: "call", side: "sell", ratio: 1, strikeRank: 1 },
    ] as LegTemplate[],
  };

  it("rejects a structure with option legs and no expiry selection as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          structureId: "covered_call",
          strikes: [{ kind: "moneyness", percent: decimalString("0") }],
        }),
        optionStructure,
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "strategy.definition.expiry",
      message: "a structure with option legs requires an expiry selection",
    });
  });

  it("rejects a structure with option legs whose strikes.length does not match distinct ranks", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          structureId: "covered_call",
          strikes: [],
          expiry: { kind: "business_days", min: 5, max: 10 },
        }),
        optionStructure,
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "strategy.definition.strikes",
      message: "strikes.length must equal the number of distinct strike ranks",
    });
  });

  it("rejects a roll rule whose own strikes.length does not match distinct ranks (#383)", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          structureId: "covered_call",
          strikes: [{ kind: "moneyness", percent: decimalString("0") }],
          expiry: { kind: "business_days", min: 5, max: 10 },
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 3 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [],
            },
          ],
        }),
        optionStructure,
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "strategy.definition.adjustments[0].strikes",
      message: "a roll rule's strikes.length must equal the number of distinct strike ranks",
    });
  });

  it("rejects an open operation whose option leg's listed expiry does not match the operation's own expiry", () => {
    const optionOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C40",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries("PETR4C40", "40.00", "2024-01-19", "2024-01-01T21:00:00.000Z")],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [optionOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[0].legs[0]",
      message: "an option leg's listed expiry does not match the operation's expiry",
    });
  });

  // `validateOpenOperations` used to be a hand-rolled copy of
  // `validateOperationCoherence` that skipped `series.underlying`, `series.right` and
  // `openedAt <= at`, so `evaluateStrategy` accepted an operation `markToMarket` would
  // reject. It now delegates to `validateOperationCoherence` and rejects the same three
  // shapes markToMarket already does.
  it("rejects an open operation whose option leg's listed underlying does not match the operation's underlying", () => {
    const optionOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "VALE3C40",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: "2024-01-19",
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [
        {
          ...callSeries("VALE3C40", "40.00", "2024-01-19", "2024-01-01T21:00:00.000Z"),
          underlying: "VALE3",
        },
      ],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [optionOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[0].legs[0]",
      message: "an option leg's listed underlying does not match the operation's underlying",
    });
  });

  it("rejects an open operation whose option leg's role does not match its listed series' right", () => {
    const optionOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "put",
          side: "sell",
          ticker: "PETR4C40",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: "2024-01-19",
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries("PETR4C40", "40.00", "2024-01-19", "2024-01-01T21:00:00.000Z")],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [optionOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[0].legs[0]",
      message: "an option leg's role does not match its listed series' right",
    });
  });

  it("rejects an open operation opened after the instant it is evaluated at", () => {
    const stockOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: null,
      openedAt: sessionAt(10),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(12),
      candles: [dailyCandle("PETR4", 3, "10.00")],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: `${sessionAt(3)}T21:00:00.000Z`,
      openOperations: [stockOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[0].openedAt",
      message: "an operation cannot be opened after the instant it is valued at",
    });
  });

  it("rejects a stock-only open operation that carries an expiry as invalid_input", () => {
    const badOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [badOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[0].expiry",
      message: "a stock-only operation must not have an expiry",
    });
  });

  it("propagates a duplicate-candle error from the per-ticker candle series as invalid_input", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [dailyCandle("PETR4", 0, "10.00"), dailyCandle("PETR4", 0, "11.00")],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("fires an exit signal for a short stock operation on a profit target", () => {
    const closes = ["10.00", "10.00", "10.00", "4.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const shortOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "sell",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [shortOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
  });

  it("fires an exit signal when a condition-based exit rule holds", () => {
    const closes = ["10.00", "10.00", "10.00", "9.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const exitCondition: Condition = {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: "<",
      right: { kind: "indicator", indicator: { kind: "sma", length: 3 } },
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "condition", condition: exitCondition }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    const signal = result.value.signals[0] as Extract<Signal, { kind: "exit" }>;
    expect(signal.indicators).toEqual([
      { indicator: { kind: "sma", length: 3 }, value: decimalString("9.67") },
    ]);
  });

  it("records insufficient_data on exit when the condition-based rule cannot be evaluated yet", () => {
    const closes = ["10.00", "11.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const exitCondition: Condition = {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: "<",
      right: { kind: "indicator", indicator: { kind: "sma", length: 20 } },
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "condition", condition: exitCondition }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-02T21:00:00.000Z",
      openOperations: [stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("insufficient_data");
    expect(result.value.evaluations[0]?.reason).toBe("exit_rule_unknown");
  });

  it("rejects a duplicate ticker in instruments as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4", "PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "instruments",
      message: "duplicate instrument PETR4",
    });
  });

  it("rejects a duplicate operation id as invalid_input", () => {
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [stockOperation("op-1"), stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations",
      message: "duplicate operation id op-1",
    });
  });

  it("rejects an open operation whose stock leg ticker does not match its underlying", () => {
    const mismatched: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "VALE3",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [mismatched],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[0].legs[0].ticker",
      message: "a stock leg's ticker must match the operation's underlying",
    });
  });

  it("rejects duplicate corporate-action factors across the whole view as invalid_input", () => {
    const factor = {
      ticker: "PETR4",
      exDate: "2024-01-02",
      asOf: "2024-01-02T13:00:00.000Z",
      factor: decimalString("0.5"),
    };
    const input: EvaluateStrategyInput = {
      view: { ...emptyView, corporateActions: [factor, factor] },
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error).toMatchObject({ path: "view.corporateActions" });
  });

  // validateBatchInvariants now delegates to validateViewIntegrity, which
  // it never called before — this is a genuinely new check, not a message-only rename.
  it("rejects a duplicate (ticker, asOf) pair in optionPrices as invalid_input", () => {
    const dayPrice = {
      ticker: "PETR4C40",
      session: "2024-01-02",
      asOf: "2024-01-02T21:00:00.000Z",
      average: decimalString("1.00"),
      close: decimalString("1.00"),
      trades: 1,
      tradedQuantity: 10,
    };
    const input: EvaluateStrategyInput = {
      view: { ...emptyView, optionPrices: [dayPrice, dayPrice] },
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "view.optionPrices" });
  });

  it("rejects a duplicate (series, asOf) pair in macro as invalid_input", () => {
    const point = {
      series: "cdi" as const,
      date: "2024-01-02",
      asOf: "2024-01-02T21:00:00.000Z",
      annualRate: decimalString("0.10"),
    };
    const input: EvaluateStrategyInput = {
      view: { ...emptyView, macro: [point, point] },
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "view.macro" });
  });

  it("rejects a duplicate (underlying, asOf) pair in dividendYields as invalid_input", () => {
    const point = {
      underlying: "PETR4",
      asOf: "2024-01-02T21:00:00.000Z",
      annualYield: decimalString("0.05"),
    };
    const input: EvaluateStrategyInput = {
      view: { ...emptyView, dividendYields: [point, point] },
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "view.dividendYields" });
  });

  it("rejects a macro annualRate of -100% or below as invalid_input, at the macro row's own path", () => {
    const point: MacroPoint = {
      series: "cdi",
      date: "2024-01-02",
      asOf: "2024-01-02T21:00:00.000Z",
      annualRate: decimalString("-1"),
    };
    const input: EvaluateStrategyInput = {
      view: { ...emptyView, macro: [point] },
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "view.macro[0].annualRate",
      message: "an annual rate of -100% or below makes ln(1 + rate) undefined",
    });
  });

  it("rejects a dividend annualYield of -100% or below as invalid_input, at the row's own path", () => {
    const point: DividendYieldPoint = {
      underlying: "PETR4",
      asOf: "2024-01-02T21:00:00.000Z",
      annualYield: decimalString("-1.50"),
    };
    const input: EvaluateStrategyInput = {
      view: { ...emptyView, dividendYields: [point] },
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "view.dividendYields[0].annualYield",
      message: "an annual yield of -100% or below makes ln(1 + yield) undefined",
    });
  });

  it("rejects a candle with a non-positive close, at its true index in view.candles", () => {
    const badView: MarketView = {
      ...emptyView,
      candles: [{ ...dailyCandle("PETR4", 0, "10.00"), close: decimalString("0.00") }],
    };
    const input: EvaluateStrategyInput = {
      view: badView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "view.candles[0].close" });
  });

  it("rejects a non-positive candle for a ticker outside instruments, not just referenced ones", () => {
    const badView: MarketView = {
      ...emptyView,
      candles: [
        dailyCandle("PETR4", 0, "10.00"),
        { ...dailyCandle("VALE3", 0, "10.00"), close: decimalString("0.00") },
      ],
    };
    const input: EvaluateStrategyInput = {
      view: badView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "view.candles[1].close" });
  });

  it("rejects a corporate-action factor with a non-positive value, at its true index in view.corporateActions", () => {
    const badView: MarketView = {
      ...emptyView,
      candles: [dailyCandle("PETR4", 0, "10.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-01",
          asOf: "2024-01-01T13:00:00.000Z",
          factor: decimalString("1"),
        } satisfies CorporateActionFactor,
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.00"),
        } satisfies CorporateActionFactor,
      ],
    };
    const input: EvaluateStrategyInput = {
      view: badView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({
      code: "invalid_input",
      path: "view.corporateActions[1].factor",
    });
  });

  it("rejects a non-positive corporate-action factor for a ticker outside instruments, not just referenced ones", () => {
    const badView: MarketView = {
      ...emptyView,
      candles: [dailyCandle("PETR4", 0, "10.00")],
      corporateActions: [
        {
          ticker: "VALE3",
          exDate: "2024-01-01",
          asOf: "2024-01-01T13:00:00.000Z",
          factor: decimalString("0.00"),
        } satisfies CorporateActionFactor,
      ],
    };
    const input: EvaluateStrategyInput = {
      view: badView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({
      code: "invalid_input",
      path: "view.corporateActions[0].factor",
    });
  });

  it("gates entry only from the session an open operation was actually opened at (openedAt catch-up)", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00", "14.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const lateOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-05",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.01") }],
        }),
      ),
      instruments: ["PETR4"],
      since: "2024-01-03T21:00:00.000Z",
      at: "2024-01-05T21:00:00.000Z",
      openOperations: [lateOperation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Before openedAt (2024-01-04), the operation is invisible: entry is evaluated normally
    // and fires. From openedAt on (2024-01-05), entry is gated and only the exit rule runs.
    expect(result.value.evaluations.map((e) => e.outcome)).toEqual(["signal", "signal"]);
    expect(result.value.signals.map((s) => ({ kind: s.kind, at: s.at }))).toEqual([
      { kind: "entry", at: "2024-01-04T21:00:00.000Z" },
      { kind: "exit", at: "2024-01-05T21:00:00.000Z" },
    ]);
    const exitSignal = result.value.signals[1] as Extract<Signal, { kind: "exit" }>;
    expect(exitSignal.session >= lateOperation.openedAt).toBe(true);
  });

  it("does not count a portfolio operation opened after the instant toward maxOpenOperations", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const futureOperation: Operation = {
      id: "future-op",
      underlying: "VALE3",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "VALE3",
          quantity: quantity(1),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-05",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4", "VALE3"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [futureOperation],
      riskProfile: { ...riskProfile, limits: { ...riskProfile.limits, maxOpenOperations: 1 } },
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const entrySignal = result.value.signals.find((s) => s.ticker === "PETR4");
    expect(entrySignal?.kind).toBe("entry");
    if (entrySignal?.kind !== "entry") return;
    expect(entrySignal.proposal.pricing.limitBreaches).toEqual([]);
    expect(entrySignal.proposal.pricing.notes.some((n) => n.code === "limit_breach_warned")).toBe(
      false,
    );
  });

  it("tries exit rules in definition order and stops at the first that fires", () => {
    const closes = ["10.00", "10.00", "10.00", "10.50"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const alwaysTrue: Condition = {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimalString("0") },
    };
    const alsoAlwaysTrue: Condition = {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimalString("-1") },
    };
    const firstRule: Extract<ReturnType<typeof definition>["exit"][number], { kind: "condition" }> =
      { kind: "condition", condition: alwaysTrue };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [firstRule, { kind: "condition", condition: alsoAlwaysTrue }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [stockOperation("op-1")],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.signals).toHaveLength(1);
    const signal = result.value.signals[0] as Extract<Signal, { kind: "exit" }>;
    expect(signal.rule).toEqual(firstRule);
  });

  it.each([
    {
      rule: { kind: "profit_target", fractionOfPremium: decimalString("0.5") },
      reason: "profit_target_zero_base",
    },
    {
      rule: { kind: "stop_loss", multipleOfMaxLoss: decimalString("0.5") },
      reason: "stop_loss_zero_base",
    },
  ] as const)(
    "does not fire a $rule.kind exit rule whose base is zero, and records why",
    ({ rule, reason }) => {
      const closes = ["10.00", "10.00", "10.00", "10.50"];
      const view: MarketView = {
        ...emptyView,
        candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
      };
      const deltaNeutralOperation: Operation = {
        id: "op-1",
        underlying: "PETR4",
        legs: [
          {
            role: "stock",
            side: "buy",
            ticker: "PETR4",
            quantity: quantity(100),
            entryPrice: decimalString("10.00"),
          },
          {
            role: "stock",
            side: "sell",
            ticker: "PETR4",
            quantity: quantity(100),
            entryPrice: decimalString("10.00"),
          },
        ],
        expiry: null,
        openedAt: "2024-01-01",
        strategyVersionId: "v1",
        rolledFrom: null,
      };
      const input: EvaluateStrategyInput = {
        view,
        strategy: strategyVersion(
          definition({
            entry: closeAboveSma(3),
            exit: [rule],
          }),
        ),
        instruments: ["PETR4"],
        at: "2024-01-04T21:00:00.000Z",
        openOperations: [deltaNeutralOperation],
      };
      const result = evaluateStrategy(input);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.signals).toEqual([]);
      expect(result.value.evaluations[0]).toEqual({
        ticker: "PETR4",
        at: "2024-01-04T21:00:00.000Z",
        session: "2024-01-04",
        outcome: "conditions_not_met",
        reason,
      });
    },
  );

  it("prefers exit_rule_unknown over a zero-base reason when one active operation's bases are unresolvable and another's rule hits a zero base", () => {
    const closes = ["10.00", "10.00", "10.00", "10.50"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const unresolvableOptionOperation: Operation = {
      id: "op-unknown",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C40",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const deltaNeutralOperation: Operation = {
      id: "op-zero-base",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "stock",
          side: "sell",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [unresolvableOptionOperation, deltaNeutralOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.signals).toEqual([]);
    expect(result.value.evaluations[0]).toEqual({
      ticker: "PETR4",
      at: "2024-01-04T21:00:00.000Z",
      session: "2024-01-04",
      outcome: "insufficient_data",
      reason: "exit_rule_unknown",
    });
  });

  it("fires stop_loss on a short stock operation using |netPremium| as the max-loss base (unbounded max loss)", () => {
    const closes = ["10.00", "10.00", "10.00", "14.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const shortOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "sell",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "stop_loss", multipleOfMaxLoss: decimalString("0.3") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [shortOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
  });

  it("does not fire stop_loss on a short stock operation when the loss stays under the threshold", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const shortOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "sell",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "stop_loss", multipleOfMaxLoss: decimalString("0.5") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [shortOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("conditions_not_met");
    expect(result.value.evaluations[0]?.reason).toBe("conditions_not_met");
    expect(result.value.signals).toEqual([]);
  });

  it("uses net premium, not gross cost, as the profit_target base on a buy-2/sell-1 structure", () => {
    // buy 100 @ 10.00 + sell 50 @ 8.00: net premium (debit) is 600 reais, gross cost 1400 reais.
    // At close 20.00, pnl is 400 reais: above the net-premium target (0.5 * 600 = 300) but
    // below what the gross-cost target would have required (0.5 * 1400 = 700).
    const closes = ["10.00", "10.00", "10.00", "20.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const structure: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "stock",
          side: "sell",
          ticker: "PETR4",
          quantity: quantity(50),
          entryPrice: decimalString("8.00"),
        },
      ],
      expiry: null,
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [structure],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
  });

  it("sizes and sends an entry signal under fixed_risk sizing with real candles", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          sizing: { kind: "fixed_risk", fraction: decimalString("0.01") },
        }),
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    const signal = result.value.signals[0] as Extract<Signal, { kind: "entry" }>;
    // budget = 0.01 * 100_000_00 = 100_000 centavos; price 13.00 -> 1300 centavos/unit;
    // units = floor(100_000 / 1300) = 76
    expect(signal.proposal.legs).toEqual([
      { role: "stock", side: "buy", ticker: "PETR4", quantity: quantity(76) },
    ]);
  });

  it("is unsizeable under fixed_risk when the structure has a short stock leg, through evaluateStrategy end to end", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const shortStructure: Structure = {
      id: "stock",
      name: "Stock",
      expiry: "shared",
      legs: [{ role: "stock", side: "sell", ratio: 1 }] as LegTemplate[],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        definition({
          entry: closeAboveSma(3),
          sizing: { kind: "fixed_risk", fraction: decimalString("0.01") },
        }),
        shortStructure,
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]).toEqual({
      ticker: "PETR4",
      at: "2024-01-04T21:00:00.000Z",
      session: "2024-01-04",
      outcome: "unsizeable",
      reason: "unbounded_max_loss",
    });
    expect(result.value.signals).toEqual([]);
  });

  it("is unsizeable(no_declared_capital) for a stock entry with no risk profile", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]).toEqual({
      ticker: "PETR4",
      at: "2024-01-04T21:00:00.000Z",
      session: "2024-01-04",
      outcome: "unsizeable",
      reason: "no_declared_capital",
    });
    expect(result.value.signals).toEqual([]);
  });

  it("rolls an exit-rule base's own option_strike_derived_across_corporate_action note up into evaluateStrategy's own notes (#269)", () => {
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [dailyCandle("PETR4", 3, "16.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-04",
          asOf: "2024-01-04T13:00:00.000Z",
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [callSeries("PETR4C40", "40.00", "2024-02-01", "2024-01-01T21:00:00.000Z")],
    };
    const optionOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C40",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [optionOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notes).toContainEqual(
      expect.objectContaining({ code: "option_strike_derived_across_corporate_action" }),
    );
  });

  it("rolls an exit-rule base's own option_strike_unadjusted_across_corporate_action note up into evaluateStrategy's own notes (#269)", () => {
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [dailyCandle("PETR4", 3, "16.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T13:00:00.000Z",
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [callSeries("PETR4C40", "40.00", "2024-02-01", "2024-01-01T21:00:00.000Z")],
    };
    const optionOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C40",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [optionOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notes).toContainEqual(
      expect.objectContaining({ code: "option_strike_unadjusted_across_corporate_action" }),
    );
  });
});

describe("evaluateStrategy — option structures (#23)", () => {
  const petr4Quote = (at: string) => ({
    ticker: "PETR4" as const,
    asOf: at,
    last: decimalString("30.00"),
    bid: null,
    ask: null,
  });

  const coveredCall: Structure = {
    id: "covered_call",
    name: "Covered call",
    expiry: "shared",
    legs: [
      { role: "stock", side: "buy", ratio: 100 },
      { role: "call", side: "sell", ratio: 1, strikeRank: 1 },
    ] as LegTemplate[],
  };

  const bullCallSpread: Structure = {
    id: "bull_call_spread",
    name: "Trava de alta",
    expiry: "shared",
    legs: [
      { role: "call", side: "buy", ratio: 1, strikeRank: 1 },
      { role: "call", side: "sell", ratio: 1, strikeRank: 2 },
    ] as LegTemplate[],
  };

  const optionDef = (
    overrides: Partial<StrategyDefinition> & Pick<StrategyDefinition, "entry" | "structureId">,
  ): StrategyDefinition => ({
    name: "test",
    timeframe: "D1",
    strikes: [],
    sizing: { kind: "fixed_fractional", fraction: decimalString("0.5") },
    exit: [],
    adjustments: [],
    expiry: { kind: "business_days", min: 1, max: 20 },
    ...overrides,
  });

  it("fires an entry signal for a covered call when a listed call series is visible", () => {
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [
        callSeries("PETR4C33", "33.00", sessionAt(15), `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C33", sessionAt(0), "2.00")],
      quotes: [petr4Quote(`${sessionAt(0)}T21:00:00.000Z`)],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("33.00") }],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    expect(result.value.evaluations[0]?.reason).toBe("signal");
    expect(result.value.signals).toHaveLength(1);
    const signal = result.value.signals[0] as Extract<Signal, { kind: "entry" }>;
    expect(signal.proposal.legs.map((l) => l.role)).toEqual(["stock", "call"]);
    expect(signal.proposal.legs[1]?.ticker).toBe("PETR4C33");
    expect(signal.proposal.pricing.legs[1]?.leg.side).toBe("sell");
  });

  it("rolls an entry proposal's own option_strike_derived_across_corporate_action note up into evaluateStrategy's own notes (#269)", () => {
    const closes = ["10.00", "10.00", "10.00", "13.00"];
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(3),
          asOf: `${sessionAt(3)}T13:00:00.000Z`,
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [
        callSeries("PETR4C11", "11.00", sessionAt(15), `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(0), "1.00")],
      quotes: [petr4Quote(`${sessionAt(0)}T21:00:00.000Z`)],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: closeAboveSma(3),
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.signals[0]?.kind).toBe("entry");
    expect(result.value.notes).toContainEqual(
      expect.objectContaining({ code: "option_strike_derived_across_corporate_action" }),
    );
  });

  it("records unsizeable(unaffordable_budget) for an option entry when the budget cannot afford one unit (#59)", () => {
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [
        callSeries("PETR4C33", "33.00", sessionAt(15), `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C33", sessionAt(0), "2.00")],
      quotes: [petr4Quote(`${sessionAt(0)}T21:00:00.000Z`)],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("33.00") }],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
      riskProfile: {
        declaredCapital: centavos(100_00),
        limits: riskProfile.limits,
      },
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]).toEqual({
      ticker: "PETR4",
      at: "2024-01-01T21:00:00.000Z",
      session: "2024-01-01",
      outcome: "unsizeable",
      reason: "unaffordable_budget",
    });
    expect(result.value.signals).toEqual([]);
  });

  it("records unsizeable(zero_units) for an option entry whose per-unit sizing base is genuinely zero (#59)", () => {
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [
        callSeries("PETR4C33", "33.00", sessionAt(15), `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C33", sessionAt(0), "0.00")],
      quotes: [petr4Quote(`${sessionAt(0)}T21:00:00.000Z`)],
    };
    const zeroPremiumCall: Structure = {
      id: "long-call",
      name: "Long call",
      expiry: "shared",
      legs: [{ role: "call", side: "buy", ratio: 1, strikeRank: 1 }] as LegTemplate[],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "long-call",
          strikes: [{ kind: "nearest", price: decimalString("33.00") }],
          sizing: { kind: "fixed_risk", fraction: decimalString("0.5") },
        }),
        zeroPremiumCall,
      ),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]).toEqual({
      ticker: "PETR4",
      at: "2024-01-01T21:00:00.000Z",
      session: "2024-01-01",
      outcome: "unsizeable",
      reason: "zero_units",
    });
    expect(result.value.signals).toEqual([]);
  });

  it("records degenerate_strikes for a trava de alta whose two ranks resolve to the same listed strike", () => {
    const expiry = sessionAt(15);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [callSeries("PETR4C33", "33.00", expiry, `${sessionAt(0)}T21:00:00.000Z`)],
      optionPrices: [optionClose("PETR4C33", sessionAt(0), "2.00")],
      quotes: [petr4Quote(`${sessionAt(0)}T21:00:00.000Z`)],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "bull_call_spread",
          strikes: [
            { kind: "nearest", price: decimalString("33.00") },
            { kind: "nearest", price: decimalString("33.00") },
          ],
        }),
        bullCallSpread,
      ),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("degenerate_strikes");
    expect(result.value.evaluations[0]?.reason).toBe("degenerate_strikes");
    expect(result.value.signals).toEqual([]);
  });

  it("records insufficient_data for an option entry when a leg has no visible market price to size against", () => {
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [
        callSeries("PETR4C33", "33.00", sessionAt(15), `${sessionAt(0)}T21:00:00.000Z`),
      ],
      quotes: [petr4Quote(`${sessionAt(0)}T21:00:00.000Z`)],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("33.00") }],
          sizing: { kind: "fixed_risk", fraction: decimalString("0.5") },
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("insufficient_data");
    expect(result.value.evaluations[0]?.reason).toBe("insufficient_market_data_for_proposal");
    expect(result.value.signals).toEqual([]);
  });

  it("fires an exit signal for an option operation on a profit target", () => {
    const expiry = sessionAt(15);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00"), dailyCandle("PETR4", 1, "30.00")],
      optionSeries: [
        callSeries("PETR4C32", "32.00", expiry, `${sessionAt(0)}T21:00:00.000Z`),
        { ...callSeries("PETR4C35", "35.00", expiry, `${sessionAt(0)}T21:00:00.000Z`) },
      ],
      optionPrices: [
        optionClose("PETR4C32", sessionAt(1), "3.00"),
        optionClose("PETR4C35", sessionAt(1), "0.05"),
      ],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C32",
          quantity: quantity(1),
          entryPrice: decimalString("1.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C35",
          quantity: quantity(1),
          entryPrice: decimalString("0.30"),
        },
      ],
      expiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "bull_call_spread",
          strikes: [
            { kind: "nearest", price: decimalString("32.00") },
            { kind: "nearest", price: decimalString("35.00") },
          ],
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.1") }],
        }),
        bullCallSpread,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(1)}T21:00:00.000Z`,
      openOperations: [operation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    const signal = result.value.signals[0] as Extract<Signal, { kind: "exit" }>;
    expect(signal.kind).toBe("exit");
    expect(signal.operationId).toBe("op-1");
  });

  // #383: `resolveRollTarget` indexes `op.legs[index]` by the
  // strategy's own structure template index with no check of its own; `checkRollLegConformance`
  // guards that assumption once a roll's own `when` has fired for a given op.
  it("rebases the roll proposal's own stock leg the same way as its option leg, so maxLoss is bounded after a split (#383)", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(32);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [
        dailyCandle("PETR4", 0, "10.00"),
        dailyCandle("PETR4", 3, "10.00"),
        dailyCandle("PETR4", 10, "5.00"),
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(3),
          asOf: `${sessionAt(3)}T13:00:00.000Z`,
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C5F", "5.50", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(200),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(200),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("5.50") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const signal = result.value.signals.find((s) => s.kind === "adjust");
    expect(signal).toBeDefined();
    if (!signal) return;

    // 200 nominal shares, factor 0.5 (a split): effective 400, matching the option leg's own
    // effective 400 — a fully covered position, so maxLoss must be bounded, never "unbounded"
    // (what a stale, un-rebased 200-share stock leg against a 400-contract short call would
    // read as).
    const stockLeg = signal.proposal.legs.find((leg) => leg.role === "stock");
    expect(stockLeg?.quantity).toBe(quantity(400));
    expect(signal.proposal.pricing.maxLoss).not.toBe("unbounded");

    const freshPricing = priceLegsAt(
      view,
      `${sessionAt(10)}T21:00:00.000Z`,
      "PETR4",
      signal.proposal.legs,
      riskProfile,
      1,
      {
        engineVersion: ENGINE_VERSION,
        pricingModel: "bsm_continuous_yield",
        dataVersion: view.dataVersion ?? null,
        datasetNotes: view.datasetNotes ?? [],
      },
      "spot",
      { withEntryFigures: false },
    );
    expect(freshPricing.ok).toBe(true);
    if (!freshPricing.ok) return;
    expect(signal.proposal.pricing.maxLoss).toBe(freshPricing.value.maxLoss);
  });

  // ADR-0082: `probabilityOfProfit` is computed and omitted exactly where `payoffNow` already
  // is. A roll target's pricing (`resolveRollTarget`'s own `priceLegsAt` call inside
  // `evaluateStrategy`) is one of the sites that always passes `withEntryFigures: false`, same
  // fixture as the roll proposal test directly above.
  it("omits probabilityOfProfit from a roll proposal's own pricing, built inside evaluateStrategy", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(32);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [dailyCandle("PETR4", 0, "10.00"), dailyCandle("PETR4", 10, "10.00")],
      corporateActions: [],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C5F", "5.50", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("5.50") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const signal = result.value.signals.find((s) => s.kind === "adjust");
    expect(signal).toBeDefined();
    if (!signal) return;
    expect(signal.proposal.pricing).not.toHaveProperty("probabilityOfProfit");
  });

  it("proposes a roll on the whole units a 10% bonus stored at 8 decimals gives (#505)", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(32);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [dailyCandle("PETR4", 0, "10.00"), dailyCandle("PETR4", 10, "10.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(3),
          asOf: `${sessionAt(3)}T13:00:00.000Z`,
          factor: decimalString("0.90909091"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C5F", "5.50", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("5.50") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const signal = result.value.signals.find((s) => s.kind === "adjust");
    expect(signal).toBeDefined();
    if (!signal) return;
    expect(signal.proposal.legs.map((leg) => leg.quantity)).toEqual([quantity(110), quantity(110)]);
  });

  it("rolls, never refuses under limits: enforce, once the stock leg's own rebase brings the successor's maxLoss back under the limit (#383)", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(32);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [
        dailyCandle("PETR4", 0, "10.00"),
        dailyCandle("PETR4", 3, "10.00"),
        dailyCandle("PETR4", 10, "30.00"),
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(3),
          asOf: `${sessionAt(3)}T13:00:00.000Z`,
          factor: decimalString("3"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C32F", "32.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(300),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(300),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const tightRiskProfile = {
      declaredCapital: riskProfile.declaredCapital,
      limits: { ...riskProfile.limits, maxLossPerOperation: decimalString("0.2") },
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("32.00") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile: tightRiskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const signal = result.value.signals.find((s) => s.kind === "adjust");
    expect(signal).toBeDefined();
    if (!signal) return;
    // 300 nominal shares grouped 1-for-3: effective 100, matching the option leg's own
    // effective 100 — a fully covered, correctly sized successor clears maxLossPerOperation,
    // which a stale, un-rebased 300-share stock leg against a 100-contract short call would
    // have wrongly breached (an uncovered 200-share net short tail).
    expect(signal.proposal.pricing.limitBreaches).toEqual([]);
  });

  it("holds the operation without rolling, never a hard error, when a corporate-action factor since entry leaves a leg with no safe effective quantity to roll (#383)", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(32);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [
        dailyCandle("PETR4", 0, "10.00"),
        dailyCandle("PETR4", 3, "10.00"),
        dailyCandle("PETR4", 10, "1500.00"),
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(3),
          asOf: `${sessionAt(3)}T13:00:00.000Z`,
          factor: decimalString("150"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C1550F", "1550.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("1550.00") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 100 nominal shares grouped 1-for-150: floor(100/150) = 0 effective, no safe quantity to
    // roll — held without rolling, never `invalid_input`, never a path naming
    // `openOperations[?]`, which this signal-time check has no such path for in a real caller.
    expect(result.value.signals.some((s) => s.kind === "adjust")).toBe(false);
    expect(result.value.notes.some((n) => n.code === "roll_no_series_match")).toBe(true);
  });

  it("returns invalid_input, never throws, when a roll's own rebase overflows a safe integer (genuinely corrupt factor, #383)", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(32);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [
        dailyCandle("PETR4", 0, "10.00"),
        dailyCandle("PETR4", 3, "10.00"),
        dailyCandle("PETR4", 10, "10.00"),
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(3),
          asOf: `${sessionAt(3)}T13:00:00.000Z`,
          factor: decimalString("0.0000000000001"),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C11F", "11.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(1_000_000),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(1_000_000),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("11.00") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("returns invalid_input, never throws, when a roll fires for an operation with the wrong number of legs", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(25);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "10.00"), dailyCandle("PETR4", 10, "10.00")],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C11F", "11.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const malformedOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("11.00") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [malformedOperation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[].legs",
      message:
        "an operation with a roll rule must have one leg per the strategy's own structure leg",
    });
  });

  it("returns invalid_input, never throws, when a roll fires for an operation whose leg roles don't line up with the structure's own", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(25);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "10.00"), dailyCandle("PETR4", 10, "10.00")],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C11F", "11.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const swappedOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("11.00") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [swappedOperation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[].legs[0].role",
      message:
        "an operation with a roll rule must have each leg's role match the strategy's own structure leg, same order",
    });
  });

  it("does not fire a roll's own numeric when whose base is zero, and still records the zero-base reason (#383)", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(25);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "32.00"), dailyCandle("PETR4", 1, "32.00")],
      optionSeries: [
        callSeries("PETR4C32", "32.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C35", "35.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C32F", "32.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C35F", "35.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [
        optionClose("PETR4C32", sessionAt(1), "1.00"),
        optionClose("PETR4C35", sessionAt(1), "1.00"),
      ],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C32",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C35",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "bull_call_spread",
          strikes: [
            { kind: "nearest", price: decimalString("32.00") },
            { kind: "nearest", price: decimalString("35.00") },
          ],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "profit_target", fractionOfPremium: decimalString("0.5") },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [
                { kind: "nearest", price: decimalString("32.00") },
                { kind: "nearest", price: decimalString("35.00") },
              ],
            },
          ],
        }),
        bullCallSpread,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(1)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.signals).toEqual([]);
    expect(result.value.evaluations[0]?.reason).toBe("profit_target_zero_base");
  });

  it("fires a roll's own when when it is a condition rule, not just days_before_expiry", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(25);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [
        dailyCandle("PETR4", 0, "10.00"),
        dailyCandle("PETR4", 1, "10.00"),
        dailyCandle("PETR4", 2, "12.00"),
      ],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C11F", "11.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(2), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const rollCondition: Condition = {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimalString("11.00") },
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "condition", condition: rollCondition },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("11.00") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(2)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const signal = result.value.signals.find((s) => s.kind === "adjust");
    expect(signal).toBeDefined();
  });

  it("evaluates only the first of two roll rules once it fires, never the second", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(32);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [dailyCandle("PETR4", 0, "10.00"), dailyCandle("PETR4", 10, "10.00")],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C11F", "11.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(10), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("11.00") }],
            },
            {
              kind: "roll",
              when: { kind: "days_before_expiry", businessDays: 5 },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("11.00") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(10)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const adjustSignals = result.value.signals.filter((s) => s.kind === "adjust");
    expect(adjustSignals).toHaveLength(1);
  });

  it("marks evaluation unknown when a roll's own condition when references a not-yet-warmed-up indicator", () => {
    const nearExpiry = sessionAt(15);
    const farExpiry = sessionAt(25);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "10.00"), dailyCandle("PETR4", 1, "10.00")],
      optionSeries: [
        callSeries("PETR4C11", "11.00", nearExpiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C11F", "11.00", farExpiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      optionPrices: [optionClose("PETR4C11", sessionAt(1), "1.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C11",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: nearExpiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("11.00") }],
          adjustments: [
            {
              kind: "roll",
              when: { kind: "condition", condition: closeAboveSma(50) },
              expiry: { kind: "business_days", min: 20, max: 25 },
              strikes: [{ kind: "nearest", price: decimalString("11.00") }],
            },
          ],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(1)}T21:00:00.000Z`,
      openOperations: [operation],
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.signals.some((s) => s.kind === "adjust")).toBe(false);
    expect(result.value.evaluations[0]?.outcome).toBe("insufficient_data");
  });

  // Coverage: computeExitRuleBases's own legs price at `leg.entryPrice`
  // ("given"), so it succeeds with no optionPrices data at all — evaluateNumericExitRule's
  // own priceLegsAt call resolves a real market price instead, and with none visible for
  // this leg, neither `price` nor `fairValue` (never solved without one) exists, so the
  // rule reports insufficient_data rather than silently comparing against a zero pnl.
  it("reports insufficient_data for a profit_target exit when an option leg has no visible market price", () => {
    const expiry = sessionAt(9);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(10),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [callSeries("PETR4C33", "33.00", expiry, `${sessionAt(0)}T21:00:00.000Z`)],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("30.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C33",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("33.00") }],
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(0)}T21:00:00.000Z`,
      openOperations: [operation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("insufficient_data");
    expect(result.value.evaluations[0]?.reason).toBe("exit_rule_unknown");
    expect(result.value.signals).toEqual([]);
  });

  it("fires a days_before_expiry exit when fewer sessions than businessDays remain", () => {
    const expiry = sessionAt(2);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(10),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [callSeries("PETR4C33", "33.00", expiry, `${sessionAt(0)}T21:00:00.000Z`)],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("30.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C33",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("33.00") }],
          exit: [{ kind: "days_before_expiry", businessDays: 3 }],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(0)}T21:00:00.000Z`,
      openOperations: [operation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("signal");
    const signal = result.value.signals[0] as Extract<Signal, { kind: "exit" }>;
    expect(signal.kind).toBe("exit");
    expect(signal.rule).toEqual({ kind: "days_before_expiry", businessDays: 3 });
  });

  it("does not fire a days_before_expiry exit when more sessions than businessDays remain", () => {
    const expiry = sessionAt(9);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(10),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [callSeries("PETR4C33", "33.00", expiry, `${sessionAt(0)}T21:00:00.000Z`)],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("30.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C33",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("33.00") }],
          exit: [{ kind: "days_before_expiry", businessDays: 3 }],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(0)}T21:00:00.000Z`,
      openOperations: [operation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("conditions_not_met");
    expect(result.value.evaluations[0]?.reason).toBe("conditions_not_met");
    expect(result.value.signals).toEqual([]);
  });

  it("records insufficient_data for a numeric exit rule when an option leg has no current market price or volatility source", () => {
    const expiry = sessionAt(15);
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00"), dailyCandle("PETR4", 1, "30.00")],
      optionSeries: [
        callSeries("PETR4C32", "32.00", expiry, `${sessionAt(0)}T21:00:00.000Z`),
        callSeries("PETR4C35", "35.00", expiry, `${sessionAt(0)}T21:00:00.000Z`),
      ],
      // PETR4C35 never traded: no market price and no given volatility means the model
      // cannot solve a fair value for it either, so its current premium is unknowable.
      optionPrices: [optionClose("PETR4C32", sessionAt(1), "3.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C32",
          quantity: quantity(1),
          entryPrice: decimalString("1.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C35",
          quantity: quantity(1),
          entryPrice: decimalString("0.30"),
        },
      ],
      expiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "bull_call_spread",
          strikes: [
            { kind: "nearest", price: decimalString("32.00") },
            { kind: "nearest", price: decimalString("35.00") },
          ],
          exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.1") }],
        }),
        bullCallSpread,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(1)}T21:00:00.000Z`,
      openOperations: [operation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("insufficient_data");
    expect(result.value.evaluations[0]?.reason).toBe("exit_rule_unknown");
    expect(result.value.signals).toEqual([]);
  });

  it("records insufficient_data for a days_before_expiry exit when the calendar does not cover the expiry", () => {
    const expiry = "2099-12-31";
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(10),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [callSeries("PETR4C33", "33.00", expiry, `${sessionAt(0)}T21:00:00.000Z`)],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("30.00"),
        },
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C33",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("33.00") }],
          exit: [{ kind: "days_before_expiry", businessDays: 3 }],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: `${sessionAt(0)}T21:00:00.000Z`,
      openOperations: [operation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations[0]?.outcome).toBe("insufficient_data");
    expect(result.value.evaluations[0]?.reason).toBe("exit_rule_unknown");
    expect(result.value.signals).toEqual([]);
  });

  it("rejects an open operation with option legs and expiry: null as invalid_input", () => {
    const optionOperation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C33",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: null,
      openedAt: sessionAt(0),
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const input: EvaluateStrategyInput = {
      view: emptyView,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3) })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [optionOperation],
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "openOperations[0].expiry",
      message: "an operation with option legs must have an expiry",
    });
  });

  it("propagates a priceOperation invalid_input (a non-positive listed strike) as the entry pricing error", () => {
    const coveredCall: Structure = {
      id: "covered_call",
      name: "Covered call",
      expiry: "shared",
      legs: [
        { role: "stock", side: "buy", ratio: 100 },
        { role: "call", side: "sell", ratio: 1, strikeRank: 1 },
      ] as LegTemplate[],
    };
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(30),
      candles: [dailyCandle("PETR4", 0, "30.00")],
      optionSeries: [
        callSeries("PETR4C33", "-1.00", sessionAt(15), `${sessionAt(0)}T21:00:00.000Z`),
      ],
      quotes: [petr4Quote(`${sessionAt(0)}T21:00:00.000Z`)],
    };
    const input: EvaluateStrategyInput = {
      view,
      strategy: strategyVersion(
        optionDef({
          entry: alwaysTrue,
          structureId: "covered_call",
          strikes: [{ kind: "nearest", price: decimalString("-1.00") }],
        }),
        coveredCall,
      ),
      instruments: ["PETR4"],
      at: "2024-01-01T21:00:00.000Z",
      riskProfile,
    };
    const result = evaluateStrategy(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "legs[1].strike",
      message: "a listed strike must be positive",
    });
  });
});

describe("createStrategyEvaluator (#58)", () => {
  const view: MarketView = {
    ...emptyView,
    calendar: calendarSessions(3),
    candles: [0, 1, 2].map((i) => dailyCandle("PETR4", i, String(10 + i))),
  };
  const strategy = strategyVersion(definition({ entry: closeAboveSma(2) }));

  it("answers every call exactly as evaluateStrategy does, over one shared view", () => {
    const evaluate = createStrategyEvaluator({ view, strategy, instruments: ["PETR4"] });
    for (const index of [0, 1, 2]) {
      const at = `${sessionAt(index)}T21:00:00.000Z`;
      const expected = evaluateStrategy({
        view,
        strategy,
        instruments: ["PETR4"],
        at,
        riskProfile,
      });
      if (!expected.ok) throw new Error("expected an evaluation");
      expect(evaluate({ at, riskProfile })).toEqual({
        ok: true,
        value: {
          signals: expected.value.signals,
          evaluations: expected.value.evaluations,
          notes: expected.value.notes,
        },
      });
    }
  });

  it("applies a factor whose asOf does not parse at every instant, as buildCandleSeries does", () => {
    const factorAt = (asOf: string): MarketView => ({
      ...emptyView,
      calendar: calendarSessions(3),
      candles: [
        dailyCandle("PETR4", 0, "10"),
        dailyCandle("PETR4", 1, "10"),
        dailyCandle("PETR4", 2, "6"),
      ],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: sessionAt(2),
          asOf,
          factor: decimalString("0.5"),
        } satisfies CorporateActionFactor,
      ],
    });
    const call = {
      at: `${sessionAt(2)}T21:00:00.000Z`,
      since: `${sessionAt(0)}T00:00:00.000Z`,
      riskProfile,
    };
    const evaluateWith = (asOf: string) =>
      createStrategyEvaluator({ view: factorAt(asOf), strategy, instruments: ["PETR4"] })(call);
    const unparseable = evaluateWith("not an instant");
    expect(unparseable.ok && unparseable.value.evaluations.at(-1)?.outcome).toBe("signal");
    expect(unparseable).toEqual(evaluateWith(`${sessionAt(0)}T00:00:00.000Z`));
  });

  it("treats an unparseable at or since as isAfter and isAtOrBefore do: never after, never at or before", () => {
    const evaluate = createStrategyEvaluator({ view, strategy, instruments: ["PETR4"] });
    const latest = evaluate({ at: "not an instant", riskProfile });
    expect(latest.ok && latest.value.evaluations.map((e) => e.session)).toEqual([sessionAt(2)]);
    for (const call of [
      { at: "not an instant", since: `${sessionAt(0)}T21:00:00.000Z` },
      { at: `${sessionAt(2)}T21:00:00.000Z`, since: "not an instant" },
    ]) {
      const result = evaluate({ ...call, riskProfile });
      expect(result.ok && result.value.evaluations.map((e) => e.reason)).toEqual([
        "no_candles_in_catch_up_window",
      ]);
    }
  });
});

describe("evaluateStrategy — recursive indicator warm-up (#239)", () => {
  it("reads the same EMA and RSI at a session in a one-night run and in a 3-session catch-up", () => {
    let seed = 7;
    const closes = Array.from({ length: 200 }, () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed;
    }).reduce<number[]>((acc, r) => [...acc, (acc.at(-1) ?? 39) + (r / 2_147_483_648 - 0.5)], []);
    const everyCandle = closes.map((close, i) => dailyCandle("PETR4", i, close.toFixed(2)));
    const calendar = calendarSessions(closes.length);
    const positive = (indicator: IndicatorSpec): Condition => ({
      kind: "compare",
      left: { kind: "indicator", indicator },
      comparator: ">",
      right: { kind: "constant", value: decimalString("0") },
    });
    const entry: Condition = {
      kind: "and",
      conditions: [positive({ kind: "ema", length: 20 }), positive({ kind: "rsi", length: 14 })],
    };
    const strategy = strategyVersion(definition({ entry }));
    const session = calendar[175] as TradingSession;
    const threeBefore = calendar[172] as TradingSession;

    let allCandles = everyCandle;
    const viewFor = (since: string | undefined): MarketView => {
      const window = dataWindow({
        strategy,
        instruments: ["PETR4"],
        calendar,
        at: session.close,
        ...(since === undefined ? {} : { since }),
      });
      return {
        ...emptyView,
        calendar,
        candles: allCandles.filter((c) => c.asOf > window.from && c.asOf <= window.to),
      };
    };
    const readingsAtSession = (since: string | undefined) => {
      const result = evaluateStrategy({
        view: viewFor(since),
        strategy,
        instruments: ["PETR4"],
        at: session.close,
        ...(since === undefined ? {} : { since }),
        riskProfile,
      });
      if (!result.ok) throw new Error("unexpected engine error");
      return result.value.signals.find((s) => s.at === session.close)?.indicators;
    };

    const oneNight = readingsAtSession(undefined);
    expect(oneNight).toHaveLength(2);
    expect(readingsAtSession(threeBefore.close)).toEqual(oneNight);

    // Sessions without a candle inside the window (an illiquid day, a halt) must not leave the
    // one-night view reading fewer candles than the catch-up: the window counts calendar sessions.
    allCandles = everyCandle.filter((_, i) => i !== 120 && i !== 160);
    const withGaps = readingsAtSession(undefined);
    expect(withGaps).toHaveLength(2);
    expect(readingsAtSession(threeBefore.close)).toEqual(withGaps);
  });
});

describe("evaluateStrategy — SMA over a session without a candle (#250)", () => {
  const closes = Array.from({ length: 60 }, (_, i) => (40 + Math.sin(i / 3) * 2).toFixed(2));
  const calendar = calendarSessions(closes.length);
  const strategy = strategyVersion(definition({ entry: closeAboveSma(20) }));
  const session = calendar[50] as TradingSession;
  const threeBefore = calendar[47] as TradingSession;

  const outcomeAtSession = (candles: readonly Candle[], since: string | undefined) => {
    const window = dataWindow({
      strategy,
      instruments: ["PETR4"],
      calendar,
      at: session.close,
      ...(since === undefined ? {} : { since }),
    });
    const result = evaluateStrategy({
      view: {
        ...emptyView,
        calendar,
        candles: candles.filter((c) => c.asOf > window.from && c.asOf <= window.to),
      },
      strategy,
      instruments: ["PETR4"],
      at: session.close,
      ...(since === undefined ? {} : { since }),
      riskProfile,
    });
    if (!result.ok) throw new Error("unexpected engine error");
    return {
      signals: result.value.signals.filter((s) => s.at === session.close),
      evaluations: result.value.evaluations.filter((e) => e.at === session.close),
    };
  };

  it("reads the same SMA at a session in a one-night run and in a catch-up when a session inside its window has no candle", () => {
    const everyCandle = closes.map((close, i) => dailyCandle("PETR4", i, close));
    const complete = outcomeAtSession(everyCandle, undefined);
    expect(complete.evaluations).toHaveLength(1);
    expect(outcomeAtSession(everyCandle, threeBefore.close)).toEqual(complete);

    const withGap = everyCandle.filter((_, i) => i !== 40);
    const oneNight = outcomeAtSession(withGap, undefined);
    expect(oneNight.signals).toEqual([]);
    expect(oneNight.evaluations[0]?.reason).toBe("entry_condition_warmup");
    expect(outcomeAtSession(withGap, threeBefore.close)).toEqual(oneNight);
  });

  it("reads the SMA again once the missing session leaves its window", () => {
    const withGap = closes
      .map((close, i) => dailyCandle("PETR4", i, close))
      .filter((_, i) => i !== 30);
    const oneNight = outcomeAtSession(withGap, undefined);
    expect(oneNight.evaluations).toHaveLength(1);
    expect(oneNight.evaluations[0]?.reason).not.toBe("entry_condition_warmup");
    expect(outcomeAtSession(withGap, threeBefore.close)).toEqual(oneNight);
  });

  // ADR-0048's exception, strict for the SMA: a ticker with no candle in `at`'s own session, read
  // without `since`, reads its latest candle over the window ending at `at`, one session later
  // than that candle's own. A backtest bar holding the whole history agrees with the one-night
  // view at `at`, and the bar at the candle's own session still reads it.
  it("reads a halted ticker's latest candle over the window ending at at, in a backtest bar as in a one-night run", () => {
    const halted = closes
      .map((close, i) => dailyCandle("PETR4", i, close))
      .filter((_, i) => i !== 50);
    const evaluate = (at: string, view: MarketView) => {
      const result = evaluateStrategy({
        view,
        strategy,
        instruments: ["PETR4"],
        at,
        riskProfile,
      });
      if (!result.ok) throw new Error("unexpected engine error");
      return result.value.evaluations.map((e) => e.reason);
    };
    const fullHistory: MarketView = { ...emptyView, calendar, candles: halted };
    const window = dataWindow({ strategy, instruments: ["PETR4"], calendar, at: session.close });
    const oneNightView: MarketView = {
      ...fullHistory,
      candles: halted.filter((c) => c.asOf > window.from && c.asOf <= window.to),
    };

    expect(evaluate(session.close, fullHistory)).toEqual(["entry_condition_warmup"]);
    expect(evaluate(session.close, oneNightView)).toEqual(["entry_condition_warmup"]);
    const dayBefore = calendar[49] as TradingSession;
    const atOwnSession = evaluate(dayBefore.close, fullHistory);
    expect(atOwnSession).toHaveLength(1);
    expect(atOwnSession).not.toEqual(["entry_condition_warmup"]);
  });
});

describe("evaluateStrategy — iv_rank over a session without an IV point (#254)", () => {
  const count = 60;
  const calendar = calendarSessions(count);
  const ivRankBelow = (threshold: string): Condition => ({
    kind: "compare",
    left: { kind: "indicator", indicator: { kind: "iv_rank", lookbackSessions: 20 } },
    comparator: "<",
    right: { kind: "constant", value: decimalString(threshold) },
  });
  const strategy = strategyVersion(definition({ entry: ivRankBelow("101") }));
  const session = calendar[50] as TradingSession;
  const threeBefore = calendar[47] as TradingSession;
  const candles = Array.from({ length: count }, (_, i) => dailyCandle("PETR4", i, "40.00"));
  const ivPoint = (index: number, publishedAt = index): ImpliedVolatilityIndexPoint => ({
    underlying: "PETR4",
    session: sessionAt(index),
    asOf: `${sessionAt(publishedAt)}T21:00:00.000Z`,
    impliedVolatility: decimalString((0.3 + Math.sin(index / 4) * 0.05).toFixed(4)),
  });
  const everyPoint = Array.from({ length: count }, (_, i) => ivPoint(i));

  const evaluateAt = (view: MarketView, since: string | undefined) => {
    const result = evaluateStrategy({
      view,
      strategy,
      instruments: ["PETR4"],
      at: session.close,
      ...(since === undefined ? {} : { since }),
      riskProfile,
    });
    if (!result.ok) throw new Error("unexpected engine error");
    return {
      signals: result.value.signals.filter((s) => s.at === session.close),
      evaluations: result.value.evaluations.filter((e) => e.at === session.close),
    };
  };

  const outcomeAtSession = (points: readonly ImpliedVolatilityIndexPoint[], since?: string) => {
    const window = dataWindow({
      strategy,
      instruments: ["PETR4"],
      calendar,
      at: session.close,
      ...(since === undefined ? {} : { since }),
    });
    const inWindow = (asOf: string) => asOf > window.from && asOf <= window.to;
    return evaluateAt(
      {
        ...emptyView,
        calendar,
        candles: candles.filter((c) => inWindow(c.asOf)),
        impliedVolatilityIndex: points.filter((p) => inWindow(p.asOf)),
      },
      since,
    );
  };

  it("reads the same rank at a session in a one-night run and in a catch-up when a session inside its window has no IV point", () => {
    const complete = outcomeAtSession(everyPoint);
    expect(complete.signals).toHaveLength(1);
    expect(outcomeAtSession(everyPoint, threeBefore.close)).toEqual(complete);

    const withGap = everyPoint.filter((_, i) => i !== 40);
    const oneNight = outcomeAtSession(withGap);
    expect(oneNight.signals).toEqual([]);
    expect(oneNight.evaluations[0]?.reason).toBe("entry_condition_warmup");
    expect(outcomeAtSession(withGap, threeBefore.close)).toEqual(oneNight);
  });

  it("reads the rank again once the missing session leaves its window", () => {
    const withGap = everyPoint.filter((_, i) => i !== 30);
    const oneNight = outcomeAtSession(withGap);
    expect(oneNight.signals).toHaveLength(1);
    expect(outcomeAtSession(withGap, threeBefore.close)).toEqual(oneNight);
  });

  it("agrees between a backtest bar holding a point published after at and the one-night run", () => {
    const late = everyPoint.map((p, i) => (i === 45 ? ivPoint(45, 52) : p));
    const fullHistory: MarketView = {
      ...emptyView,
      calendar,
      candles,
      impliedVolatilityIndex: late,
    };
    const bar = evaluateAt(fullHistory, undefined);
    expect(bar.signals).toEqual([]);
    expect(bar.evaluations[0]?.reason).toBe("entry_condition_warmup");
    expect(bar).toEqual(outcomeAtSession(late));
  });
});

describe("evaluateStrategy — restated daily candles (#38)", () => {
  const smaAbove = (value: string): Condition => ({
    kind: "compare",
    left: { kind: "indicator", indicator: { kind: "sma", length: 3 } },
    comparator: ">",
    right: { kind: "constant", value: decimalString(value) },
  });
  const calendar = calendarSessions(6);
  const close = (index: number): string => (calendar[index] as TradingSession).close;
  const flat = Array.from({ length: 5 }, (_, i) => dailyCandle("PETR4", i, "10"));
  const restated: Candle = {
    ...dailyCandle("PETR4", 2, "13"),
    asOf: `${sessionAt(4)}T12:00:00.000Z`,
  };
  const strategy = strategyVersion(definition({ entry: smaAbove("10.5") }));
  const run = (candles: Candle[], at: string, since?: string) => {
    const result = evaluateStrategy({
      view: { ...emptyView, calendar, candles },
      strategy,
      instruments: ["PETR4"],
      at,
      ...(since === undefined ? {} : { since }),
      riskProfile,
    });
    if (!result.ok) throw new Error(`unexpected engine error: ${JSON.stringify(result.error)}`);
    return result.value;
  };

  it("evaluates each session once, as first published, and reads the restatement from its asOf on", () => {
    for (const candles of [[...flat, restated], [restated, ...flat].reverse()]) {
      const catchUp = run(candles, close(4), close(1));
      expect(catchUp.evaluations.map((e) => [e.session, e.at, e.outcome])).toEqual([
        [sessionAt(2), close(2), "conditions_not_met"],
        [sessionAt(3), close(3), "conditions_not_met"],
        [sessionAt(4), close(4), "signal"],
      ]);
      const signal = catchUp.signals[0] as Extract<Signal, { kind: "entry" }>;
      expect(signal.indicators).toEqual([
        { indicator: { kind: "sma", length: 3 }, value: "11.00" },
      ]);
      expect(run(candles, close(4), close(3))).toEqual({
        ...catchUp,
        evaluations: catchUp.evaluations.slice(2),
      });
    }
  });

  it("reads the latest session's version visible at `at` without since", () => {
    const latestRestated: Candle = {
      ...dailyCandle("PETR4", 4, "16"),
      asOf: `${sessionAt(5)}T12:00:00.000Z`,
    };
    const candles = [...flat, latestRestated];
    const before = run(candles, `${sessionAt(5)}T11:00:00.000Z`);
    expect(before.evaluations.map((e) => [e.session, e.at, e.outcome])).toEqual([
      [sessionAt(4), close(4), "conditions_not_met"],
    ]);
    const after = run(candles, `${sessionAt(5)}T12:00:00.000Z`);
    expect(after.evaluations.map((e) => [e.session, e.at, e.outcome])).toEqual([
      [sessionAt(4), latestRestated.asOf, "signal"],
    ]);
  });

  it("reads the latest version when `at` does not parse, as it reads the latest candle", () => {
    const latestRestated: Candle = {
      ...dailyCandle("PETR4", 4, "16"),
      asOf: `${sessionAt(5)}T12:00:00.000Z`,
    };
    const evaluated = run([...flat, latestRestated], "not an instant");
    expect(evaluated.evaluations.map((e) => [e.session, e.outcome])).toEqual([
      [sessionAt(4), "signal"],
    ]);
  });

  it("reads an earlier session restated after the latest candle, at the restatement's asOf", () => {
    const lateRestated: Candle = { ...restated, asOf: `${sessionAt(5)}T12:00:00.000Z` };
    const candles = [...flat, lateRestated];
    const before = run(candles, `${sessionAt(5)}T11:00:00.000Z`);
    expect(before.evaluations.map((e) => [e.session, e.at, e.outcome])).toEqual([
      [sessionAt(4), close(4), "conditions_not_met"],
    ]);
    const after = run(candles, `${sessionAt(5)}T13:00:00.000Z`);
    expect(after.evaluations.map((e) => [e.session, e.at, e.outcome])).toEqual([
      [sessionAt(4), lateRestated.asOf, "signal"],
    ]);
    expect(run(candles, `${sessionAt(5)}T13:00:00.000Z`, close(3)).evaluations).toEqual([
      expect.objectContaining({
        session: sessionAt(4),
        at: close(4),
        outcome: "conditions_not_met",
      }),
    ]);
  });
});

describe("evaluateStrategy — numeric exit rules on a premium carried across a split (#342)", () => {
  const exitOutcome = (
    factor: string,
    optionPrices: OptionDayPrice[],
    exit: StrategyDefinition["exit"],
  ) => {
    const view: MarketView = {
      ...emptyView,
      calendar: calendarSessions(40),
      candles: [dailyCandle("PETR4", 3, "20.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-04",
          asOf: "2024-01-04T13:00:00.000Z",
          factor: decimalString(factor),
        } satisfies CorporateActionFactor,
      ],
      optionSeries: [callSeries("PETR4C40", "40.00", "2024-02-01", "2024-01-01T21:00:00.000Z")],
      optionPrices,
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C40",
          quantity: quantity(100),
          entryPrice: decimalString("2.50"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: "v1",
      rolledFrom: null,
    };
    const result = evaluateStrategy({
      view,
      strategy: strategyVersion(definition({ entry: closeAboveSma(3), exit })),
      instruments: ["PETR4"],
      at: "2024-01-04T21:00:00.000Z",
      openOperations: [operation],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    return {
      outcome: result.value.evaluations[0]?.outcome,
      exits: result.value.signals.filter((s) => s.kind === "exit").length,
    };
  };

  // The untraded series' last print (2024-01-03) sits on the pre-split scale; the same trade
  // printed on the ex-date's own post-split scale is the oracle (#285's own property).
  it("does not fire profit_target on a stale pre-split premium a 2:1 split would double", () => {
    const exit = [{ kind: "profit_target" as const, fractionOfPremium: decimalString("0.5") }];
    const stale = exitOutcome("0.5", [optionClose("PETR4C40", "2024-01-03", "2.50")], exit);
    const fresh = exitOutcome("0.5", [optionClose("PETR4C40", "2024-01-04", "1.25")], exit);
    expect(stale).toEqual(fresh);
    expect(stale.exits).toBe(0);
  });

  it("does not fire stop_loss on a stale pre-split premium a 1:2 reverse split would halve", () => {
    const exit = [{ kind: "stop_loss" as const, multipleOfMaxLoss: decimalString("0.4") }];
    const stale = exitOutcome("2", [optionClose("PETR4C40", "2024-01-03", "2.50")], exit);
    const fresh = exitOutcome("2", [optionClose("PETR4C40", "2024-01-04", "5.00")], exit);
    expect(stale).toEqual(fresh);
    expect(stale.exits).toBe(0);
  });

  it("still fires profit_target on a real gain carried by a stale pre-split premium", () => {
    const exit = [{ kind: "profit_target" as const, fractionOfPremium: decimalString("0.5") }];
    const stale = exitOutcome("0.5", [optionClose("PETR4C40", "2024-01-03", "4.00")], exit);
    const fresh = exitOutcome("0.5", [optionClose("PETR4C40", "2024-01-04", "2.00")], exit);
    expect(stale).toEqual(fresh);
    expect(stale.exits).toBe(1);
  });
});

describe("evaluateStrategy — Bollinger and ADX conditions (ADR-0089)", () => {
  const compareIndicator = (
    left: { kind: "price"; field: "close" } | { kind: "indicator"; indicator: IndicatorSpec },
    comparator: "<" | ">",
    right: { kind: "indicator"; indicator: IndicatorSpec } | { kind: "constant"; value: string },
  ): Condition => ({ kind: "compare", left, comparator, right }) as Condition;

  const evaluateAt = (closes: readonly string[], entry: Condition) => {
    const result = evaluateStrategy({
      view: {
        ...emptyView,
        candles: closes.map((close, i) => dailyCandle("PETR4", i, close)),
      },
      strategy: strategyVersion(definition({ entry })),
      instruments: ["PETR4"],
      at: `${sessionAt(closes.length - 1)}T21:00:00.000Z`,
      riskProfile,
    });
    if (!result.ok) throw new Error("unexpected engine error");
    return result.value;
  };

  const lowerBand: IndicatorSpec = {
    kind: "bollinger_lower",
    length: 20,
    deviations: decimalString("2"),
  };
  const belowLowerBand = compareIndicator({ kind: "price", field: "close" }, "<", {
    kind: "indicator",
    indicator: lowerBand,
  });

  it("fires close < bollinger_lower(20, 2) on a close that breaks below the band, and reports the band", () => {
    const closes = [...Array.from({ length: 19 }, () => "10.00"), "5.00"];
    const value = evaluateAt(closes, belowLowerBand);
    expect(value.signals).toHaveLength(1);
    const signal = value.signals[0] as Extract<Signal, { kind: "entry" }>;
    expect(signal.indicators).toEqual([{ indicator: lowerBand, value: decimalString("7.57") }]);
  });

  it("does not fire close < bollinger_lower(20, 2) on a flat window, where the band equals the close", () => {
    const closes = Array.from({ length: 20 }, () => "10.00");
    expect(evaluateAt(closes, belowLowerBand).signals).toHaveLength(0);
  });

  it("fires adx(2) > 50 on a steady climb and not on a flat series", () => {
    const entry = compareIndicator(
      { kind: "indicator", indicator: { kind: "adx", length: 2 } },
      ">",
      { kind: "constant", value: "50" },
    );
    const climb = ["10.00", "11.00", "12.00", "13.00", "14.00"];
    const fired = evaluateAt(climb, entry);
    expect(fired.signals).toHaveLength(1);
    const signal = fired.signals[0] as Extract<Signal, { kind: "entry" }>;
    expect(signal.indicators).toEqual([
      { indicator: { kind: "adx", length: 2 }, value: decimalString("100.000000") },
    ]);
    expect(evaluateAt(["10.00", "10.00", "10.00", "10.00", "10.00"], entry).signals).toHaveLength(
      0,
    );
  });
});
