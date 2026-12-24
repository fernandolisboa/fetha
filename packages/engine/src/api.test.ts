import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  Centavos,
  DecimalString,
  LegTemplate,
  Quantity,
  SessionDate,
  SignedQuantity,
} from "@fetha/contracts";
import {
  backtestProgressStatuses,
  candleForms,
  capabilityVocabularies,
  chartDirections,
  chartFigureKinds,
  chartOutcomeThresholds,
  chartOutcomeVerdicts,
  chartReadingDirections,
  chartReadingKinds,
  chartReadingThresholds,
  chartSwingKinds,
  closeReasonKinds,
  companyFundamentalsFlags,
  companyFundamentalsStatuses,
  companyRankingExclusions,
  companySectors,
  decisionKinds,
  decisionOriginKinds,
  ENGINE_VERSION,
  engineErrorCodes,
  evaluationOutcomes,
  evaluationReasons,
  exerciseStyles,
  fillSources,
  forexCloseReasons,
  forexDefaults,
  forexSignalLevelKinds,
  forexMarginSources,
  forexMissedEntryReasons,
  forexSizeLimits,
  forexSpreadSources,
  impliedComparisons,
  impliedVolatilityIndexMethods,
  impliedVolatilityLabels,
  limitModes,
  lotRules,
  macroSeriesKinds,
  MAX_FOREX_BACKTEST_BARS,
  marketViewCollections,
  missedEntryReasons,
  momentumLabels,
  noteCodes,
  optionLiquidityLabels,
  optionRights,
  tradeMarkets,
  priceSources,
  pricingModels,
  rangeLabels,
  rebalanceModes,
  scoreSubjects,
  settlementOutcomes,
  settlementStyles,
  shareClasses,
  signalKinds,
  simulatedOperationStatuses,
  statementBases,
  statementCharts,
  statementForms,
  trendLabels,
  truncationReasons,
  unsizeableReasons,
  volatilitySources,
  type AssetReading,
  type ChartDirection,
  type ChartFigureKind,
  type ChartOutcomeVerdict,
  type ChartReadingKind,
  type ChartReadingOutcomes,
  type ChartReadings,
  type ChartSwingKind,
  type BacktestProgress,
  type ImpliedComparison,
  type ExpectedRange,
  type RelativeStrength,
  type BacktestProgressStatus,
  type Capabilities,
  type FillAt,
  type CapabilityVocabulary,
  type CandleForm,
  type CloseReasonKind,
  type CompanyFundamentalsFlag,
  type CompanyFundamentalsReading,
  type CompanyFundamentalsStatus,
  type CompanyRanking,
  type CompanyRankingExclusion,
  type CompanySector,
  type DataWindow,
  type DecisionKind,
  type DecisionOriginKind,
  type Engine,
  type EngineErrorCode,
  type Evaluation,
  type ExchangeRateReading,
  type ExchangeRateValuation,
  type EvaluationOutcome,
  type EvaluationReason,
  type ExerciseStyle,
  type Fill,
  type FillSource,
  type ForexAccountValuation,
  type ForexBacktestRun,
  type ForexCalendar,
  type ForexCloseReason,
  type ForexSignalLevelKind,
  type ForexMarginSource,
  type ForexMissedEntryReason,
  type ForexOperationPricing,
  type ForexSizeLimit,
  type ForexSpreadSource,
  type ImpliedVolatilityIndex,
  type ImpliedVolatilityIndexMethod,
  type ImpliedVolatilityLabel,
  type IndicatorSeries,
  type LegRole,
  type LegSettlement,
  type LimitMode,
  type LotRule,
  type MacroSeriesKind,
  type MarketView,
  type MarketViewCollection,
  type MissedEntryReason,
  type MomentumLabel,
  type NoteCode,
  type Operation,
  type OperationPricing,
  type OptionLiquidityLabel,
  type OptionRight,
  type TradeMarket,
  type PortfolioValuation,
  type Position,
  type PriceSource,
  type PricingModel,
  type ProposeSettlementInput,
  type RangeLabel,
  type RebalanceMode,
  type RebalanceProposal,
  type Result,
  type Score,
  type ScoreInput,
  type ScoreSubject,
  type SettlementOutcome,
  type SettlementProposal,
  type SettlementStyle,
  type ShareClass,
  type Side,
  type SignalKind,
  type SimulatedOperation,
  type SimulatedOperationStatus,
  type StatementBasis,
  type StatementChart,
  type StatementForm,
  type TradingSession,
  type TrendLabel,
  type TruncationReason,
  type UnsizeableReason,
  type VolatilitySource,
} from "./api";
import { normalCdf } from "./internal/black-scholes";

