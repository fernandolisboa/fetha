import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  Condition,
  CostModel,
  StrategyDefinition,
  Structure,
  ThesisClaim,
} from "@fetha/contracts";
import type {
  Candle,
  Fill,
  MarketView,
  Operation,
  OptionDayPrice,
  OptionSeries,
  ScoreInput,
  StrategyVersion,
} from "../api";
import { centavos, confidence, dailyCalendar, decimalString, quantity } from "../test/support";
import { score } from "./score";

const provenanceBase = {
  engineVersion: "0.1.0",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

const calendar = dailyCalendar(1, 10);

const emptyView: MarketView = {
  calendar,
  candles: [],
  corporateActions: [],
  optionSeries: [],
  optionPrices: [],
  quotes: [],
  macro: [],
  dividendYields: [],
  impliedVolatilityIndex: [],
};

const zeroCostModel: CostModel = {
  b3FeeRate: decimalString("0"),
  brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(0) },
  optionSlippageRate: decimalString("0"),
  incomeTaxRate: decimalString("0"),
  monthlyStockSalesExemption: centavos(0),
};

function stockCandle(session: string, open: string, close: string, tradedQuantity = 1000): Candle {
  return {
    ticker: "PETR4",
    timeframe: "D1",
    session,
    asOf: `${session}T21:00:00.000Z`,
    open: decimalString(open),
    high: decimalString(close),
    low: decimalString(open),
    close: decimalString(close),
    tradedQuantity,
  };
}

function optionDayPrice(ticker: string, session: string, average: string): OptionDayPrice {
  return {
    ticker,
    session,
    asOf: `${session}T21:00:00.000Z`,
    average: decimalString(average),
    close: decimalString(average),
    trades: 10,
    tradedQuantity: 100,
  };
}

function stockOperation(overrides: Partial<Operation> = {}): Operation {
  return {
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
    openedAt: "2024-01-01",
    strategyVersionId: null,
    rolledFrom: null,
    ...overrides,
  };
}

const baseInput: ScoreInput = {
  view: emptyView,
  subject: "hold",
  decidedAt: "2024-01-01T14:00:00.000Z",
  horizon: "2024-01-05",
  confidence: confidence("0.6"),
  claim: null,
  realizedFills: [],
  origin: { kind: "manual" },
  costModel: zeroCostModel,
};

describe("score — pnl with a realized fill plus the remaining quantity marked to the horizon close", () => {
  const view: MarketView = {
    ...emptyView,
    candles: [stockCandle("2024-01-05", "13.00", "13.00")],
  };

  const realizedFill: Fill = {
    ticker: "PETR4",
    side: "sell",
    quantity: quantity(40),
    price: decimalString("12.00"),
    session: "2024-01-03",
    at: "2024-01-03T15:00:00.000Z",
    costs: centavos(50),
  };

  it.each(["enter", "hold", "adjust", "exit"] as const)(
    "computes pnl, maxLoss and normalizedPnl for a %s decision the same way",
    (subject) => {
      const result = score(
        { ...baseInput, view, subject, operation: stockOperation(), realizedFills: [realizedFill] },
        provenanceBase,
      );
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      // fill: (12.00 - 10.00) * 100 * 40 - 50 = 7950
      // mark: (13.00 - 10.00) * 100 * 60 = 18000
      expect(result.value.pnl).toBe(centavos(25_950));
      expect(result.value.maxLoss).toBe(centavos(100_000));
      expect(result.value.normalizedPnl).toBe(decimalString("0.259500"));
      expect(result.value.thesis).toEqual({ claim: null });
      expect(result.value.notes).toContainEqual(
        expect.objectContaining({ code: "no_thesis_claim" }),
      );
    },
  );
});

describe("score — do_not_enter", () => {
  it("scores pnl as zero and derives maxLoss/normalizedPnl from the untaken operation", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const result = score(
      { ...baseInput, view, subject: "do_not_enter", operation: stockOperation() },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pnl).toBe(centavos(0));
    expect(result.value.maxLoss).toBe(centavos(100_000));
    expect(result.value.normalizedPnl).toBe(decimalString("0.000000"));
  });

  it("rejects realizedFills alongside do_not_enter", () => {
    const result = score(
      {
        ...baseInput,
        subject: "do_not_enter",
        operation: stockOperation(),
        realizedFills: [
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(10),
            price: decimalString("10.00"),
            session: "2024-01-03",
            at: "2024-01-03T15:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "realizedFills",
      message: "do_not_enter must not carry realized fills; nothing was held",
    });
  });

  it("counterfactualPnl is null with a missed_entry note when no fill opportunity exists before the horizon", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [],
      quotes: [
        {
          ticker: "PETR4",
          asOf: "2024-01-01T21:00:00.000Z",
          last: decimalString("10.00"),
          bid: null,
          ask: null,
        },
      ],
    };
    const result = score(
      {
        ...baseInput,
        view,
        subject: "do_not_enter",
        operation: stockOperation(),
        origin: { kind: "manual" },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.counterfactualPnl).toBeNull();
    expect(result.value.notes).toContainEqual(expect.objectContaining({ code: "missed_entry" }));
  });

  it("marks the counterfactual to the horizon close for a manual origin", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [
        stockCandle("2024-01-02", "10.00", "10.00"),
        stockCandle("2024-01-05", "13.00", "13.00"),
      ],
    };
    const result = score(
      {
        ...baseInput,
        view,
        subject: "do_not_enter",
        operation: stockOperation(),
        origin: { kind: "manual" },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // entry fill at the session-2 open (10.00), marked at the horizon close (13.00): (13-10)*100*100
    expect(result.value.counterfactualPnl).toBe(centavos(30_000));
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
    legs: [{ role: "stock", side: "buy", ratio: 1 }],
  };

  function strategyDefinition(overrides: Partial<StrategyDefinition> = {}): StrategyDefinition {
    return {
      name: "test",
      timeframe: "D1",
      structureId: "stock",
      strikes: [],
      sizing: { kind: "fixed_fractional", fraction: decimalString("0.5") },
      entry: alwaysTrue,
      exit: [],
      adjustments: [],
      ...overrides,
    };
  }

  const strategy: StrategyVersion = {
    id: "v1",
    definition: strategyDefinition(),
    structure: stockStructure,
  };

  it("marks the counterfactual to the horizon close for a signal origin with no exit rule ever firing", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [
        stockCandle("2024-01-02", "10.00", "10.00"),
        stockCandle("2024-01-03", "10.00", "10.00"),
        stockCandle("2024-01-04", "10.00", "10.00"),
        stockCandle("2024-01-05", "13.00", "13.00"),
      ],
    };
    const result = score(
      {
        ...baseInput,
        view,
        subject: "do_not_enter",
        operation: stockOperation(),
        origin: { kind: "signal", strategy },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.counterfactualPnl).toBe(centavos(30_000));
  });

  it("realizes the counterfactual net of costs when the strategy's exit rule fires and fills before the horizon", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [
        stockCandle("2024-01-02", "10.00", "10.00"),
        stockCandle("2024-01-03", "10.00", "10.00"),
        stockCandle("2024-01-04", "10.00", "10.00"),
        stockCandle("2024-01-05", "10.00", "16.00"),
        stockCandle("2024-01-06", "16.00", "16.00"),
      ],
    };
    const strategyWithExit: StrategyVersion = {
      id: "v1",
      definition: strategyDefinition({
        exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
      }),
      structure: stockStructure,
    };
    const result = score(
      {
        ...baseInput,
        view,
        horizon: "2024-01-06",
        subject: "do_not_enter",
        operation: stockOperation(),
        origin: { kind: "signal", strategy: strategyWithExit },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // entry fills at the session-2 open (10.00); the exit rule fires at the session-5 close
    // (16.00, a 60% gain past the 50% profit target) and fills at the session-6 open (16.00).
    expect(result.value.counterfactualPnl).toBe(centavos(60_000));
  });
  it("refuses a counterfactual exit whose rebased P&L overflows a safe integer of centavos (#344)", () => {
    const view: MarketView = {
      ...emptyView,
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T00:00:00.000Z",
          factor: decimalString("0.0000000001"),
        },
      ],
      candles: [
        stockCandle("2024-01-02", "10.00", "10.00"),
        stockCandle("2024-01-03", "10.00", "100.00"),
        stockCandle("2024-01-04", "100.00", "100.00"),
        stockCandle("2024-01-05", "10.00", "10.00"),
      ],
    };
    const strategyWithExit: StrategyVersion = {
      id: "v1",
      definition: strategyDefinition({
        exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
      }),
      structure: stockStructure,
    };
    const result = score(
      {
        ...baseInput,
        view,
        subject: "do_not_enter",
        operation: stockOperation(),
        origin: { kind: "signal", strategy: strategyWithExit },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "view.corporateActions" });
  });
});

