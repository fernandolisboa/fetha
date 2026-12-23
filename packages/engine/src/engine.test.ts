import { describe, expect, it } from "vitest";
import { engine } from "./engine";
import type {
  AssetReadingInput,
  ChartReadingOutcomesInput,
  ChartReadingsInput,
  DataWindowInput,
  Engine,
  EvaluateStrategyInput,
  ExchangeRateReadingInput,
  ExpectedRangeInput,
  IndicatorsInput,
  MarkForexAccountInput,
  MarkToMarketInput,
  Operation,
  ProposeRebalanceInput,
  PriceForexOperationInput,
  ProposeSettlementInput,
  RunBacktestInput,
  RunForexBacktestInput,
  ScoreInput,
  StrategyVersion,
} from "./api";
import type { ForexUnits, MinorUnits } from "@fetha/contracts";
import { ENGINE_VERSION } from "./api";
import { randomWalkMarket, sessionAt } from "./test/chart-fixture";
import { centavos, confidence, decimalString, quantity } from "./test/support";

const emptyView: IndicatorsInput["view"] = {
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

const strategy: StrategyVersion = {
  id: "v1",
  definition: {
    name: "test",
    timeframe: "D1",
    entry: {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "constant", value: decimalString("0") },
    },
    structureId: "stock",
    strikes: [],
    sizing: { kind: "fixed_fractional", fraction: decimalString("0.1") },
    exit: [],
    adjustments: [],
  },
  structure: {
    id: "stock",
    name: "Stock",
    expiry: "shared",
    legs: [{ role: "stock", side: "buy", ratio: 1 }],
  },
};

const fixedRiskStrategy: StrategyVersion = {
  ...strategy,
  definition: {
    ...strategy.definition,
    sizing: { kind: "fixed_risk", fraction: decimalString("0.1") },
  },
};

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
  openedAt: "2024-01-01",
  strategyVersionId: null,
  rolledFrom: null,
};