type EngineMethod = keyof Engine;

describe("engine public interface", () => {
  it("declares a semantic version", () => {
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("exposes exactly the twenty-five frozen methods (ADR-0104 adds exchangeRateValuation, ADR-0103 adds relativeStrength, ADR-0102 expectedRange, ADR-0101 exchangeRateReading, ADR-0094 the chart readings, ADR-0088 adds three forex methods, ADR-0089 the forex backtest, ADR-0087 company fundamentals and their ranking, ADR-0086 proposeRebalance, ADR-0085 fillAt)", () => {
    expectTypeOf<EngineMethod>().toEqualTypeOf<
      | "capabilities"
      | "dataWindow"
      | "forexCalendar"
      | "indicators"
      | "priceOperation"
      | "evaluateStrategy"
      | "runBacktest"
      | "markToMarket"
      | "proposeSettlement"
      | "score"
      | "impliedVolatilityIndex"
      | "assetReading"
      | "chartReadings"
      | "chartReadingOutcomes"
      | "expectedRange"
      | "relativeStrength"
      | "proposeRebalance"
      | "priceForexOperation"
      | "markForexAccount"
      | "runForexBacktest"
      | "companyFundamentals"
      | "rankCompanies"
      | "exchangeRateReading"
      | "exchangeRateValuation"
      | "fillAt"
    >();
  });

  it("keeps capabilities, dataWindow, forexCalendar and fillAt synchronous", () => {
    expectTypeOf<ReturnType<Engine["capabilities"]>>().toEqualTypeOf<Capabilities>();
    expectTypeOf<ReturnType<Engine["dataWindow"]>>().toEqualTypeOf<DataWindow>();
    expectTypeOf<ReturnType<Engine["forexCalendar"]>>().toEqualTypeOf<Result<ForexCalendar>>();
    expectTypeOf<ReturnType<Engine["fillAt"]>>().toEqualTypeOf<FillAt>();
  });

  it("makes every computation async and wrapped in a Result", () => {
    expectTypeOf<ReturnType<Engine["indicators"]>>().toEqualTypeOf<
      Promise<Result<IndicatorSeries>>
    >();
    expectTypeOf<ReturnType<Engine["priceOperation"]>>().toEqualTypeOf<
      Promise<Result<OperationPricing>>
    >();
    expectTypeOf<ReturnType<Engine["evaluateStrategy"]>>().toEqualTypeOf<
      Promise<Result<Evaluation>>
    >();
    expectTypeOf<ReturnType<Engine["runBacktest"]>>().toEqualTypeOf<
      Promise<Result<BacktestProgress>>
    >();
    expectTypeOf<ReturnType<Engine["markToMarket"]>>().toEqualTypeOf<
      Promise<Result<PortfolioValuation>>
    >();
    expectTypeOf<ReturnType<Engine["proposeSettlement"]>>().toEqualTypeOf<
      Promise<Result<SettlementProposal>>
    >();
    expectTypeOf<ReturnType<Engine["score"]>>().toEqualTypeOf<Promise<Result<Score>>>();
    expectTypeOf<ReturnType<Engine["impliedVolatilityIndex"]>>().toEqualTypeOf<
      Promise<Result<ImpliedVolatilityIndex>>
    >();
    expectTypeOf<ReturnType<Engine["assetReading"]>>().toEqualTypeOf<
      Promise<Result<AssetReading>>
    >();
    expectTypeOf<ReturnType<Engine["chartReadings"]>>().toEqualTypeOf<
      Promise<Result<ChartReadings>>
    >();
    expectTypeOf<ReturnType<Engine["expectedRange"]>>().toEqualTypeOf<
      Promise<Result<ExpectedRange>>
    >();
    expectTypeOf<ReturnType<Engine["relativeStrength"]>>().toEqualTypeOf<
      Promise<Result<RelativeStrength>>
    >();
    expectTypeOf<ReturnType<Engine["chartReadingOutcomes"]>>().toEqualTypeOf<
      Promise<Result<ChartReadingOutcomes>>
    >();
    expectTypeOf<ReturnType<Engine["exchangeRateReading"]>>().toEqualTypeOf<
      Promise<Result<ExchangeRateReading>>
    >();
    expectTypeOf<ReturnType<Engine["exchangeRateValuation"]>>().toEqualTypeOf<
      Promise<Result<ExchangeRateValuation>>
    >();
    expectTypeOf<ReturnType<Engine["proposeRebalance"]>>().toEqualTypeOf<
      Promise<Result<RebalanceProposal>>
    >();
    expectTypeOf<ReturnType<Engine["priceForexOperation"]>>().toEqualTypeOf<
      Promise<Result<ForexOperationPricing>>
    >();
    expectTypeOf<ReturnType<Engine["markForexAccount"]>>().toEqualTypeOf<
      Promise<Result<ForexAccountValuation>>
    >();
    expectTypeOf<ReturnType<Engine["runForexBacktest"]>>().toEqualTypeOf<
      Promise<Result<ForexBacktestRun>>
    >();
    expectTypeOf<ReturnType<Engine["companyFundamentals"]>>().toEqualTypeOf<
      Promise<Result<CompanyFundamentalsReading>>
    >();
    expectTypeOf<ReturnType<Engine["rankCompanies"]>>().toEqualTypeOf<
      Promise<Result<CompanyRanking>>
    >();
  });

  it("carries asOf on every market view row type", () => {
    expectTypeOf<MarketView["candles"][number]>().toHaveProperty("asOf");
    expectTypeOf<MarketView["corporateActions"][number]>().toHaveProperty("asOf");
    expectTypeOf<MarketView["optionSeries"][number]>().toHaveProperty("asOf");
    expectTypeOf<MarketView["optionPrices"][number]>().toHaveProperty("asOf");
    expectTypeOf<MarketView["quotes"][number]>().toHaveProperty("asOf");
    expectTypeOf<MarketView["macro"][number]>().toHaveProperty("asOf");
    expectTypeOf<MarketView["dividendYields"][number]>().toHaveProperty("asOf");
    expectTypeOf<MarketView["impliedVolatilityIndex"][number]>().toHaveProperty("asOf");
  });

  it("derives leg roles and sides from the contracts leg template", () => {
    expectTypeOf<LegRole>().toEqualTypeOf<LegTemplate["role"]>();
    expectTypeOf<Side>().toEqualTypeOf<LegTemplate["side"]>();
  });
});

describe("branded scalars at the seam", () => {
  it("types positions with a signed quantity and fills with a positive one", () => {
    expectTypeOf<Position["quantity"]>().toEqualTypeOf<SignedQuantity>();
    expectTypeOf<Fill["quantity"]>().toEqualTypeOf<Quantity>();
    expectTypeOf<Position["quantity"]>().not.toEqualTypeOf<Fill["quantity"]>();
  });

  it("refuses plain numbers and strings where a validated scalar is expected", () => {
    expectTypeOf<number>().not.toExtend<Centavos>();
    expectTypeOf<number>().not.toExtend<Quantity>();
    expectTypeOf<string>().not.toExtend<DecimalString>();
    expectTypeOf<string>().not.toExtend<ScoreInput["confidence"]>();
    expectTypeOf<DecimalString>().not.toExtend<ScoreInput["confidence"]>();
    expectTypeOf<ScoreInput["confidence"]>().toExtend<DecimalString>();
  });
});

describe("forex calendar (ADR-0088 section 1)", () => {
  it("shares the existing TradingSession shape and carries a candle slot's own session", () => {
    expectTypeOf<ForexCalendar["sessions"][number]>().toEqualTypeOf<TradingSession>();
    expectTypeOf<ForexCalendar["slots"][number]>().toHaveProperty("session");
    expectTypeOf<ForexCalendar["slots"][number]>().toHaveProperty("open");
    expectTypeOf<ForexCalendar["slots"][number]>().toHaveProperty("close");
  });

  it("errors are a plain Result, not a Promise, unlike the other two forex methods", () => {
    expectTypeOf<ReturnType<Engine["forexCalendar"]>>().not.toExtend<Promise<unknown>>();
  });
});

describe("dependent shapes", () => {
  it("derives the settlement expiry from the operation", () => {
    expectTypeOf<keyof ProposeSettlementInput>().toEqualTypeOf<"view" | "operation">();
    expectTypeOf<Operation["expiry"]>().toEqualTypeOf<SessionDate | null>();
  });

  it("keeps settlement and close reason on distinct simulated operation statuses", () => {
    expectTypeOf<SimulatedOperation>().toHaveProperty("closedAt");
    expectTypeOf<Extract<SimulatedOperation, { status: "closed" }>>().toHaveProperty("closeReason");
    expectTypeOf<Extract<SimulatedOperation, { status: "closed" }>>().not.toHaveProperty(
      "settlement",
    );
    expectTypeOf<Extract<SimulatedOperation, { status: "expired" }>>().toHaveProperty("settlement");
    expectTypeOf<Extract<SimulatedOperation, { status: "expired" }>>().not.toHaveProperty(
      "closeReason",
    );
  });

  it("constrains settlement outcomes by leg role and side", () => {
    expectTypeOf<
      Extract<LegSettlement, { leg: { role: "stock" } }>["outcome"]
    >().toEqualTypeOf<"kept">();
    expectTypeOf<Extract<LegSettlement, { leg: { side: "buy" } }>["outcome"]>().toEqualTypeOf<
      "exercised" | "expired_worthless"
    >();
    expectTypeOf<Extract<LegSettlement, { leg: { side: "sell" } }>["outcome"]>().toEqualTypeOf<
      "assigned" | "expired_worthless"
    >();
    expectTypeOf<LegSettlement["outcome"]>().toEqualTypeOf<SettlementOutcome>();
  });

  it("ties held and brier to the presence of a claim", () => {
    expectTypeOf<Extract<Score["thesis"], { claim: null }>>().not.toHaveProperty("held");
    expectTypeOf<Exclude<Score["thesis"], { claim: null }>>().toHaveProperty("brier");
  });

  it("nulls normalizedPnl whenever pnl or maxLoss cannot support it", () => {
    expectTypeOf<Extract<Score, { pnl: null }>["maxLoss"]>().toEqualTypeOf<null>();
    expectTypeOf<Extract<Score, { pnl: null }>["normalizedPnl"]>().toEqualTypeOf<null>();
    expectTypeOf<Extract<Score, { maxLoss: "unbounded" }>["normalizedPnl"]>().toEqualTypeOf<null>();
  });
});

describe("closed vocabularies", () => {
  it("enumerates engine error codes", () => {
    expectTypeOf<(typeof engineErrorCodes)[number]>().toEqualTypeOf<EngineErrorCode>();
    expect(engineErrorCodes).toEqual([
      "invalid_input",
      "unsupported",
      "missing_instrument",
      "insufficient_data",
      "no_series_matches",
      "degenerate_strikes",
      "unsizeable",
      "checkpoint_mismatch",
    ]);
  });

  it("enumerates unsizeable reasons", () => {
    expectTypeOf<(typeof unsizeableReasons)[number]>().toEqualTypeOf<UnsizeableReason>();
    expect(unsizeableReasons).toEqual([
      "unbounded_max_loss",
      "no_declared_capital",
      "zero_units",
      "unaffordable_budget",
    ]);
  });

  it("enumerates note codes", () => {
    expectTypeOf<(typeof noteCodes)[number]>().toEqualTypeOf<NoteCode>();
    expect(noteCodes).toEqual([
      "european_pricing",
      "dividend_yield_defaulted",
      "no_market_price",
      "iv_from_average_price",
      "iv_not_converged",
      "below_intrinsic",
      "stale_price",
      "no_risk_profile",
      "limit_breach_warned",
      "missed_entry",
      "intraday_option_fill_at_fair_value",
      "short_window_not_annualized",
      "non_positive_equity",
      "no_thesis_claim",
      "no_operation",
      "unbounded_max_loss",
      "zero_max_loss",
      "iv_index_not_bracketed",
      "risk_free_rate_defaulted",
      "negative_cash",
      "settlement_pending",
      "settlement_costs_not_modeled",
      "less_than_one_effective_unit",
      "stale_price_across_corporate_action",
      "option_strike_unadjusted_across_corporate_action",
      "option_strike_derived_across_corporate_action",
      "candle_less_sessions_excluded",
      "warm_up_sessions_excluded",
      "adjustment_not_applied",
      "roll_no_series_match",
      "roll_refused_limit_breach",
      "spread_not_modeled",
      "swap_not_modeled",
      "forex_costs_simplified",
      "intrabar_stop_assumed",
      "swap_rounded_to_zero",
      "missing_bars",
    ]);
  });

  it("enumerates market view collections and truncation reasons", () => {
    expectTypeOf<(typeof marketViewCollections)[number]>().toEqualTypeOf<MarketViewCollection>();
    expect(marketViewCollections).toEqual([
      "candles",
      "corporateActions",
      "optionSeries",
      "optionPrices",
      "quotes",
      "macro",
      "dividendYields",
      "impliedVolatilityIndex",
    ]);
    expectTypeOf<(typeof truncationReasons)[number]>().toEqualTypeOf<TruncationReason>();
    expect(truncationReasons).toEqual(["after_at", "unreferenced_instrument"]);
  });

  it("enumerates pricing models, candle forms, option rights and exercise styles", () => {
    expectTypeOf<(typeof pricingModels)[number]>().toEqualTypeOf<PricingModel>();
    expect(pricingModels).toEqual(["bsm_continuous_yield"]);
    expectTypeOf<(typeof candleForms)[number]>().toEqualTypeOf<CandleForm>();
    expect(candleForms).toEqual(["adjusted", "nominal"]);
    expectTypeOf<(typeof optionRights)[number]>().toEqualTypeOf<OptionRight>();
    expect(optionRights).toEqual(["call", "put"]);
    expectTypeOf<(typeof exerciseStyles)[number]>().toEqualTypeOf<ExerciseStyle>();
    expect(exerciseStyles).toEqual(["american", "european"]);
    expectTypeOf<(typeof settlementStyles)[number]>().toEqualTypeOf<SettlementStyle>();
    expect(settlementStyles).toEqual(["physical", "cash"]);
  });

  it("enumerates macro series kinds", () => {
    expectTypeOf<(typeof macroSeriesKinds)[number]>().toEqualTypeOf<MacroSeriesKind>();
    expect(macroSeriesKinds).toEqual(["cdi", "selic", "ipca"]);
  });

  it("enumerates price and volatility sources", () => {
    expectTypeOf<(typeof priceSources)[number]>().toEqualTypeOf<PriceSource>();
    expect(priceSources).toEqual(["given", "mid", "last", "close", "average"]);
    expectTypeOf<(typeof volatilitySources)[number]>().toEqualTypeOf<VolatilitySource>();
    expect(volatilitySources).toEqual([
      "given",
      "own_implied",
      "last_trade_implied",
      "closing_iv_index",
    ]);
  });

  it("enumerates signal kinds and evaluation outcomes", () => {
    expectTypeOf<(typeof signalKinds)[number]>().toEqualTypeOf<SignalKind>();
    expect(signalKinds).toEqual(["entry", "exit", "adjust"]);
    expectTypeOf<(typeof evaluationOutcomes)[number]>().toEqualTypeOf<EvaluationOutcome>();
    expect(evaluationOutcomes).toEqual([
      "signal",
      "conditions_not_met",
      "no_series_match",
      "degenerate_strikes",
      "insufficient_data",
      "unsizeable",
    ]);
  });

  it("enumerates evaluation reasons — a stable code per detail sentence (#80)", () => {
    expectTypeOf<(typeof evaluationReasons)[number]>().toEqualTypeOf<EvaluationReason>();
    expect(evaluationReasons).toEqual([
      "signal",
      "conditions_not_met",
      "no_candles",
      "no_candles_in_catch_up_window",
      "entry_condition_warmup",
      "no_series_match",
      "degenerate_strikes",
      "no_declared_capital",
      "unbounded_max_loss",
      "zero_units",
      "unaffordable_budget",
      "insufficient_market_data_for_proposal",
      "exit_rule_unknown",
      "profit_target_zero_base",
      "stop_loss_zero_base",
    ]);
  });

  it("enumerates backtest vocabularies", () => {
    expectTypeOf<(typeof limitModes)[number]>().toEqualTypeOf<LimitMode>();
    expect(limitModes).toEqual(["enforce", "warn"]);
    expectTypeOf<(typeof fillSources)[number]>().toEqualTypeOf<FillSource>();
    expect(fillSources).toEqual([
      "next_session_open",
      "next_session_average",
      "next_candle_open",
      "fair_value",
      "settlement",
    ]);
    expectTypeOf<(typeof missedEntryReasons)[number]>().toEqualTypeOf<MissedEntryReason>();
    expect(missedEntryReasons).toEqual([
      "no_trades",
      "limit_breach",
      "no_series_match",
      "degenerate_strikes",
      "unsizeable",
    ]);
    expectTypeOf<(typeof closeReasonKinds)[number]>().toEqualTypeOf<CloseReasonKind>();
    expect(closeReasonKinds).toEqual(["exit_rule", "rolled", "period_end"]);
    expectTypeOf<
      (typeof simulatedOperationStatuses)[number]
    >().toEqualTypeOf<SimulatedOperationStatus>();
    expect(simulatedOperationStatuses).toEqual(["closed", "expired"]);
    expectTypeOf<
      (typeof backtestProgressStatuses)[number]
    >().toEqualTypeOf<BacktestProgressStatus>();
    expect(backtestProgressStatuses).toEqual(["paused", "complete"]);
  });

  it("enumerates settlement outcomes", () => {
    expectTypeOf<(typeof settlementOutcomes)[number]>().toEqualTypeOf<SettlementOutcome>();
    expect(settlementOutcomes).toEqual(["kept", "exercised", "assigned", "expired_worthless"]);
  });

  it("enumerates decision kinds, score subjects and decision origins", () => {
    expectTypeOf<(typeof decisionKinds)[number]>().toEqualTypeOf<DecisionKind>();
    expect(decisionKinds).toEqual(["enter", "do_not_enter", "hold", "adjust", "exit"]);
    expectTypeOf<(typeof scoreSubjects)[number]>().toEqualTypeOf<ScoreSubject>();
    expect(scoreSubjects).toEqual(["enter", "do_not_enter", "hold", "adjust", "exit", "analysis"]);
    expectTypeOf<(typeof decisionOriginKinds)[number]>().toEqualTypeOf<DecisionOriginKind>();
    expect(decisionOriginKinds).toEqual(["signal", "manual"]);
  });

  it("enumerates chart reading vocabularies, each kind with the way it is read", () => {
    expectTypeOf<(typeof chartDirections)[number]>().toEqualTypeOf<ChartDirection>();
    expect(chartDirections).toEqual(["up", "down"]);
    expectTypeOf<(typeof chartSwingKinds)[number]>().toEqualTypeOf<ChartSwingKind>();
    expect(chartSwingKinds).toEqual(["high", "low"]);
    expectTypeOf<(typeof chartReadingKinds)[number]>().toEqualTypeOf<ChartReadingKind>();
    expect(chartReadingDirections).toEqual({
      support_test: "up",
      resistance_test: "down",
      breakout_up: "up",
      breakout_down: "down",
      upswing_retracement: "up",
      downswing_retracement: "down",
      head_and_shoulders: "down",
      inverse_head_and_shoulders: "up",
      double_top: "down",
      double_bottom: "up",
    });
    expect(chartReadingKinds).toEqual(Object.keys(chartReadingDirections));
    expectTypeOf<(typeof chartFigureKinds)[number]>().toEqualTypeOf<ChartFigureKind>();
    expect(chartFigureKinds).toEqual(chartReadingKinds.slice(6));
    expectTypeOf<(typeof chartOutcomeVerdicts)[number]>().toEqualTypeOf<ChartOutcomeVerdict>();
    expect(chartOutcomeVerdicts).toEqual([
      "better_than_ordinary",
      "no_difference",
      "worse_than_ordinary",
      "insufficient_sample",
    ]);
    expectTypeOf<(typeof impliedComparisons)[number]>().toEqualTypeOf<ImpliedComparison>();
    expect(impliedComparisons).toEqual(["higher", "similar", "lower"]);
  });

  it("derives the sessions a chart reading needs and the critical value of its outcomes", () => {
    const t = chartReadingThresholds;
    // Lookback, then the last swing's confirmation deadline past the session it is known at, then
    // how long a confirmed figure holds, then the ranges a jump on the first of those is judged by.
    expect(t.requiredSessions).toBe(
      t.lookbackSessions +
        (t.figureConfirmationSessions - t.swingSessions) +
        t.figureHoldingSessions +
        t.priceJumpRangeSessions,
    );
    const comparisons = chartReadingKinds.length * chartOutcomeThresholds.horizons.length;
    const falseEdge = 2 * (1 - normalCdf(Number(chartOutcomeThresholds.criticalValue)));
    expect(falseEdge * comparisons).toBeCloseTo(
      1 - Number(chartOutcomeThresholds.familyConfidence),
      4,
    );
  });

  it("enumerates implied volatility index methods and capability vocabularies", () => {
    expectTypeOf<
      (typeof impliedVolatilityIndexMethods)[number]
    >().toEqualTypeOf<ImpliedVolatilityIndexMethod>();
    expect(impliedVolatilityIndexMethods).toEqual(["atm_30d_variance_interpolated"]);
    expectTypeOf<(typeof capabilityVocabularies)[number]>().toEqualTypeOf<CapabilityVocabulary>();
    expect(capabilityVocabularies).toEqual([
      "timeframes",
      "indicators",
      "strikeSelections",
      "expirySelections",
      "sizingRules",
      "exitRules",
      "adjustmentRules",
      "thesisClaims",
      "pricingModels",
    ]);
  });

  it("enumerates the asset reading's label vocabularies (ADR-0059)", () => {
    expectTypeOf<(typeof trendLabels)[number]>().toEqualTypeOf<TrendLabel>();
    expect(trendLabels).toEqual(["up", "down", "sideways"]);
    expectTypeOf<(typeof momentumLabels)[number]>().toEqualTypeOf<MomentumLabel>();
    expect(momentumLabels).toEqual(["oversold", "neutral", "overbought"]);
    expectTypeOf<(typeof rangeLabels)[number]>().toEqualTypeOf<RangeLabel>();
    expect(rangeLabels).toEqual(["calm", "normal", "wide"]);
    expectTypeOf<
      (typeof impliedVolatilityLabels)[number]
    >().toEqualTypeOf<ImpliedVolatilityLabel>();
    expect(impliedVolatilityLabels).toEqual(["low", "normal", "high"]);
    expectTypeOf<(typeof optionLiquidityLabels)[number]>().toEqualTypeOf<OptionLiquidityLabel>();
    expect(optionLiquidityLabels).toEqual(["liquid", "thin", "none"]);
  });

  it("enumerates the rebalance proposal's vocabularies (ADR-0086)", () => {
    expectTypeOf<(typeof rebalanceModes)[number]>().toEqualTypeOf<RebalanceMode>();
    expect(rebalanceModes).toEqual(["sell_and_buy", "buy_only"]);
    expectTypeOf<(typeof lotRules)[number]>().toEqualTypeOf<LotRule>();
    expect(lotRules).toEqual(["round_lot_and_fractional", "round_lot_only"]);
    expectTypeOf<(typeof tradeMarkets)[number]>().toEqualTypeOf<TradeMarket>();
    expect(tradeMarkets).toEqual(["round_lot", "fractional"]);
  });

  it("enumerates the forex vocabularies and defaults (ADR-0088)", () => {
    expectTypeOf<(typeof forexMarginSources)[number]>().toEqualTypeOf<ForexMarginSource>();
    expect(forexMarginSources).toEqual(["leverage", "rate", "esma_default"]);
    expectTypeOf<(typeof forexSpreadSources)[number]>().toEqualTypeOf<ForexSpreadSource>();
    expect(forexSpreadSources).toEqual(["quote", "settings"]);
    expectTypeOf<(typeof forexSizeLimits)[number]>().toEqualTypeOf<ForexSizeLimit>();
    expect(forexSizeLimits).toEqual(["risk", "margin"]);
    expect(forexDefaults).toEqual({
      pipSize: "0.0001",
      jpyQuotedPipSize: "0.01",
      standardLotUnits: 100000,
      minimumTradeSize: 1000,
      majorCurrencies: ["USD", "EUR", "JPY", "GBP", "CAD", "CHF"],
      majorPairLeverage: "30",
      otherPairLeverage: "20",
      stopOutLevel: "0.5",
      rolloverNights: { monday: 1, tuesday: 1, wednesday: 3, thursday: 1, friday: 1 },
      swapDayCount: 365,
      slippagePips: "0.5",
      sessionsPerYear: 260,
    });
  });

  it("enumerates the forex backtest vocabularies and bound (ADR-0089)", () => {
    expectTypeOf<(typeof forexCloseReasons)[number]>().toEqualTypeOf<ForexCloseReason>();
    expect(forexCloseReasons).toEqual([
      "stop",
      "target",
      "condition",
      "opposite_signal",
      "time",
      "stop_out",
      "period_end",
    ]);
    expectTypeOf<
      (typeof forexMissedEntryReasons)[number]
    >().toEqualTypeOf<ForexMissedEntryReason>();
    expect(forexMissedEntryReasons).toEqual(["conflicting_sides", "levels_crossed", "unsizeable"]);
    expectTypeOf<(typeof forexSignalLevelKinds)[number]>().toEqualTypeOf<ForexSignalLevelKind>();
    expect(forexSignalLevelKinds).toEqual(["distance", "level"]);
    expect(MAX_FOREX_BACKTEST_BARS).toBe(20000);
  });

  it("enumerates the company fundamentals vocabularies (ADR-0087)", () => {
    expectTypeOf<(typeof companySectors)[number]>().toEqualTypeOf<CompanySector>();
    expect(companySectors).toEqual(["financial", "utility", "other"]);
    expectTypeOf<(typeof shareClasses)[number]>().toEqualTypeOf<ShareClass>();
    expect(shareClasses).toEqual(["on", "pn", "unit"]);
    expectTypeOf<(typeof statementForms)[number]>().toEqualTypeOf<StatementForm>();
    expect(statementForms).toEqual(["quarterly", "annual"]);
    expectTypeOf<(typeof statementBases)[number]>().toEqualTypeOf<StatementBasis>();
    expect(statementBases).toEqual(["consolidated", "individual"]);
    expectTypeOf<(typeof statementCharts)[number]>().toEqualTypeOf<StatementChart>();
    expect(statementCharts).toEqual(["standard", "financial"]);
    expectTypeOf<
      (typeof companyFundamentalsStatuses)[number]
    >().toEqualTypeOf<CompanyFundamentalsStatus>();
    expect(companyFundamentalsStatuses).toEqual([
      "computed",
      "financial",
      "no_statement",
      "stale_statement",
      "incomplete_statement",
      "no_price",
      "no_share_count",
    ]);
    expectTypeOf<
      (typeof companyFundamentalsFlags)[number]
    >().toEqualTypeOf<CompanyFundamentalsFlag>();
    expect(companyFundamentalsFlags).toEqual([
      "priced_at_other_class",
      "unlisted_class_estimated",
      "share_count_unconfirmed",
    ]);
    expectTypeOf<
      (typeof companyRankingExclusions)[number]
    >().toEqualTypeOf<CompanyRankingExclusion>();
    expect(companyRankingExclusions).toEqual([
      "financial",
      "utility",
      "no_statement",
      "stale_statement",
      "incomplete_statement",
      "no_price",
      "no_share_count",
      "non_positive_ebit",
      "non_positive_enterprise_value",
      "non_positive_capital",
      "below_liquidity",
    ]);
  });

  it.each([
    ["engineErrorCodes", engineErrorCodes],
    ["unsizeableReasons", unsizeableReasons],
    ["noteCodes", noteCodes],
    ["marketViewCollections", marketViewCollections],
    ["truncationReasons", truncationReasons],
    ["pricingModels", pricingModels],
    ["candleForms", candleForms],
    ["optionRights", optionRights],
    ["exerciseStyles", exerciseStyles],
    ["macroSeriesKinds", macroSeriesKinds],
    ["priceSources", priceSources],
    ["volatilitySources", volatilitySources],
    ["signalKinds", signalKinds],
    ["evaluationOutcomes", evaluationOutcomes],
    ["evaluationReasons", evaluationReasons],
    ["limitModes", limitModes],
    ["fillSources", fillSources],
    ["missedEntryReasons", missedEntryReasons],
    ["closeReasonKinds", closeReasonKinds],
    ["simulatedOperationStatuses", simulatedOperationStatuses],
    ["backtestProgressStatuses", backtestProgressStatuses],
    ["settlementOutcomes", settlementOutcomes],
    ["settlementStyles", settlementStyles],
    ["decisionKinds", decisionKinds],
    ["scoreSubjects", scoreSubjects],
    ["decisionOriginKinds", decisionOriginKinds],
    ["impliedVolatilityIndexMethods", impliedVolatilityIndexMethods],
    ["capabilityVocabularies", capabilityVocabularies],
    ["trendLabels", trendLabels],
    ["chartDirections", chartDirections],
    ["chartReadingKinds", chartReadingKinds],
    ["chartFigureKinds", chartFigureKinds],
    ["chartSwingKinds", chartSwingKinds],
    ["chartOutcomeVerdicts", chartOutcomeVerdicts],
    ["impliedComparisons", impliedComparisons],
    ["momentumLabels", momentumLabels],
    ["rangeLabels", rangeLabels],
    ["impliedVolatilityLabels", impliedVolatilityLabels],
    ["optionLiquidityLabels", optionLiquidityLabels],
    ["rebalanceModes", rebalanceModes],
    ["lotRules", lotRules],
    ["tradeMarkets", tradeMarkets],
    ["forexMarginSources", forexMarginSources],
    ["forexSpreadSources", forexSpreadSources],
    ["forexSizeLimits", forexSizeLimits],
    ["forexCloseReasons", forexCloseReasons],
    ["forexMissedEntryReasons", forexMissedEntryReasons],
    ["forexSignalLevelKinds", forexSignalLevelKinds],
    ["companySectors", companySectors],
    ["shareClasses", shareClasses],
    ["statementForms", statementForms],
    ["statementBases", statementBases],
    ["statementCharts", statementCharts],
    ["companyFundamentalsStatuses", companyFundamentalsStatuses],
    ["companyFundamentalsFlags", companyFundamentalsFlags],
    ["companyRankingExclusions", companyRankingExclusions],
  ] as const)("%s has no duplicate members", (_name, members) => {
    expect(new Set(members).size).toBe(members.length);
  });
});