describe("score — thesis claim", () => {
  it("close_above holds when the horizon close is strictly greater than the level", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const claim: ThesisClaim = {
      kind: "close_above",
      instrument: "PETR4",
      level: decimalString("12.50"),
    };
    const result = score(
      { ...baseInput, view, claim, confidence: confidence("0.7") },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.thesis).toEqual({ claim, held: true, brier: decimalString("0.090000") });
  });

  it("close_below does not hold when the horizon close is not strictly less than the level", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const claim: ThesisClaim = {
      kind: "close_below",
      instrument: "PETR4",
      level: decimalString("10.00"),
    };
    const result = score(
      { ...baseInput, view, claim, confidence: confidence("0.7") },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.thesis).toEqual({ claim, held: false, brier: decimalString("0.490000") });
  });

  it("operation_pnl_positive holds when the operation's realized pnl is positive", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const claim: ThesisClaim = { kind: "operation_pnl_positive" };
    const result = score(
      {
        ...baseInput,
        view,
        claim,
        operation: stockOperation(),
        confidence: confidence("0.7"),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.thesis).toMatchObject({ claim, held: true });
  });

  it("operation_pnl_positive on a do_not_enter decision uses the counterfactual pnl, not the (always zero) realized pnl", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [
        stockCandle("2024-01-02", "10.00", "10.00"),
        stockCandle("2024-01-05", "13.00", "13.00"),
      ],
    };
    const claim: ThesisClaim = { kind: "operation_pnl_positive" };
    const result = score(
      {
        ...baseInput,
        view,
        claim,
        subject: "do_not_enter",
        operation: stockOperation(),
        origin: { kind: "manual" },
        confidence: confidence("0.7"),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pnl).toBe(centavos(0));
    expect(result.value.counterfactualPnl).toBe(centavos(30_000));
    expect(result.value.thesis).toMatchObject({ claim, held: true });
  });

  it("operation_pnl_positive without an operation is invalid_input at path claim", () => {
    const result = score(
      { ...baseInput, claim: { kind: "operation_pnl_positive" } },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "claim",
      message: "operation_pnl_positive needs an operation to score against",
    });
  });

  it("no claim scores { claim: null } with a no_thesis_claim note", () => {
    const result = score(baseInput, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.thesis).toEqual({ claim: null });
    expect(result.value.notes).toContainEqual(expect.objectContaining({ code: "no_thesis_claim" }));
  });

  it("a missing horizon candle for the claim instrument is insufficient_data", () => {
    const claim: ThesisClaim = {
      kind: "close_above",
      instrument: "VALE3",
      level: decimalString("10.00"),
    };
    const result = score({ ...baseInput, claim }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("insufficient_data");
  });
});

describe("score — no operation (ADR-0014 Q46)", () => {
  it("scores an analysis (no operation) on the thesis claim alone", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const claim: ThesisClaim = {
      kind: "close_above",
      instrument: "PETR4",
      level: decimalString("12.00"),
    };
    const result = score({ ...baseInput, view, claim, subject: "analysis" }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pnl).toBeNull();
    expect(result.value.maxLoss).toBeNull();
    expect(result.value.normalizedPnl).toBeNull();
    expect(result.value.counterfactualPnl).toBeNull();
    expect(result.value.thesis).toMatchObject({ claim, held: true });
    expect(result.value.notes).toContainEqual(expect.objectContaining({ code: "no_operation" }));
  });

  it("rejects non-empty realizedFills when there is no operation", () => {
    const result = score(
      {
        ...baseInput,
        realizedFills: [
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(10),
            price: decimalString("10.00"),
            session: "2024-01-03",
            at: "2024-01-03T15:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "realizedFills",
      message: "realizedFills must be empty without an operation",
    });
  });
});

describe("score — max loss shapes", () => {
  const callSeries: OptionSeries = {
    ticker: "PETR4C28",
    underlying: "PETR4",
    right: "call",
    strike: decimalString("28.00"),
    expiry: "2024-02-01",
    style: "european",
    asOf: "2024-01-01T00:00:00.000Z",
  };

  it("reports unbounded max loss for a naked short call", () => {
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      candles: [stockCandle("2024-01-05", "20.00", "20.00")],
      optionPrices: [optionDayPrice("PETR4C28", "2024-01-05", "4.50")],
    };
    const nakedShortCall: Operation = {
      id: "op-2",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score({ ...baseInput, view, operation: nakedShortCall }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.maxLoss).toBe("unbounded");
    expect(result.value.normalizedPnl).toBeNull();
    expect(result.value.notes).toContainEqual(
      expect.objectContaining({ code: "unbounded_max_loss" }),
    );
  });

  it("reports zero max loss and a zero_max_loss note for a costless stock leg", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const freeStock = stockOperation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("0.00"),
        },
      ],
    });
    const result = score({ ...baseInput, view, operation: freeStock }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.maxLoss).toBe(centavos(0));
    expect(result.value.normalizedPnl).toBeNull();
    expect(result.value.notes).toContainEqual(expect.objectContaining({ code: "zero_max_loss" }));
  });
});