describe("engine", () => {
  it("satisfies the Engine interface", () => {
    const _typeCheck: Engine = engine;
    expect(_typeCheck).toBe(engine);
  });

  it("fills at the reference, slipped for an option when asked, with the cost model's B3 fee and brokerage at that price (ADR-0040)", () => {
    const costModel = {
      b3FeeRate: decimalString("0.0003"),
      b3OptionFeeRate: decimalString("0.00134"),
      brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(99) },
      optionSlippageRate: decimalString("0.001"),
      incomeTaxRate: decimalString("0.15"),
      monthlyStockSalesExemption: centavos(2_000_000),
    };
    // R$ 30,00 × 100 = R$ 3.000,00 at 0,0300% = R$ 0,90, no stock brokerage; a stock is never
    // slipped.
    expect(
      engine.fillAt({
        costModel,
        assetClass: "stock",
        side: "buy",
        reference: decimalString("30.00"),
        quantity: quantity(100),
        slippage: true,
      }),
    ).toEqual({ price: "30.00", costs: 90 });
    // R$ 1,50 × 100 = R$ 150,00 at 0,1340% = R$ 0,201, rounded to R$ 0,20, plus R$ 0,99.
    expect(
      engine.fillAt({
        costModel,
        assetClass: "option",
        side: "sell",
        reference: decimalString("1.50"),
        quantity: quantity(100),
        slippage: false,
      }),
    ).toEqual({ price: "1.50", costs: 119 });
    // ADR-0013 "Fills": R$ 12,00 bought slips 0,1% to R$ 12,012, R$ 12,01 at scale 2; sold, to
    // R$ 11,988, R$ 11,99. Costs follow the slipped price: R$ 1.201,00 at 0,1340% = R$ 1,61 + R$ 0,99.
    expect(
      engine.fillAt({
        costModel,
        assetClass: "option",
        side: "buy",
        reference: decimalString("12.00"),
        quantity: quantity(100),
        slippage: true,
      }),
    ).toEqual({ price: "12.01", costs: 260 });
    expect(
      engine.fillAt({
        costModel,
        assetClass: "option",
        side: "sell",
        reference: decimalString("12.00"),
        quantity: quantity(100),
        slippage: true,
      }).price,
    ).toBe("11.99");
  });

  it("implements capabilities, dataWindow and indicators", async () => {
    expect(engine.capabilities().indicators).toEqual([
      "sma",
      "ema",
      "rsi",
      "atr",
      "iv_rank",
      "donchian_high",
      "donchian_low",
      "bollinger_upper",
      "bollinger_lower",
      "adx",
    ]);

    const dwInput: DataWindowInput = {
      strategy,
      instruments: ["PETR4"],
      calendar: [],
      at: "2024-01-30T20:00:00.000Z",
    };
    expect(engine.dataWindow(dwInput).to).toBe(dwInput.at);

    const indicatorsResult = await engine.indicators({
      view: emptyView,
      ticker: "PETR4",
      timeframe: "D1",
      indicators: [{ kind: "sma", length: 2 }],
      at: "2024-01-30T20:00:00.000Z",
    });
    expect(indicatorsResult.ok).toBe(true);
  });

  it("scores an analysis with no operation end to end through the Engine interface", async () => {
    const result = await engine.score({
      view: {
        ...emptyView,
        calendar: [
          {
            date: "2024-01-01",
            open: "2024-01-01T13:00:00.000Z",
            close: "2024-01-01T21:00:00.000Z",
          },
          {
            date: "2024-02-01",
            open: "2024-02-01T13:00:00.000Z",
            close: "2024-02-01T21:00:00.000Z",
          },
        ],
      },
      subject: "analysis",
      decidedAt: "2024-01-01T14:00:00.000Z",
      horizon: "2024-02-01",
      confidence: confidence("0.6"),
      claim: null,
      realizedFills: [],
      origin: { kind: "manual" },
      costModel: {
        b3FeeRate: decimalString("0.0003"),
        brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(0) },
        optionSlippageRate: decimalString("0.01"),
        incomeTaxRate: decimalString("0.15"),
        monthlyStockSalesExemption: centavos(20_000_00),
      },
    } satisfies ScoreInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pnl).toBeNull();
    expect(result.value.maxLoss).toBeNull();
    expect(result.value.normalizedPnl).toBeNull();
    expect(result.value.thesis).toEqual({ claim: null });
    expect(result.value.counterfactualPnl).toBeNull();
    expect(result.value.notes).toContainEqual(expect.objectContaining({ code: "no_operation" }));
    expect(result.value.notes).toContainEqual(expect.objectContaining({ code: "no_thesis_claim" }));
    expect(result.value.provenance.engineVersion).toBe(ENGINE_VERSION);
  });

  it("marks a stock-only portfolio to market end to end through the Engine interface", async () => {
    const result = await engine.markToMarket({
      view: {
        ...emptyView,
        calendar: [
          {
            date: "2024-01-02",
            open: "2024-01-02T13:00:00.000Z",
            close: "2024-01-02T21:00:00.000Z",
          },
        ],
        quotes: [
          {
            ticker: "PETR4",
            asOf: "2024-01-02T13:00:00.000Z",
            last: decimalString("12.00"),
            bid: null,
            ask: null,
          },
        ],
      },
      at: "2024-01-02T13:00:00.000Z",
      positions: [],
      operations: [stockOperation],
      cash: centavos(0),
    } satisfies MarkToMarketInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.operations[0]?.unrealizedPnl).toBe(centavos(2_00 * 100));
    expect(result.value.provenance.pricingModel).toBe("bsm_continuous_yield");
  });

  it("proposes settlement for a stock-only operation end to end through the Engine interface", async () => {
    const result = await engine.proposeSettlement({
      view: emptyView,
      operation: stockOperation,
    } satisfies ProposeSettlementInput);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("invalid_input");
  });

  it("prices a concrete stock-only operation end to end through the Engine interface", async () => {
    const result = await engine.priceOperation({
      view: {
        ...emptyView,
        quotes: [
          {
            ticker: "PETR4",
            asOf: "2024-01-01T00:00:00.000Z",
            last: decimalString("25.00"),
            bid: null,
            ask: null,
          },
        ],
      },
      at: "2024-01-01T00:00:00.000Z",
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: "PETR4",
          quantity: quantity(100),
          price: decimalString("25.00"),
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.netPremium).toBe(centavos(-25_00 * 100));
    expect(result.value.provenance.pricingModel).toBe("bsm_continuous_yield");
  });

  it("computes the implied-volatility index end to end through the Engine interface", async () => {
    const result = await engine.impliedVolatilityIndex({
      view: {
        ...emptyView,
        calendar: [
          {
            date: "2024-01-01",
            open: "2024-01-01T13:00:00.000Z",
            close: "2024-01-01T21:00:00.000Z",
          },
        ],
        quotes: [
          {
            ticker: "PETR4",
            asOf: "2024-01-01T21:00:00.000Z",
            last: decimalString("50.00"),
            bid: null,
            ask: null,
          },
        ],
      },
      underlying: "PETR4",
      at: "2024-01-01T21:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.method).toBe("atm_30d_variance_interpolated");
    expect(result.value.impliedVolatility).toBeNull();
    expect(result.value.notes).toContainEqual(
      expect.objectContaining({ code: "iv_index_not_bracketed" }),
    );
    expect(result.value.provenance.engineVersion).toBe(ENGINE_VERSION);
    expect(result.value.provenance.pricingModel).toBe("bsm_continuous_yield");
    expect(result.value.provenance.dataVersion).toBeNull();
    expect(result.value.provenance.datasetNotes).toEqual([]);
  });

  it("threads the view's dataVersion and datasetNotes into the implied-volatility index provenance", async () => {
    const result = await engine.impliedVolatilityIndex({
      view: {
        ...emptyView,
        dataVersion: "2024-01-01T00:00:00.000Z",
        datasetNotes: ["b3-cotahist-2024"],
        calendar: [
          {
            date: "2024-01-01",
            open: "2024-01-01T13:00:00.000Z",
            close: "2024-01-01T21:00:00.000Z",
          },
        ],
        quotes: [
          {
            ticker: "PETR4",
            asOf: "2024-01-01T21:00:00.000Z",
            last: decimalString("50.00"),
            bid: null,
            ask: null,
          },
        ],
      },
      underlying: "PETR4",
      at: "2024-01-01T21:00:00.000Z",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.provenance.dataVersion).toBe("2024-01-01T00:00:00.000Z");
    expect(result.value.provenance.datasetNotes).toEqual(["b3-cotahist-2024"]);
  });

  it("evaluates a stock-only strategy, including fixed_risk sizing, end to end with no candles to evaluate", async () => {
    const result = await engine.evaluateStrategy({
      view: emptyView,
      strategy: fixedRiskStrategy,
      instruments: ["PETR4"],
      at: "2024-01-01T00:00:00.000Z",
    } satisfies EvaluateStrategyInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations).toEqual([
      {
        ticker: "PETR4",
        at: "2024-01-01T00:00:00.000Z",
        session: "2024-01-01",
        outcome: "insufficient_data",
        reason: "no_candles",
      },
    ]);
    expect(result.value.signals).toEqual([]);
  });

  it("evaluates a structure with option legs end to end with no candles to evaluate", async () => {
    const optionStrategy: StrategyVersion = {
      id: "v1",
      definition: {
        ...strategy.definition,
        structureId: "covered_call",
        strikes: [{ kind: "moneyness", percent: decimalString("0.05") }],
        expiry: { kind: "business_days", min: 20, max: 45 },
      },
      structure: {
        id: "covered_call",
        name: "Covered call",
        expiry: "shared",
        legs: [
          { role: "stock", side: "buy", ratio: 1 },
          { role: "call", side: "sell", ratio: 1, strikeRank: 1 },
        ],
      },
    };
    const result = await engine.evaluateStrategy({
      view: emptyView,
      strategy: optionStrategy,
      instruments: ["PETR4"],
      at: "2024-01-01T00:00:00.000Z",
    } satisfies EvaluateStrategyInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.evaluations).toEqual([
      {
        ticker: "PETR4",
        at: "2024-01-01T00:00:00.000Z",
        session: "2024-01-01",
        outcome: "insufficient_data",
        reason: "no_candles",
      },
    ]);
    expect(result.value.signals).toEqual([]);
  });

  it("no longer refuses runBacktest for a structure with option legs (#23): an empty view still fails on the period", async () => {
    const optionStrategy: StrategyVersion = {
      id: "v1",
      definition: {
        ...strategy.definition,
        structureId: "covered_call",
        strikes: [{ kind: "moneyness", percent: decimalString("0.05") }],
        expiry: { kind: "business_days", min: 20, max: 45 },
      },
      structure: {
        id: "covered_call",
        name: "Covered call",
        expiry: "shared",
        legs: [
          { role: "stock", side: "buy", ratio: 1 },
          { role: "call", side: "sell", ratio: 1, strikeRank: 1 },
        ],
      },
    };
    const result = await engine.runBacktest({
      view: emptyView,
      config: {
        strategy: optionStrategy,
        universe: ["PETR4"],
        period: { from: "2024-01-01", to: "2024-01-31" },
        initialCapital: centavos(100_000_00),
        costModel: {
          b3FeeRate: decimalString("0.0003"),
          brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(0) },
          optionSlippageRate: decimalString("0.01"),
          incomeTaxRate: decimalString("0.15"),
          monthlyStockSalesExemption: centavos(20_000_00),
        },
        riskProfile: {
          declaredCapital: centavos(100_000_00),
          limits: {
            maxLossPerOperation: decimalString("0.02"),
            maxExposurePerOperation: decimalString("0.1"),
            maxOpenOperations: 5,
            maxPremiumBought: decimalString("0.05"),
          },
        },
        limits: "enforce",
        sizing: null,
        walkForward: null,
        seed: 1,
      },
    } satisfies RunBacktestInput);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({
      code: "invalid_input",
      path: "config.period",
      message: "no calendar session falls inside the requested period",
    });
  });

  it("reads a chart and its outcomes end to end through the Engine interface, provenance stamped", async () => {
    const { view, tickers } = randomWalkMarket({ seed: 1, tickers: 1, sessions: 200 });
    const stamped = { ...view, dataVersion: "v1", datasetNotes: ["b3-cotahist-2024"] };
    const at = sessionAt(view.calendar, -1).close;
    const [ticker] = tickers;
    if (ticker === undefined) throw new Error("fixture");
    const provenance = {
      engineVersion: ENGINE_VERSION,
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: "v1",
      datasetNotes: ["b3-cotahist-2024"],
    };
    const readings = await engine.chartReadings({
      view: stamped,
      ticker,
      at,
    } satisfies ChartReadingsInput);
    expect(readings.ok && readings.value.lookback?.sessions).toBe(120);
    expect(readings.ok && readings.value.provenance).toEqual(provenance);
    const outcomes = await engine.chartReadingOutcomes({
      view: stamped,
      tickers,
      at,
    } satisfies ChartReadingOutcomesInput);
    expect(outcomes.ok && outcomes.value.coverage).toMatchObject([{ ticker, sessions: 26 }]);
    expect(outcomes.ok && outcomes.value.provenance).toEqual(provenance);
  });

  it("reads an exchange rate end to end through the Engine interface, provenance stamped", async () => {
    const result = await engine.exchangeRateReading({
      rates: [
        { date: "2024-01-03", asOf: "2024-01-03T16:00:00.000Z", rate: decimalString("4.9207") },
        { date: "2024-01-02", asOf: "2024-01-02T16:00:00.000Z", rate: decimalString("4.8910") },
      ],
      at: "2024-01-03T16:00:00.000Z",
    } satisfies ExchangeRateReadingInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ date: "2024-01-03", rate: "4.9207", trend: null });
    expect(result.value.provenance).toEqual({
      engineVersion: ENGINE_VERSION,
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: null,
      datasetNotes: [],
    });
  });

  it("computes an expected range from a view and from exchange rates, provenance stamped", async () => {
    const { view, tickers } = randomWalkMarket({ seed: 1, tickers: 1, sessions: 120 });
    const [ticker = ""] = tickers;
    const at = sessionAt(view.calendar, -1).close;
    const unstamped = {
      engineVersion: ENGINE_VERSION,
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: null,
      datasetNotes: [],
    };
    const asset = await engine.expectedRange({
      source: "asset",
      view: { ...view, dataVersion: "v1", datasetNotes: ["b3-cotahist-2024"] },
      ticker,
      at,
    } satisfies ExpectedRangeInput);
    expect(asset.ok && asset.value.horizons).toHaveLength(3);
    expect(asset.ok && asset.value.provenance).toEqual({
      ...unstamped,
      dataVersion: "v1",
      datasetNotes: ["b3-cotahist-2024"],
    });
    const rates = await engine.expectedRange({
      source: "exchange_rate",
      rates: view.candles.map((c) => ({ date: c.session, asOf: c.asOf, rate: c.close })),
      at,
    });
    expect(rates.ok && rates.value.volatility).toBe(asset.ok && asset.value.volatility);
    expect(rates.ok && rates.value.provenance).toEqual(unstamped);
  });

  it("ranks relative strength through the Engine interface, provenance stamped", async () => {
    const { view, tickers } = randomWalkMarket({ seed: 1, tickers: 30, sessions: 253 });
    const result = await engine.relativeStrength({
      view: { ...view, dataVersion: "v1", datasetNotes: ["b3-cotahist-2024"] },
      tickers,
      at: sessionAt(view.calendar, -1).close,
    });
    expect(result.ok && result.value.ranked).toHaveLength(30);
    expect(result.ok && result.value.provenance).toEqual({
      engineVersion: ENGINE_VERSION,
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: "v1",
      datasetNotes: ["b3-cotahist-2024"],
    });
  });

  it("computes an asset reading end to end through the Engine interface, provenance stamped", async () => {
    const result = await engine.assetReading({
      view: {
        ...emptyView,
        dataVersion: "2024-01-01T00:00:00.000Z",
        datasetNotes: ["b3-cotahist-2024"],
        candles: [
          {
            ticker: "PETR4",
            timeframe: "D1",
            session: "2024-01-02",
            asOf: "2024-01-02T21:00:00.000Z",
            open: decimalString("40.00"),
            high: decimalString("40.00"),
            low: decimalString("40.00"),
            close: decimalString("40.00"),
            tradedQuantity: 1000,
          },
        ],
      },
      ticker: "PETR4",
      at: "2024-01-02T21:00:00.000Z",
    } satisfies AssetReadingInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.ticker).toBe("PETR4");
    expect(result.value.session).toBe("2024-01-02");
    expect(result.value.close).toBe("40.00");
    expect(result.value.trend).toEqual({ label: null, smaShort: null, smaLong: null });
    expect(result.value.options).toEqual({
      label: "none",
      session: "2024-01-02",
      tradedSeries: 0,
      nextExpiries: [],
    });
    expect(result.value.thresholds.liquidTradedSeries).toBe(10);
    expect(result.value.provenance.engineVersion).toBe(ENGINE_VERSION);
    expect(result.value.provenance.pricingModel).toBe("bsm_continuous_yield");
    expect(result.value.provenance.dataVersion).toBe("2024-01-01T00:00:00.000Z");
    expect(result.value.provenance.datasetNotes).toEqual(["b3-cotahist-2024"]);
  });

  it("proposes a rebalance end to end through the Engine interface, provenance stamped", async () => {
    const result = await engine.proposeRebalance({
      assets: [
        {
          ticker: "BOVA11",
          held: 60,
          price: decimalString("100.00"),
          roundLot: quantity(1),
          targetWeight: decimalString("0.50"),
        },
        {
          ticker: "IVVB11",
          held: 40,
          price: decimalString("100.00"),
          roundLot: quantity(1),
          targetWeight: decimalString("0.50"),
        },
      ],
      cash: centavos(0),
      cashWeight: decimalString("0"),
      policy: {
        band: decimalString("0.05"),
        minimumTrade: centavos(0),
        mode: "sell_and_buy",
        lots: "round_lot_and_fractional",
      },
      costModel: {
        b3FeeRate: decimalString("0"),
        brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(0) },
        optionSlippageRate: decimalString("0"),
        incomeTaxRate: decimalString("0.15"),
        monthlyStockSalesExemption: centavos(2_000_000),
      },
    } satisfies ProposeRebalanceInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.trades.map((t) => [t.ticker, t.side, t.quantity])).toEqual([
      ["BOVA11", "sell", 10],
      ["IVVB11", "buy", 10],
    ]);
    expect(result.value.provenance).toEqual({
      engineVersion: ENGINE_VERSION,
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: null,
      datasetNotes: [],
    });
  });

  it("runs a stock-only backtest end to end through the Engine interface", async () => {
    const view: IndicatorsInput["view"] = {
      ...emptyView,
      calendar: [
        { date: "2024-01-02", open: "2024-01-02T13:00:00.000Z", close: "2024-01-02T20:00:00.000Z" },
        { date: "2024-01-03", open: "2024-01-03T13:00:00.000Z", close: "2024-01-03T20:00:00.000Z" },
      ],
      candles: [
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-02",
          asOf: "2024-01-02T20:00:00.000Z",
          open: decimalString("10.00"),
          high: decimalString("10.00"),
          low: decimalString("10.00"),
          close: decimalString("10.00"),
          tradedQuantity: 1000,
        },
        {
          ticker: "PETR4",
          timeframe: "D1",
          session: "2024-01-03",
          asOf: "2024-01-03T20:00:00.000Z",
          open: decimalString("10.50"),
          high: decimalString("10.50"),
          low: decimalString("10.50"),
          close: decimalString("10.50"),
          tradedQuantity: 1000,
        },
      ],
    };
    const result = await engine.runBacktest({
      view,
      config: {
        strategy,
        universe: ["PETR4"],
        period: { from: "2024-01-02", to: "2024-01-03" },
        initialCapital: centavos(100_000_00),
        costModel: {
          b3FeeRate: decimalString("0"),
          brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(0) },
          optionSlippageRate: decimalString("0"),
          incomeTaxRate: decimalString("0.15"),
          monthlyStockSalesExemption: centavos(20_000_00),
        },
        riskProfile: {
          declaredCapital: centavos(100_000_00),
          limits: {
            maxLossPerOperation: decimalString("1"),
            maxExposurePerOperation: decimalString("1"),
            maxOpenOperations: 5,
            maxPremiumBought: decimalString("1"),
          },
        },
        limits: "enforce",
        sizing: null,
        walkForward: null,
        seed: 1,
      },
    } satisfies RunBacktestInput);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.status).toBe("complete");
  });

  it("generates a forex calendar through the Engine interface (ADR-0088)", () => {
    const result = engine.forexCalendar({ from: "2024-07-05", to: "2024-07-08", timeframe: "D1" });
    expect(result.ok && result.value.sessions.map((s) => s.date)).toEqual([
      "2024-07-05",
      "2024-07-08",
    ]);
  });

  it("prices a forex operation end to end through the Engine interface, provenance stamped", async () => {
    const result = await engine.priceForexOperation({
      view: { ...emptyView, dataVersion: "fx-1", datasetNotes: ["fx"] },
      at: "2024-07-02T12:00:00.000Z",
      account: { currency: "USD" },
      instrument: { pair: "EURUSD" },
      side: "buy",
      size: { kind: "units", units: 100000 as ForexUnits },
      entry: decimalString("1.1000"),
    } satisfies PriceForexOperationInput);
    expect(result.ok && result.value.pipValue).toEqual({ currency: "USD", minorUnits: 1000 });
    expect(result.ok && result.value.provenance).toEqual({
      engineVersion: ENGINE_VERSION,
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: "fx-1",
      datasetNotes: ["fx"],
    });
  });

  it("marks a forex account end to end through the Engine interface", async () => {
    const result = await engine.markForexAccount({
      view: emptyView,
      at: "2024-07-02T12:00:00.000Z",
      account: { currency: "USD" },
      cash: 100000 as MinorUnits,
      operations: [],
    } satisfies MarkForexAccountInput);
    expect(result.ok && result.value.totals.equity).toEqual({
      currency: "USD",
      minorUnits: 100000,
    });
    expect(result.ok && result.value.provenance.engineVersion).toBe(ENGINE_VERSION);
  });

  it("runs a forex backtest end to end through the Engine interface, provenance stamped (ADR-0089)", async () => {
    const candle = (session: string, close: string) => ({
      ticker: "EURUSD",
      timeframe: "D1" as const,
      session,
      asOf: `${session}T21:00:00.000Z`,
      open: decimalString(close),
      high: decimalString(close),
      low: decimalString(close),
      close: decimalString(close),
      tradedQuantity: 0,
    });
    const result = await engine.runForexBacktest({
      view: {
        ...emptyView,
        candles: [candle("2024-07-01", "1.1000"), candle("2024-07-02", "1.1010")],
        dataVersion: "fx-1",
        datasetNotes: ["fx"],
      },
      config: {
        strategy: {
          id: "fx",
          definition: {
            instrument: "fx_pair",
            name: "never",
            timeframe: "D1",
            long: {
              entry: {
                kind: "compare",
                left: { kind: "price", field: "close" },
                comparator: ">",
                right: { kind: "constant", value: decimalString("2") },
              },
              exit: [{ kind: "stop", level: { kind: "pips", pips: decimalString("50") } }],
            },
            sizing: { kind: "fixed_risk", fraction: decimalString("0.01") },
          },
        },
        instrument: { pair: "EURUSD", spreadPips: decimalString("1") },
        account: { currency: "USD" },
        period: { from: "2024-07-01", to: "2024-07-02" },
        initialCapital: 100000 as MinorUnits,
        slippagePips: decimalString("0.5"),
        walkForward: null,
      },
    } satisfies RunForexBacktestInput);
    expect(result.ok && result.value.equityCurve.map((point) => point.equity)).toEqual([
      { currency: "USD", minorUnits: 100000 },
      { currency: "USD", minorUnits: 100000 },
    ]);
    expect(result.ok && result.value.provenance).toEqual({
      engineVersion: ENGINE_VERSION,
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: "fx-1",
      datasetNotes: ["fx"],
    });
  });
});