describe("score — invalid inputs", () => {
  it("rejects a horizon outside the calendar", () => {
    const result = score({ ...baseInput, horizon: "2024-02-01" }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "horizon",
      message: "the horizon session is not in the calendar",
    });
  });

  it("rejects a decidedAt not covered by any calendar session", () => {
    const result = score({ ...baseInput, decidedAt: "2023-12-01T00:00:00.000Z" }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "decidedAt",
      message: "no calendar session covers decidedAt",
    });
  });

  it("rejects a horizon before the session of decidedAt", () => {
    const result = score(
      { ...baseInput, decidedAt: "2024-01-05T14:00:00.000Z", horizon: "2024-01-02" },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "horizon",
      message: "the horizon must not be before the session of decidedAt",
    });
  });

  const view: MarketView = {
    ...emptyView,
    candles: [stockCandle("2024-01-05", "13.00", "13.00")],
  };

  it("rejects a realized fill at or before decidedAt", () => {
    const result = score(
      {
        ...baseInput,
        view,
        operation: stockOperation(),
        realizedFills: [
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(10),
            price: decimalString("11.00"),
            session: "2024-01-01",
            at: "2024-01-01T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "realizedFills[0].at",
      message: "a realized fill must be after decidedAt",
    });
  });

  it("rejects a realized fill after the horizon close", () => {
    const result = score(
      {
        ...baseInput,
        view,
        operation: stockOperation(),
        realizedFills: [
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(10),
            price: decimalString("11.00"),
            session: "2024-01-06",
            at: "2024-01-06T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "realizedFills[0].at",
      message: "a realized fill must be at or before the horizon close",
    });
  });

  it("rejects a realized fill whose ticker matches no operation leg", () => {
    const result = score(
      {
        ...baseInput,
        view,
        operation: stockOperation(),
        realizedFills: [
          {
            ticker: "VALE3",
            side: "sell",
            quantity: quantity(10),
            price: decimalString("11.00"),
            session: "2024-01-03",
            at: "2024-01-03T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "realizedFills[0].ticker",
      message: "no operation leg matches this fill's ticker",
    });
  });

  it("rejects a realized fill on the same side as its leg (not closing it)", () => {
    const result = score(
      {
        ...baseInput,
        view,
        operation: stockOperation(),
        realizedFills: [
          {
            ticker: "PETR4",
            side: "buy",
            quantity: quantity(10),
            price: decimalString("11.00"),
            session: "2024-01-03",
            at: "2024-01-03T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "realizedFills[0].side",
      message: "a realized fill must close its leg (opposite side)",
    });
  });

  it("rejects realized fills that close more than the leg's own quantity", () => {
    const result = score(
      {
        ...baseInput,
        view,
        operation: stockOperation(),
        realizedFills: [
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(60),
            price: decimalString("11.00"),
            session: "2024-01-03",
            at: "2024-01-03T14:00:00.000Z",
            costs: centavos(0),
          },
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(60),
            price: decimalString("11.00"),
            session: "2024-01-04",
            at: "2024-01-04T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "realizedFills[1].quantity",
      message: "realized fills close more than the leg's quantity",
    });
  });
});

describe("score — split-factor rebasing (ADR-0014 Q51)", () => {
  it("rebases pnl and maxLoss by the split factor between openedAt and the horizon", () => {
    const view: MarketView = {
      ...emptyView,
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T00:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
      candles: [stockCandle("2024-01-05", "6.50", "6.50")],
    };
    const result = score({ ...baseInput, view, operation: stockOperation() }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // effective quantity 200 @ effective entry 5.00; mark 6.50: (6.50-5.00)*100*200
    expect(result.value.pnl).toBe(centavos(30_000));
    expect(result.value.maxLoss).toBe(centavos(100_000));
    expect(result.value.normalizedPnl).toBe(decimalString("0.300000"));
  });

  it("refuses a factor whose rebased max loss overflows a safe integer of centavos (#344)", () => {
    const view: MarketView = {
      ...emptyView,
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T00:00:00.000Z",
          factor: decimalString("0.000000000001"),
        },
      ],
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const result = score({ ...baseInput, view, operation: stockOperation() }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "operation.legs[0]" });
  });

  it("refuses a realized fill whose rebased P&L overflows a safe integer of centavos (#344)", () => {
    const view: MarketView = {
      ...emptyView,
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-02",
          asOf: "2024-01-02T00:00:00.000Z",
          factor: decimalString("0.0000000001"),
        },
      ],
      candles: [stockCandle("2024-01-05", "10.00", "10.00")],
    };
    const realizedFill: Fill = {
      ticker: "PETR4",
      side: "sell",
      quantity: quantity(100),
      price: decimalString("100.00"),
      session: "2024-01-03",
      at: "2024-01-03T15:00:00.000Z",
      costs: centavos(0),
    };
    const result = score(
      { ...baseInput, view, operation: stockOperation(), realizedFills: [realizedFill] },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatchObject({ code: "invalid_input", path: "view.corporateActions" });
  });

  it("propagates a non-positive corporate-action factor as invalid_input", () => {
    const view: MarketView = {
      ...emptyView,
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T00:00:00.000Z",
          factor: decimalString("0"),
        },
      ],
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const result = score({ ...baseInput, view, operation: stockOperation() }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "corporateActions[].factor",
      message: "a corporate-action factor must be positive",
    });
  });

  it("drops an option leg a corporate-action factor dissolves below one effective unit, instead of refusing the whole score", () => {
    const callSeries: OptionSeries = {
      ticker: "PETR4C28",
      underlying: "PETR4",
      right: "call",
      strike: decimalString("28.00"),
      expiry: "2024-02-01",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T00:00:00.000Z",
          factor: decimalString("1000"),
        },
      ],
      candles: [stockCandle("2024-01-05", "20.00", "20.00")],
      optionPrices: [optionDayPrice("PETR4C28", "2024-01-05", "0.01")],
    };
    const operation: Operation = {
      id: "op-2",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score({ ...baseInput, view, operation }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.maxLoss).toBe(centavos(0));
    expect(result.value.notes).toContainEqual(expect.objectContaining({ code: "zero_max_loss" }));
  });
});

describe("score — leg fully closed by realized fills", () => {
  it("marks nothing to the horizon close once realized fills close the whole leg", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "999.00", "999.00")],
    };
    const result = score(
      {
        ...baseInput,
        view,
        operation: stockOperation(),
        realizedFills: [
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(100),
            price: decimalString("11.00"),
            session: "2024-01-03",
            at: "2024-01-03T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // (11.00 - 10.00) * 100 * 100, the out-of-range horizon close never read
    expect(result.value.pnl).toBe(centavos(10_000));
  });
});

describe("score — missing market data for max loss", () => {
  it("is missing_instrument when the underlying has no spot at the horizon close", () => {
    const result = score({ ...baseInput, operation: stockOperation() }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({ code: "missing_instrument", ticker: "PETR4" });
  });

  it("is missing_instrument when an option leg's series cannot be resolved", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "20.00", "20.00")],
    };
    const operation: Operation = {
      id: "op-2",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "sell",
          ticker: "PETR4C28",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score({ ...baseInput, view, operation }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({ code: "missing_instrument", ticker: "PETR4C28" });
  });
});

describe("score — thesis basis from a missed counterfactual", () => {
  it("is insufficient_data for operation_pnl_positive when do_not_enter never gets a counterfactual fill", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [],
      quotes: [
        {
          ticker: "PETR4",
          asOf: "2024-01-01T21:00:00.000Z",
          last: decimalString("10.00"),
          bid: null,
          ask: null,
        },
      ],
    };
    const result = score(
      {
        ...baseInput,
        view,
        subject: "do_not_enter",
        operation: stockOperation(),
        claim: { kind: "operation_pnl_positive" },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("insufficient_data");
  });
});

describe("score — remaining coverage: view integrity, coherence, short legs, unresolved exits", () => {
  it("propagates a view-integrity error (duplicate calendar date)", () => {
    const view: MarketView = {
      ...emptyView,
      calendar: [...calendar, calendar[0] as (typeof calendar)[number]],
    };
    const result = score({ ...baseInput, view, operation: stockOperation() }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("propagates a view-integrity error (two corporate-action rows sharing a (ticker, exDate))", () => {
    const view: MarketView = {
      ...emptyView,
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-05",
          asOf: "2024-01-05T13:00:00.000Z",
          factor: decimalString("0.5"),
        },
        {
          ticker: "PETR4",
          exDate: "2024-01-05",
          asOf: "2024-01-05T13:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
    };
    const result = score({ ...baseInput, view, operation: stockOperation() }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "view.corporateActions",
      message: "duplicate corporate action for PETR4|2024-01-05",
    });
  });

  it("propagates an operation-coherence error (a stock leg's ticker must match the underlying)", () => {
    const badOperation = stockOperation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "VALE3",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
    });
    const result = score({ ...baseInput, operation: badOperation }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("measures the max loss on the whole units a 10% bonus stored at 8 decimals gives (#505)", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "10.00", "10.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-05",
          asOf: "2024-01-05T13:00:00.000Z",
          factor: decimalString("0.90909091"),
        },
      ],
    };
    const operation = stockOperation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("11.00"),
        },
      ],
    });
    const result = score({ ...baseInput, view, operation }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ maxLoss: centavos(110_000) });
  });

  it("computes pnl for a short stock leg closed partly by a realized fill", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "9.00", "9.00")],
    };
    const shortOperation = stockOperation({
      legs: [
        {
          role: "stock",
          side: "sell",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("10.00"),
        },
      ],
    });
    const result = score(
      {
        ...baseInput,
        view,
        operation: shortOperation,
        realizedFills: [
          {
            ticker: "PETR4",
            side: "buy",
            quantity: quantity(40),
            price: decimalString("8.00"),
            session: "2024-01-03",
            at: "2024-01-03T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // fill: (8.00-10.00)*(-1)*100*40 = 8000; remaining: (9.00-10.00)*(-1)*100*60 = 6000
    expect(result.value.pnl).toBe(centavos(14_000));
  });

  it("marks the counterfactual to the horizon close when the exit signal fires but cannot fill before the horizon", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [
        stockCandle("2024-01-02", "10.00", "10.00"),
        stockCandle("2024-01-03", "10.00", "10.00"),
        stockCandle("2024-01-04", "10.00", "10.00"),
        stockCandle("2024-01-05", "10.00", "16.00"),
      ],
    };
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
      legs: [{ role: "stock", side: "buy", ratio: 1 }],
    };
    const strategyWithExit: StrategyVersion = {
      id: "v1",
      definition: {
        name: "test",
        timeframe: "D1",
        structureId: "stock",
        strikes: [],
        sizing: { kind: "fixed_fractional", fraction: decimalString("0.5") },
        entry: alwaysTrue,
        exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
        adjustments: [],
      },
      structure: stockStructure,
    };
    const result = score(
      {
        ...baseInput,
        view,
        horizon: "2024-01-05",
        subject: "do_not_enter",
        operation: stockOperation(),
        origin: { kind: "signal", strategy: strategyWithExit },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // exit fires at the session-5 close but there is no later session to fill it before the
    // horizon; the position is marked to the horizon close (16.00) instead.
    expect(result.value.counterfactualPnl).toBe(centavos(60_000));
  });
});

describe("score — look-ahead guard between decidedAt and the horizon close (ADR-0014 Q54)", () => {
  it("rejects decidedAt after the horizon session close on the same date", () => {
    const result = score(
      { ...baseInput, decidedAt: "2024-01-05T22:00:00.000Z", horizon: "2024-01-05" },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "horizon",
      message:
        "the horizon session close must be strictly after decidedAt; it would otherwise be scored on a close already public at decision time",
    });
  });
});

describe("score — settlement at expiry for the taken-operation path (ADR-0014 Q41)", () => {
  const callSeries: OptionSeries = {
    ticker: "PETR4C28",
    underlying: "PETR4",
    right: "call",
    strike: decimalString("28.00"),
    expiry: "2024-01-05",
    style: "european",
    asOf: "2024-01-01T00:00:00.000Z",
  };

  function longCallOperation(entryPrice: string): Operation {
    return {
      id: "op-call",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString(entryPrice),
        },
      ],
      expiry: "2024-01-05",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
  }

  it("settles a long call OTM at expiry at zero, ignoring a stale last trade", () => {
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      candles: [stockCandle("2024-01-05", "20.00", "20.00")],
      optionPrices: [optionDayPrice("PETR4C28", "2024-01-03", "0.30")],
    };
    const result = score(
      { ...baseInput, view, horizon: "2024-01-05", operation: longCallOperation("2.00") },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // OTM at expiry (strike 28.00 > close 20.00): settles at zero, the stale last trade of
    // 0.30 is never read; (0 - 2.00) * 100 * 1
    expect(result.value.pnl).toBe(centavos(-200));
  });

  it("settles a long call ITM at expiry at intrinsic value", () => {
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      candles: [stockCandle("2024-01-05", "33.00", "33.00")],
    };
    const result = score(
      { ...baseInput, view, horizon: "2024-01-05", operation: longCallOperation("2.00") },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // ITM at expiry: intrinsic = 33.00 - 28.00 = 5.00; (5.00 - 2.00) * 100 * 1
    expect(result.value.pnl).toBe(centavos(300));
  });

  it("caps a settled option leg's factor window at its own expiry: a split ex-dated after expiry never rebases it a second time", () => {
    const expiredSeries: OptionSeries = { ...callSeries, expiry: "2024-01-03" };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [expiredSeries],
      candles: [stockCandle("2024-01-03", "30.00", "30.00")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-04",
          asOf: "2024-01-04T13:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
    };
    const result = score(
      {
        ...baseInput,
        view,
        horizon: "2024-01-05",
        operation: { ...longCallOperation("2.00"), expiry: "2024-01-03" },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Intrinsic at expiry (28.00 strike, 30.00 close) = 2.00, exactly the entry premium: the
    // split ex-dated the day after expiry must never rebase a leg that no longer exists by
    // then, or (2.00 / 0.5 - 2.00 * 0.5) * 100 * 1 would wrongly show a R$200 gain.
    expect(result.value.pnl).toBe(centavos(0));
  });

  it("carries a kept stock leg to the horizon close alongside a settled option leg (covered call)", () => {
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      candles: [stockCandle("2024-01-05", "33.00", "33.00")],
    };
    const coveredCall: Operation = {
      id: "op-covered",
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
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: "2024-01-05",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score(
      { ...baseInput, view, horizon: "2024-01-05", operation: coveredCall },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // stock leg kept, marked at the horizon close: (33.00 - 30.00) * 100 * 100 = 30000
    // call leg assigned at intrinsic 5.00: (5.00 - 1.00) * (-1) * 100 * 1 = -400
    expect(result.value.pnl).toBe(centavos(29_600));
  });
});

// ADR-0063 / #307: settlement at an index close of 185 000 against a 183 000 strike pays
// R$ 20,00 per contract (2 000 points x R$ 0,01/point), not 2 000 reais.
describe("score — settlement at expiry for an index option's priceFactor (#307)", () => {
  // Real B3 index options are always cash-settled (ADR-0063, #307 review round 2): a
  // priceFactor other than 1 on a physically-settled series is now a named invalid_input.
  const ibovaSeries: OptionSeries = {
    ticker: "IBOVA183",
    underlying: "IBOV",
    right: "call",
    strike: decimalString("183000"),
    expiry: "2024-01-05",
    style: "european",
    asOf: "2024-01-01T00:00:00.000Z",
    priceFactor: decimalString("100"),
    settlementStyle: "cash",
  };

  function ibovCandle(session: string, close: string): Candle {
    return {
      ticker: "IBOV",
      timeframe: "D1",
      session,
      asOf: `${session}T21:00:00.000Z`,
      open: decimalString(close),
      high: decimalString(close),
      low: decimalString(close),
      close: decimalString(close),
      tradedQuantity: 1,
    };
  }

  function longIbovaOperation(entryPrice: string): Operation {
    return {
      id: "op-ibova",
      underlying: "IBOV",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "IBOVA183",
          quantity: quantity(1),
          entryPrice: decimalString(entryPrice),
        },
      ],
      expiry: "2024-01-05",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
  }

  it("settles a long index-option call at expiry at R$ 20,00 intrinsic, not 2 000 points", () => {
    const view: MarketView = {
      ...emptyView,
      optionSeries: [ibovaSeries],
      quotes: [
        {
          ticker: "IBOV",
          asOf: "2024-01-05T21:00:00.000Z",
          last: decimalString("185000"),
          bid: null,
          ask: null,
        },
      ],
      candles: [ibovCandle("2024-01-05", "185000")],
    };
    const result = score(
      { ...baseInput, view, horizon: "2024-01-05", operation: longIbovaOperation("193.05") },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Intrinsic = (185000 - 183000) / 100 = 20.00; (20.00 - 193.05) * 100 * 1
    expect(result.value.pnl).toBe(centavos(-17305));
  });

  it("rejects a non-positive series priceFactor as invalid_input (max-loss computation)", () => {
    const view: MarketView = {
      ...emptyView,
      optionSeries: [{ ...ibovaSeries, priceFactor: decimalString("0") }],
      quotes: [
        {
          ticker: "IBOV",
          asOf: "2024-01-05T21:00:00.000Z",
          last: decimalString("185000"),
          bid: null,
          ask: null,
        },
      ],
      candles: [ibovCandle("2024-01-05", "185000")],
    };
    const result = score(
      { ...baseInput, view, horizon: "2024-01-05", operation: longIbovaOperation("193.05") },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
    expect(result.error).toMatchObject({ message: "a series price factor must be positive" });
  });
});

describe("score — a stock leg left once realized fills close every option leg (ADR-0022)", () => {
  it("marks the stock leg to the horizon close instead of settling a stock-only remainder", () => {
    const putSeries: OptionSeries = {
      ticker: "PETR4P28",
      underlying: "PETR4",
      right: "put",
      strike: decimalString("28.00"),
      expiry: "2024-01-05",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [putSeries],
      candles: [stockCandle("2024-01-05", "25.00", "25.00")],
    };
    const assignedPut: Operation = {
      id: "op-assigned-put",
      underlying: "PETR4",
      legs: [
        {
          role: "put",
          side: "sell",
          ticker: "PETR4P28",
          quantity: quantity(100),
          entryPrice: decimalString("1.00"),
        },
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          entryPrice: decimalString("28.00"),
        },
      ],
      expiry: "2024-01-05",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const closedAtZero: Fill = {
      ticker: "PETR4P28",
      side: "buy",
      quantity: quantity(100),
      price: decimalString("0"),
      session: "2024-01-05",
      at: "2024-01-05T21:00:00.000Z",
      costs: centavos(0),
    };
    const result = score(
      {
        ...baseInput,
        view,
        horizon: "2024-01-05",
        operation: assignedPut,
        realizedFills: [closedAtZero],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // put premium realized at zero: (0 - 1.00) * (-1) * 100 * 100 = 10000
    // delivered stock marked at the horizon close: (25.00 - 28.00) * 100 * 100 = -30000
    expect(result.value.pnl).toBe(centavos(-20_000));
  });
});

describe("score — a leg with no visible price is insufficient_data, never marked at entry (ADR-0014 Q54)", () => {
  it("is insufficient_data when a remaining leg has no visible market price", () => {
    const callSeries: OptionSeries = {
      ticker: "PETR4C28",
      underlying: "PETR4",
      right: "call",
      strike: decimalString("28.00"),
      expiry: "2024-02-01",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      candles: [stockCandle("2024-01-05", "20.00", "20.00")],
    };
    const operation: Operation = {
      id: "op-nc",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-02-01",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score({ ...baseInput, view, operation }, provenanceBase);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "insufficient_data",
      needed: {
        from: "2024-01-05T13:00:00.000Z",
        to: "2024-01-05T21:00:00.000Z",
        instruments: ["PETR4C28"],
        timeframes: ["D1"],
        collections: ["optionPrices"],
      },
    });
  });
});

describe("score — cost symmetry (ADR-0014 Q54)", () => {
  const costModel: CostModel = {
    b3FeeRate: decimalString("0.0005"),
    brokerage: { stockPerOrder: centavos(500), optionPerOrder: centavos(0) },
    optionSlippageRate: decimalString("0"),
    incomeTaxRate: decimalString("0"),
    monthlyStockSalesExemption: centavos(0),
  };

  it("subtracts entry costs from the taken-operation pnl on the same fill-cost model as the counterfactual", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const result = score(
      { ...baseInput, view, costModel, operation: stockOperation() },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // gross mark: (13.00 - 10.00) * 100 * 100 = 30000
    // entry costs: gross 10.00*100*100=100000; b3Fee 100000*0.0005=50; brokerage 500; total 550
    expect(result.value.pnl).toBe(centavos(29_450));
    expect(result.value.maxLoss).toBe(centavos(100_000));
    expect(result.value.normalizedPnl).toBe(decimalString("0.294500"));
  });
});

describe("score — operation_pnl_positive held=false fixtures (ADR-0014 Q54)", () => {
  it("does not hold for a losing taken operation", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "8.00", "8.00")],
    };
    const claim: ThesisClaim = { kind: "operation_pnl_positive" };
    const result = score(
      { ...baseInput, view, claim, operation: stockOperation(), confidence: confidence("0.7") },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // (8.00 - 10.00) * 100 * 100 = -20000
    expect(result.value.pnl).toBe(centavos(-20_000));
    expect(result.value.thesis).toMatchObject({ claim, held: false });
  });

  it("does not hold for a losing counterfactual", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [
        stockCandle("2024-01-02", "10.00", "10.00"),
        stockCandle("2024-01-05", "7.00", "7.00"),
      ],
    };
    const claim: ThesisClaim = { kind: "operation_pnl_positive" };
    const result = score(
      {
        ...baseInput,
        view,
        claim,
        subject: "do_not_enter",
        operation: stockOperation(),
        origin: { kind: "manual" },
        confidence: confidence("0.7"),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // entry fill at the session-2 open (10.00); marked at the horizon close (7.00):
    // (7.00 - 10.00) * 100 * 100
    expect(result.value.counterfactualPnl).toBe(centavos(-30_000));
    expect(result.value.thesis).toMatchObject({ claim, held: false });
  });
});

describe("score — counterfactual settlement at expiry for a signal origin (ADR-0014 Q40/Q41)", () => {
  it("settles the counterfactual at expiry when no exit rule ever fires before it", () => {
    const callSeries: OptionSeries = {
      ticker: "PETR4C28",
      underlying: "PETR4",
      right: "call",
      strike: decimalString("28.00"),
      expiry: "2024-01-06",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      optionPrices: [optionDayPrice("PETR4C28", "2024-01-02", "2.00")],
      candles: [stockCandle("2024-01-06", "20.00", "20.00")],
    };
    const callStructure: Structure = {
      id: "call",
      name: "Long call",
      expiry: "shared",
      legs: [{ role: "call", side: "buy", ratio: 1, strikeRank: 1 }],
    };
    const alwaysTrue: Condition = {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimalString("0") },
    };
    const strategy: StrategyVersion = {
      id: "v1",
      definition: {
        name: "test",
        timeframe: "D1",
        structureId: "call",
        strikes: [{ kind: "nearest", price: decimalString("28.00") }],
        expiry: { kind: "business_days", min: 1, max: 60 },
        sizing: { kind: "fixed_fractional", fraction: decimalString("0.5") },
        entry: alwaysTrue,
        exit: [],
        adjustments: [],
      },
      structure: callStructure,
    };
    const operation: Operation = {
      id: "op-call",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-06",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const claim: ThesisClaim = { kind: "operation_pnl_positive" };
    const result = score(
      {
        ...baseInput,
        view,
        claim,
        horizon: "2024-01-06",
        subject: "do_not_enter",
        operation,
        origin: { kind: "signal", strategy },
        confidence: confidence("0.7"),
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // entry fill at the session-2 average (2.00, no slippage); OTM at expiry (strike 28.00 >
    // close 20.00): settles at zero; (0 - 2.00) * 100 * 1
    expect(result.value.counterfactualPnl).toBe(centavos(-200));
    expect(result.value.thesis).toMatchObject({ claim, held: false });
  });
});

describe("score — counterfactual settlement at expiry for a manual origin (ADR-0014 Q41/Q54)", () => {
  const callSeries: OptionSeries = {
    ticker: "PETR4C28",
    underlying: "PETR4",
    right: "call",
    strike: decimalString("28.00"),
    expiry: "2024-01-06",
    style: "european",
    asOf: "2024-01-01T00:00:00.000Z",
  };

  const costModel: CostModel = {
    b3FeeRate: decimalString("0"),
    brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(150) },
    optionSlippageRate: decimalString("0"),
    incomeTaxRate: decimalString("0"),
    monthlyStockSalesExemption: centavos(0),
  };

  function callOperation(): Operation {
    return {
      id: "op-call",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-06",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
  }

  it("settles the counterfactual at expiry OTM, never reading the stale post-expiry trade", () => {
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      optionPrices: [
        optionDayPrice("PETR4C28", "2024-01-02", "2.00"),
        optionDayPrice("PETR4C28", "2024-01-06", "0.30"),
      ],
      candles: [stockCandle("2024-01-06", "20.00", "20.00")],
    };
    const result = score(
      {
        ...baseInput,
        view,
        costModel,
        horizon: "2024-01-06",
        subject: "do_not_enter",
        operation: callOperation(),
        origin: { kind: "manual" },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // entry fill at the session-2 average (2.00); OTM at expiry (strike 28.00 > close 20.00):
    // settles at zero intrinsic value; (0 - 2.00) * 100 * 1 = -200, minus entry costs
    // (b3Fee 0 + optionPerOrder 150) = -350. The 0.30 trade on the expiry session, which
    // markLegsToHorizon would have wrongly read before the fix, is never consulted.
    expect(result.value.counterfactualPnl).toBe(centavos(-350));
  });

  it("settles the counterfactual at expiry ITM", () => {
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      optionPrices: [
        optionDayPrice("PETR4C28", "2024-01-02", "2.00"),
        optionDayPrice("PETR4C28", "2024-01-06", "0.30"),
      ],
      candles: [stockCandle("2024-01-06", "35.00", "35.00")],
    };
    const result = score(
      {
        ...baseInput,
        view,
        costModel,
        horizon: "2024-01-06",
        subject: "do_not_enter",
        operation: callOperation(),
        origin: { kind: "manual" },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // ITM at expiry: intrinsic 35.00 - 28.00 = 7.00; (7.00 - 2.00) * 100 * 1 = 500, minus
    // entry costs 150 = 350
    expect(result.value.counterfactualPnl).toBe(centavos(350));
  });
});

describe("score — counterfactual settlement at expiry for a signal origin whose exit fires but never fills (ADR-0014 Q41/Q54)", () => {
  it("settles at expiry instead of marking a stale post-signal option trade", () => {
    const callSeries: OptionSeries = {
      ticker: "PETR4C28",
      underlying: "PETR4",
      right: "call",
      strike: decimalString("28.00"),
      expiry: "2024-01-06",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      optionPrices: [
        optionDayPrice("PETR4C28", "2024-01-02", "2.00"),
        optionDayPrice("PETR4C28", "2024-01-04", "4.00"),
      ],
      candles: [
        stockCandle("2024-01-02", "20.00", "20.00"),
        stockCandle("2024-01-03", "20.00", "20.00"),
        stockCandle("2024-01-04", "20.00", "20.00"),
        stockCandle("2024-01-05", "20.00", "20.00"),
        stockCandle("2024-01-06", "20.00", "20.00"),
      ],
    };
    const callStructure: Structure = {
      id: "call",
      name: "Long call",
      expiry: "shared",
      legs: [{ role: "call", side: "buy", ratio: 1, strikeRank: 1 }],
    };
    const alwaysTrue: Condition = {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimalString("0") },
    };
    const strategy: StrategyVersion = {
      id: "v1",
      definition: {
        name: "test",
        timeframe: "D1",
        structureId: "call",
        strikes: [{ kind: "nearest", price: decimalString("28.00") }],
        expiry: { kind: "business_days", min: 1, max: 60 },
        sizing: { kind: "fixed_fractional", fraction: decimalString("0.5") },
        entry: alwaysTrue,
        exit: [{ kind: "profit_target", fractionOfPremium: decimalString("0.5") }],
        adjustments: [],
      },
      structure: callStructure,
    };
    const operation: Operation = {
      id: "op-call",
      underlying: "PETR4",
      legs: [
        {
          role: "call",
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-06",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score(
      {
        ...baseInput,
        view,
        horizon: "2024-01-06",
        subject: "do_not_enter",
        operation,
        origin: { kind: "signal", strategy },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // entry fill at session-2 average (2.00); the profit_target exit fires on session-4
    // (average 4.00, a 100% gain against the 50% threshold) but there is no later optionPrice
    // to fill the exit before the horizon. The operation's own expiry (2024-01-06) is on the
    // horizon session, so the fallback settles rather than marking the session-4 trade as if
    // it were still fresh: OTM at expiry (strike 28.00 > close 20.00) settles at zero;
    // (0 - 2.00) * 100 * 1 = -200, zero entry costs on the default cost model.
    expect(result.value.counterfactualPnl).toBe(centavos(-200));
  });
});

describe("score — stale mark note names the ticker and session (ADR-0014 Q42/Q54)", () => {
  it("notes a taken-operation mark carried forward from an earlier session", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-03", "11.00", "11.00")],
    };
    const result = score({ ...baseInput, view, operation: stockOperation() }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.notes).toContainEqual({
      code: "stale_price",
      message:
        "PETR4 marked at its last trade on 2024-01-03 (ADR-0014 Q42), not a fresh price for the horizon",
    });
  });

  it("rescales a stale pre-split mark exactly (#273), no phantom pnl from an odd-centavo close", () => {
    const view: MarketView = {
      ...emptyView,
      // PETR4 never trades again after 2024-01-03; the split's own ex-date and the horizon
      // both fall strictly after it, so markLegsToHorizon reads this same stale row.
      candles: [stockCandle("2024-01-03", "10.05", "10.05")],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-04",
          asOf: "2024-01-04T13:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
    };
    const result = score({ ...baseInput, view, operation: stockOperation() }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Rescaled mark: 10.05 × 0.5 = 5.025 (exact); effective entry 10.00 × 0.5 = 5.00; effective
    // quantity 100 / 0.5 = 200. pnl = (5.025 − 5.00) × 100 × 200 = 500 centavos. An unrescaled
    // mark (the pre-fix bug) would read (10.05 − 5.00) × 100 × 200 = 101 000 — more than 200×
    // the correct figure.
    expect(result.value.pnl).toBe(centavos(500));
    // #279: the rescale itself is named, once, beside the per-leg stale note.
    expect(
      result.value.notes.filter((n) => n.code === "stale_price_across_corporate_action"),
    ).toHaveLength(1);
  });

  it("notes a kept stock leg settled alongside an expiring option leg when its own mark is stale", () => {
    const callSeries: OptionSeries = {
      ticker: "PETR4C28",
      underlying: "PETR4",
      right: "call",
      strike: decimalString("28.00"),
      expiry: "2024-01-03",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    // The expiry session (2024-01-03) carries the operation's only candle, strictly earlier
    // than the horizon (2024-01-05): `proposeSettlement` reads it fine (it needs a candle
    // exactly on the expiry date), but the `kept` stock leg's own mark, resolved at the
    // horizon close by the same latest-visible ladder, is stale for that later horizon.
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      candles: [stockCandle("2024-01-03", "33.00", "33.00")],
    };
    const coveredCall: Operation = {
      id: "op-covered",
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
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("1.00"),
        },
      ],
      expiry: "2024-01-03",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score(
      { ...baseInput, view, horizon: "2024-01-05", operation: coveredCall },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // stock leg kept, marked at the last visible close (2024-01-03, stale for a 2024-01-05
    // horizon): (33.00 - 30.00) * 100 * 100 = 30000
    // call leg assigned at intrinsic 5.00: (5.00 - 1.00) * (-1) * 100 * 1 = -400
    expect(result.value.pnl).toBe(centavos(29_600));
    expect(result.value.notes).toContainEqual({
      code: "stale_price",
      message:
        "PETR4 marked at its last trade on 2024-01-03 (ADR-0014 Q42), not a fresh price for the horizon",
    });
  });
});

describe("score — realized fills matched by ticker and side, rebased by the split factor (ADR-0014 Q51/Q54)", () => {
  it("rejects an ambiguous fill when two legs share the same ticker and side", () => {
    const view: MarketView = {
      ...emptyView,
      candles: [stockCandle("2024-01-05", "13.00", "13.00")],
    };
    const twoLegOperation = stockOperation({
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(50),
          entryPrice: decimalString("10.00"),
        },
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(50),
          entryPrice: decimalString("10.00"),
        },
      ],
    });
    const result = score(
      {
        ...baseInput,
        view,
        operation: twoLegOperation,
        realizedFills: [
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(10),
            price: decimalString("11.00"),
            session: "2024-01-03",
            at: "2024-01-03T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "realizedFills[0].ticker",
      message:
        "two operation legs share this fill's ticker and side; the fill cannot be matched unambiguously",
    });
  });

  it("rebases a realized fill's entry basis by the split factor visible through the fill's own session", () => {
    const view: MarketView = {
      ...emptyView,
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T00:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
      candles: [stockCandle("2024-01-05", "6.50", "6.50")],
    };
    const result = score(
      {
        ...baseInput,
        view,
        operation: stockOperation(),
        realizedFills: [
          {
            ticker: "PETR4",
            side: "sell",
            quantity: quantity(50),
            price: decimalString("6.00"),
            session: "2024-01-04",
            at: "2024-01-04T14:00:00.000Z",
            costs: centavos(0),
          },
        ],
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // effective entry 5.00 (10.00 * 0.5 factor visible through the fill's own session);
    // fill: effective quantity 50 / 0.5 = 100: (6.00 - 5.00) * 100 * 100 = 10000
    // remaining 50 nominal marked at the horizon close (6.50): effective quantity 100,
    // (6.50 - 5.00) * 100 * 100 = 15000
    expect(result.value.pnl).toBe(centavos(25_000));
  });
});

describe("a non-stock leg's quantity window stops at its own expiry", () => {
  it("does not rebase a short put's quantity by a factor ex-dated after its own expiry, even though the horizon is later still", () => {
    const putSeries: OptionSeries = {
      ticker: "PETR4P28",
      underlying: "PETR4",
      right: "put",
      strike: decimalString("28.00"),
      expiry: "2024-01-03",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [putSeries],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-04",
          asOf: "2024-01-04T00:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
      candles: [
        stockCandle("2024-01-03", "30.00", "30.00"),
        stockCandle("2024-01-05", "30.00", "30.00"),
      ],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "put",
          side: "sell",
          ticker: "PETR4P28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-03",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score({ ...baseInput, view, operation }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Pre-fix, the uncapped window (openedAt..horizon) picked up the 0.5 factor even though the
    // leg had already expired the day before its ex-date, doubling the effective quantity and
    // the strike's own notional in the max-loss formula (maxLoss 5400, normalizedPnl 0.037037).
    // Capped at the leg's own expiry (), the factor never applies.
    expect(result.value.maxLoss).toBe(centavos(2600));
    expect(result.value.normalizedPnl).toBe(decimalString("0.076923"));
  });

  it("holds for a vertical put spread too: each leg's own expiry caps its quantity window independently of the horizon", () => {
    const shortPutSeries: OptionSeries = {
      ticker: "PETR4P28",
      underlying: "PETR4",
      right: "put",
      strike: decimalString("28.00"),
      expiry: "2024-01-03",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const longPutSeries: OptionSeries = {
      ticker: "PETR4P24",
      underlying: "PETR4",
      right: "put",
      strike: decimalString("24.00"),
      expiry: "2024-01-03",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [shortPutSeries, longPutSeries],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-04",
          asOf: "2024-01-04T00:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
      candles: [
        stockCandle("2024-01-03", "30.00", "30.00"),
        stockCandle("2024-01-05", "30.00", "30.00"),
      ],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "put",
          side: "sell",
          ticker: "PETR4P28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
        {
          role: "put",
          side: "buy",
          ticker: "PETR4P24",
          quantity: quantity(1),
          entryPrice: decimalString("0.50"),
        },
      ],
      expiry: "2024-01-03",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score({ ...baseInput, view, operation }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Both legs are unrebased (the factor ex-dates after this spread's own expiry): the spread's
    // max loss is the strike width minus the net credit, at nominal quantity 1 — (28.00 - 24.00
    // - 1.50) x 100 = 250 centavos. Pre-fix, both legs' quantities doubled (entry prices halved
    // to match), skewing this same max loss to 650.
    expect(result.value.maxLoss).toBe(centavos(250));
  });
});

describe("score — a factor ex-dated exactly on a leg's own expiry (the series' own last session) derives stably, even read from a later horizon", () => {
  it("derives the strike and flags it, even though the operation already settled before the horizon", () => {
    const putSeries: OptionSeries = {
      ticker: "PETR4P28",
      underlying: "PETR4",
      right: "put",
      strike: decimalString("28.00"),
      expiry: "2024-01-03",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [putSeries],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-03",
          asOf: "2024-01-03T00:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
      candles: [
        stockCandle("2024-01-03", "15.00", "15.00"),
        stockCandle("2024-01-05", "15.00", "15.00"),
      ],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "put",
          side: "sell",
          ticker: "PETR4P28",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-03",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score({ ...baseInput, view, operation }, provenanceBase);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // A factor ex-dated exactly on the leg's own expiry (the series' own last session) can
    // never get an epoch of its own, since the series ceases to exist at that very session:
    // the strike derives (28.00 x 0.5 = 14.00), with confidence, no matter how much later the
    // horizon reads it from. Pre-fix, comparing against the uncapped horizon session (01-05)
    // instead of `through = min(atSession, expiry)` read this as "unconfirmed" and left the
    // strike at 28.00 (maxLoss 540000, normalizedPnl 0.037037).
    expect(result.value.maxLoss).toBe(centavos(260000));
    expect(result.value.normalizedPnl).toBe(decimalString("0.076923"));
    expect(result.value.notes).toContainEqual(
      expect.objectContaining({ code: "option_strike_derived_across_corporate_action" }),
    );
    // this same leg/session is read twice (once by
    // `buildEntryPricedLegs` for maxLoss, once by `settlementPnl` for pnl) — the note must
    // still appear exactly once, never duplicated.
    expect(
      result.value.notes.filter((n) => n.code === "option_strike_derived_across_corporate_action"),
    ).toHaveLength(1);
  });

  it("the do_not_enter counterfactual path also dedupes its own strike-adjustment note, taken from a settled counterfactual close", () => {
    const putSeries: OptionSeries = {
      ticker: "PETR4P28",
      underlying: "PETR4",
      right: "put",
      strike: decimalString("28.00"),
      expiry: "2024-01-06",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [putSeries],
      corporateActions: [
        {
          ticker: "PETR4",
          exDate: "2024-01-06",
          asOf: "2024-01-06T00:00:00.000Z",
          factor: decimalString("0.5"),
        },
      ],
      optionPrices: [optionDayPrice("PETR4P28", "2024-01-02", "2.00")],
      candles: [stockCandle("2024-01-06", "15.00", "15.00")],
    };
    const operation: Operation = {
      id: "op-1",
      underlying: "PETR4",
      legs: [
        {
          role: "put",
          side: "sell",
          ticker: "PETR4P28",
          quantity: quantity(100),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-06",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score(
      {
        ...baseInput,
        view,
        operation,
        subject: "do_not_enter",
        horizon: "2024-01-06",
        origin: { kind: "manual" },
      },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const adjustmentCodes = new Set([
      "option_strike_derived_across_corporate_action",
      "option_strike_unadjusted_across_corporate_action",
    ]);
    const codes = result.value.notes.filter((n) => adjustmentCodes.has(n.code)).map((n) => n.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe("score — dedup is narrowed to the two strike-adjustment codes alone", () => {
  it("keeps both legs' own stale_price notes on a two-leg operation, never collapsing the second leg's note into the first's", () => {
    // `stale_price` is parameterized per leg (ticker and session in the message): deduping by
    // code alone, as the two strike-adjustment codes once were, silently dropped every stale
    // leg after the first.
    const callSeries: OptionSeries = {
      ticker: "PETR4C28",
      underlying: "PETR4",
      right: "call",
      strike: decimalString("28.00"),
      expiry: "2024-01-09",
      style: "european",
      asOf: "2024-01-01T00:00:00.000Z",
    };
    const view: MarketView = {
      ...emptyView,
      optionSeries: [callSeries],
      candles: [stockCandle("2024-01-03", "10.00", "10.00")],
      optionPrices: [optionDayPrice("PETR4C28", "2024-01-02", "2.00")],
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
          side: "buy",
          ticker: "PETR4C28",
          quantity: quantity(1),
          entryPrice: decimalString("2.00"),
        },
      ],
      expiry: "2024-01-09",
      openedAt: "2024-01-01",
      strategyVersionId: null,
      rolledFrom: null,
    };
    const result = score(
      { ...baseInput, view, operation, subject: "hold", horizon: "2024-01-05" },
      provenanceBase,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const staleNotes = result.value.notes.filter((n) => n.code === "stale_price");
    expect(staleNotes).toHaveLength(2);
    expect(staleNotes.map((n) => n.message)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("PETR4 marked at its last trade on 2024-01-03"),
        expect.stringContaining("PETR4C28 marked at its last trade on 2024-01-02"),
      ]),
    );
  });
});

describe("score — Brier score bounds (property)", () => {
  it("is always within [0, 1] for any confidence in [0, 1] and either claim outcome", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.boolean(),
        (confidenceMicros, wantHeld) => {
          const confidenceValue = confidenceMicros / 1_000_000;
          const view: MarketView = {
            ...emptyView,
            candles: [stockCandle("2024-01-05", "13.00", "13.00")],
          };
          const claim: ThesisClaim = wantHeld
            ? { kind: "close_above", instrument: "PETR4", level: decimalString("12.00") }
            : { kind: "close_below", instrument: "PETR4", level: decimalString("12.00") };
          const result = score(
            { ...baseInput, view, claim, confidence: confidence(confidenceValue.toFixed(6)) },
            provenanceBase,
          );
          if (!result.ok || result.value.thesis.claim === null)
            throw new Error("expected a scored claim");
          const brier = Number(result.value.thesis.brier);
          expect(brier).toBeGreaterThanOrEqual(0);
          expect(brier).toBeLessThanOrEqual(1);
          expect(result.value.thesis.held).toBe(wantHeld);
        },
      ),
    );
  });
});
