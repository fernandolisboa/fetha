import type {
  AdjustmentRule,
  Centavos,
  Confidence,
  CostModel,
  DecimalString,
  ExitRule,
  ExpirySelection,
  ForexAccount,
  ForexAccountCurrency,
  ForexInstrument,
  ForexPair,
  ForexSize,
  ForexStrategyDefinition,
  ForexTimeframe,
  ForexUnits,
  IndicatorSpec,
  Instant,
  LegTemplate,
  MinorUnits,
  Quantity,
  RiskProfile,
  SessionDate,
  SignedQuantity,
  SizingRule,
  StrategyDefinition,
  StrikeSelection,
  Structure,
  ThesisClaim,
  Ticker,
  Timeframe,
} from "@fetha/contracts";

export const ENGINE_VERSION = "0.25.0";

export type Result<T> = { ok: true; value: T } | { ok: false; error: EngineError };

export type UnsizeableReason =
  "unbounded_max_loss" | "no_declared_capital" | "zero_units" | "unaffordable_budget";
export const unsizeableReasons = [
  "unbounded_max_loss",
  "no_declared_capital",
  "zero_units",
  "unaffordable_budget",
] as const satisfies readonly UnsizeableReason[];

export type EngineError =
  | { code: "invalid_input"; path: string; message: string }
  | { code: "unsupported"; vocabulary: CapabilityVocabulary; kind: string }
  | { code: "missing_instrument"; ticker: Ticker }
  | { code: "insufficient_data"; needed: DataWindow }
  | {
      code: "no_series_matches";
      underlying: Ticker;
      strikes: StrikeSelection[];
      expiry: ExpirySelection;
    }
  | {
      code: "degenerate_strikes";
      underlying: Ticker;
      strikes: StrikeSelection[];
      resolved: DecimalString[];
    }
  | { code: "unsizeable"; reason: UnsizeableReason }
  | { code: "checkpoint_mismatch"; expectedDigest: string; receivedDigest: string };

export type EngineErrorCode = EngineError["code"];
export const engineErrorCodes = [
  "invalid_input",
  "unsupported",
  "missing_instrument",
  "insufficient_data",
  "no_series_matches",
  "degenerate_strikes",
  "unsizeable",
  "checkpoint_mismatch",
] as const satisfies readonly EngineErrorCode[];

export type NoteCode =
  | "european_pricing"
  | "dividend_yield_defaulted"
  | "no_market_price"
  | "iv_from_average_price"
  | "iv_not_converged"
  | "below_intrinsic"
  | "stale_price"
  | "no_risk_profile"
  | "limit_breach_warned"
  | "missed_entry"
  | "intraday_option_fill_at_fair_value"
  | "short_window_not_annualized"
  | "non_positive_equity"
  | "no_thesis_claim"
  | "no_operation"
  | "unbounded_max_loss"
  | "zero_max_loss"
  | "iv_index_not_bracketed"
  | "risk_free_rate_defaulted"
  | "negative_cash"
  | "settlement_pending"
  | "settlement_costs_not_modeled"
  | "less_than_one_effective_unit"
  | "stale_price_across_corporate_action"
  | "option_strike_unadjusted_across_corporate_action"
  | "option_strike_derived_across_corporate_action"
  | "candle_less_sessions_excluded"
  | "warm_up_sessions_excluded"
  // Retired by #383: a stored `backtest_runs` row from before 0.20.0 can still carry this code
  // (ADR-0013's #383 addendum), so it stays parseable; `runBacktest` never emits it from 0.20.0
  // on, having replaced it with the narrower `roll_no_series_match` below.
  | "adjustment_not_applied"
  | "roll_no_series_match"
  | "roll_refused_limit_breach"
  | "spread_not_modeled"
  | "swap_not_modeled"
  | "forex_costs_simplified"
  | "intrabar_stop_assumed"
  | "swap_rounded_to_zero"
  | "missing_bars";
export const noteCodes = [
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
] as const satisfies readonly NoteCode[];

export type Note = { code: NoteCode; message: string };

export type MarketViewCollection =
  | "candles"
  | "corporateActions"
  | "optionSeries"
  | "optionPrices"
  | "quotes"
  | "macro"
  | "dividendYields"
  | "impliedVolatilityIndex";
export const marketViewCollections = [
  "candles",
  "corporateActions",
  "optionSeries",
  "optionPrices",
  "quotes",
  "macro",
  "dividendYields",
  "impliedVolatilityIndex",
] as const satisfies readonly MarketViewCollection[];

export type TruncationReason = "after_at" | "unreferenced_instrument";
export const truncationReasons = [
  "after_at",
  "unreferenced_instrument",
] as const satisfies readonly TruncationReason[];

export type TruncationReport = {
  collection: MarketViewCollection;
  ticker: Ticker | null;
  dropped: number;
  reason: TruncationReason;
};

export type PricingModel = "bsm_continuous_yield";
export const pricingModels = ["bsm_continuous_yield"] as const satisfies readonly PricingModel[];

export type Provenance = {
  engineVersion: string;
  pricingModel: PricingModel;
  truncated: TruncationReport[];
  dataVersion: string | null;
  datasetNotes: string[];
};

export type TradingSession = { date: SessionDate; open: Instant; close: Instant };

export type CandleForm = "adjusted" | "nominal";
export const candleForms = ["adjusted", "nominal"] as const satisfies readonly CandleForm[];

export type Candle = {
  ticker: Ticker;
  timeframe: Timeframe;
  session: SessionDate;
  asOf: Instant;
  open: DecimalString;
  high: DecimalString;
  low: DecimalString;
  close: DecimalString;
  tradedQuantity: number;
};

export type CorporateActionFactor = {
  ticker: Ticker;
  exDate: SessionDate;
  asOf: Instant;
  factor: DecimalString;
};

export type OptionRight = "call" | "put";
export const optionRights = ["call", "put"] as const satisfies readonly OptionRight[];

export type ExerciseStyle = "american" | "european";
export const exerciseStyles = ["american", "european"] as const satisfies readonly ExerciseStyle[];

// ADR-0063: how an in-the-money leg settles at expiry. Absent (= "physical") keeps every
// equity option's pre-existing behaviour: the underlying changes hands at the strike. "cash"
// is B3's own rule for every index option (e.g. Ibovespa): there is no underlying to deliver,
// so the leg settles for its intrinsic value in cash instead of a fill on the index itself.
export type SettlementStyle = "physical" | "cash";
export const settlementStyles = ["physical", "cash"] as const satisfies readonly SettlementStyle[];

export type OptionSeries = {
  ticker: Ticker;
  underlying: Ticker;
  right: OptionRight;
  strike: DecimalString;
  expiry: SessionDate;
  style: ExerciseStyle;
  asOf: Instant;
  // B3's registry PricFctr (ADR-0063): index options (e.g. Ibovespa) are quoted in index
  // points at this many points per real of premium (Ibovespa: 100, i.e. R$ 0,01 per point).
  // Absent for every equity option, which is priced and quoted in reais directly (factor 1,
  // the pre-existing behaviour).
  priceFactor?: DecimalString | undefined;
  // ADR-0063: never inferred from `priceFactor` (a priceFactor is only a quotation-unit
  // conversion; settlement style is the registry's own, separate `TpMerc`/instrument-category
  // fact). Named `settlementStyle`, not `settlement`, since "settlement" already names the
  // event on this same API (`proposeSettlement`, `LegSettlement`, `SettlementProposal`).
  settlementStyle?: SettlementStyle | undefined;
};

export type OptionDayPrice = {
  ticker: Ticker;
  session: SessionDate;
  asOf: Instant;
  average: DecimalString | null;
  close: DecimalString | null;
  trades: number;
  tradedQuantity: number;
};

export type Quote = {
  ticker: Ticker;
  asOf: Instant;
  last: DecimalString | null;
  bid: DecimalString | null;
  ask: DecimalString | null;
};

export type MacroSeriesKind = "cdi" | "selic" | "ipca";
export const macroSeriesKinds = [
  "cdi",
  "selic",
  "ipca",
] as const satisfies readonly MacroSeriesKind[];

export type MacroPoint = {
  series: MacroSeriesKind;
  date: SessionDate;
  asOf: Instant;
  annualRate: DecimalString;
};

export type DividendYieldPoint = { underlying: Ticker; asOf: Instant; annualYield: DecimalString };

export type ImpliedVolatilityIndexPoint = {
  underlying: Ticker;
  session: SessionDate;
  asOf: Instant;
  impliedVolatility: DecimalString;
};

export type MarketView = {
  calendar: TradingSession[];
  candles: Candle[];
  corporateActions: CorporateActionFactor[];
  optionSeries: OptionSeries[];
  optionPrices: OptionDayPrice[];
  quotes: Quote[];
  macro: MacroPoint[];
  dividendYields: DividendYieldPoint[];
  impliedVolatilityIndex: ImpliedVolatilityIndexPoint[];
  dataVersion?: string;
  datasetNotes?: string[];
};

export type DataWindow = {
  from: Instant;
  to: Instant;
  instruments: Ticker[];
  timeframes: Timeframe[];
  collections: MarketViewCollection[];
};

export type StrategyVersion = { id: string; definition: StrategyDefinition; structure: Structure };

export type LegRole = LegTemplate["role"];
export type Side = LegTemplate["side"];

export type Leg = { role: LegRole; side: Side; ticker: Ticker; quantity: Quantity };

export type LegInput = Leg & { price?: DecimalString; volatility?: DecimalString };

export type OperationLeg = Leg & { entryPrice: DecimalString };

export type Operation = {
  id: string;
  underlying: Ticker;
  legs: OperationLeg[];
  expiry: SessionDate | null;
  openedAt: SessionDate;
  strategyVersionId: string | null;
  rolledFrom: string | null;
};

export type Fill = {
  ticker: Ticker;
  side: Side;
  quantity: Quantity;
  price: DecimalString;
  session: SessionDate;
  at: Instant;
  costs: Centavos;
};

export type Position = { ticker: Ticker; quantity: SignedQuantity; averageCost: DecimalString };

export type Greeks = {
  delta: DecimalString;
  gamma: DecimalString;
  theta: DecimalString;
  vega: DecimalString;
  rho: DecimalString;
};

export type RiskLimit = keyof RiskProfile["limits"];

export type LimitBreach = { limit: RiskLimit; value: DecimalString; allowed: DecimalString };

export type PriceSource = "given" | "mid" | "last" | "close" | "average";
export const priceSources = [
  "given",
  "mid",
  "last",
  "close",
  "average",
] as const satisfies readonly PriceSource[];

export type VolatilitySource = "given" | "own_implied" | "last_trade_implied" | "closing_iv_index";
export const volatilitySources = [
  "given",
  "own_implied",
  "last_trade_implied",
  "closing_iv_index",
] as const satisfies readonly VolatilitySource[];

export type LegSelection = {
  structure: Structure;
  underlying: Ticker;
  strikes: StrikeSelection[];
  expiry: ExpirySelection;
  quantity: Quantity | SizingRule;
};

export type LegValuation = {
  leg: Leg;
  price: DecimalString | null;
  priceSource: PriceSource | null;
  stale: { session: SessionDate } | null;
  fairValue: DecimalString | null;
  impliedVolatility: DecimalString | null;
  volatilitySource: VolatilitySource | null;
  greeks: Greeks | null;
  timeToExpiryYears: DecimalString | null;
  notes: Note[];
};

export type PayoffPoint = { underlying: DecimalString; pnl: Centavos };

export type ProbabilityOfProfit = {
  probability: DecimalString;
  volatility: DecimalString;
  volatilityFrom: Ticker[];
};

export type OperationPricing = {
  at: Instant;
  underlying: Ticker;
  spot: DecimalString;
  riskFreeRate: DecimalString;
  dividendYield: DecimalString;
  legs: LegValuation[];
  netPremium: Centavos;
  greeks: Greeks;
  payoff: PayoffPoint[];
  // ADR-0077: the P&L at `at` (mark-to-model) over the expiry curve's samples plus a grid one
  // percent of spot apart from 0.8x to 1.2x spot and on to the farthest of them; null with no
  // option leg or when one has no volatility to value it with. Absent from `markToMarket`'s
  // pricing and from pricing stored before 0.18.0.
  payoffNow?: PayoffPoint[] | null;
  breakEvens: DecimalString[];
  // ADR-0082: model-implied P(expiry payoff > 0), lognormal with the risk-neutral drift and the
  // sigma of the option leg(s) nearest spot; null with no option leg, no leg sigma, T = 0, legs
  // on different expiries or a leg with no premium. Absent from `markToMarket`'s pricing and
  // from pricing stored before 0.21.0.
  probabilityOfProfit?: ProbabilityOfProfit | null;
  maxLoss: Centavos | "unbounded";
  maxGain: Centavos | "unbounded";
  limitBreaches: LimitBreach[];
  notes: Note[];
  provenance: Provenance;
};

export type IndicatorSeries = {
  ticker: Ticker;
  timeframe: Timeframe;
  form: CandleForm;
  candles: Candle[];
  series: { indicator: IndicatorSpec; values: (DecimalString | null)[] }[];
  notes: Note[];
  provenance: Provenance;
};

export type IndicatorReading = { indicator: IndicatorSpec; value: DecimalString | null };

export type SignalBase = {
  strategyVersionId: string;
  ticker: Ticker;
  timeframe: Timeframe;
  at: Instant;
  session: SessionDate;
  indicators: IndicatorReading[];
};

export type Proposal = { legs: Leg[]; pricing: OperationPricing };

export type Signal = SignalBase &
  (
    | { kind: "entry"; proposal: Proposal }
    | { kind: "exit"; operationId: string; rule: ExitRule }
    | { kind: "adjust"; operationId: string; rule: AdjustmentRule; proposal: Proposal }
  );

export type SignalKind = Signal["kind"];
export const signalKinds = ["entry", "exit", "adjust"] as const satisfies readonly SignalKind[];

export type EvaluationOutcome =
  | "signal"
  | "conditions_not_met"
  | "no_series_match"
  | "degenerate_strikes"
  | "insufficient_data"
  | "unsizeable";
export const evaluationOutcomes = [
  "signal",
  "conditions_not_met",
  "no_series_match",
  "degenerate_strikes",
  "insufficient_data",
  "unsizeable",
] as const satisfies readonly EvaluationOutcome[];

export type EvaluationReason =
  | "signal"
  | "conditions_not_met"
  | "no_candles"
  | "no_candles_in_catch_up_window"
  | "entry_condition_warmup"
  | "no_series_match"
  | "degenerate_strikes"
  | "no_declared_capital"
  | "unbounded_max_loss"
  | "zero_units"
  | "unaffordable_budget"
  | "insufficient_market_data_for_proposal"
  | "exit_rule_unknown"
  | "profit_target_zero_base"
  | "stop_loss_zero_base";
export const evaluationReasons = [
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
] as const satisfies readonly EvaluationReason[];

export type EvaluationRecord = {
  ticker: Ticker;
  at: Instant;
  session: SessionDate;
  outcome: EvaluationOutcome;
  reason: EvaluationReason;
};

export type Evaluation = {
  signals: Signal[];
  evaluations: EvaluationRecord[];
  notes: Note[];
  provenance: Provenance;
};

export type LimitMode = "enforce" | "warn";
export const limitModes = ["enforce", "warn"] as const satisfies readonly LimitMode[];

export type BacktestConfig = {
  strategy: StrategyVersion;
  universe: Ticker[];
  period: { from: SessionDate; to: SessionDate };
  initialCapital: Centavos;
  costModel: CostModel;
  riskProfile: RiskProfile;
  limits: LimitMode;
  sizing: SizingRule | null;
  walkForward: { windowSessions: number } | null;
  seed: number;
};

export type BacktestCheckpoint = {
  schema: 1;
  engineVersion: string;
  configDigest: string;
  cursor: SessionDate;
  state: unknown;
};

export type FillSource =
  "next_session_open" | "next_session_average" | "next_candle_open" | "fair_value" | "settlement";
export const fillSources = [
  "next_session_open",
  "next_session_average",
  "next_candle_open",
  "fair_value",
  "settlement",
] as const satisfies readonly FillSource[];

export type SimulatedFill = Fill & { operationId: string; source: FillSource };

export type MissedEntryReason =
  "no_trades" | "limit_breach" | "no_series_match" | "degenerate_strikes" | "unsizeable";
export const missedEntryReasons = [
  "no_trades",
  "limit_breach",
  "no_series_match",
  "degenerate_strikes",
  "unsizeable",
] as const satisfies readonly MissedEntryReason[];

export type MissedEntry = {
  ticker: Ticker;
  signalAt: Instant;
  sessionsTried: number;
  reason: MissedEntryReason;
};

export type CloseReason =
  | { kind: "exit_rule"; rule: ExitRule }
  | { kind: "rolled"; toOperationId: string }
  | { kind: "period_end" };

export type CloseReasonKind = CloseReason["kind"];
export const closeReasonKinds = [
  "exit_rule",
  "rolled",
  "period_end",
] as const satisfies readonly CloseReasonKind[];

export type SettlementOutcome = "kept" | "exercised" | "assigned" | "expired_worthless";
export const settlementOutcomes = [
  "kept",
  "exercised",
  "assigned",
  "expired_worthless",
] as const satisfies readonly SettlementOutcome[];

// `residualValue` (#271): a corporate-action factor that does not divide `leg.quantity` evenly,
// beyond its own rounding (#505), leaves a fractional effective unit that can never actually trade; its cash value (signed, a
// sale positive, a purchase negative) is folded in here instead of being silently rounded away,
// the same residue a mark-to-market or backtest exit already cash-settles. Zero for a leg whose
// factor divides evenly within that rounding (including the common factor-of-1 case) and always zero for a `kept`
// stock leg, which never settles.
// `cashSettlementValue` (ADR-0063, #307 review): the signed cash flow (a long leg's gain
// positive, a short leg's loss negative) an in-the-money leg on a cash-settled series (e.g. an
// Ibovespa option) pays or receives in lieu of a fill on the underlying. Null for every
// physically-settled leg (every equity option, the pre-existing behaviour) and for a `kept`
// stock leg, which never settles either way.
export type LegSettlement =
  | {
      leg: OperationLeg & { role: "stock" };
      outcome: "kept";
      intrinsicValue: null;
      fills: Fill[];
      residualValue: Centavos;
      cashSettlementValue: null;
    }
  | {
      leg: OperationLeg & { role: Exclude<LegRole, "stock">; side: "buy" };
      outcome: "exercised" | "expired_worthless";
      intrinsicValue: DecimalString;
      fills: Fill[];
      residualValue: Centavos;
      cashSettlementValue: Centavos | null;
    }
  | {
      leg: OperationLeg & { role: Exclude<LegRole, "stock">; side: "sell" };
      outcome: "assigned" | "expired_worthless";
      intrinsicValue: DecimalString;
      fills: Fill[];
      residualValue: Centavos;
      cashSettlementValue: Centavos | null;
    };

// residualSettledBy distinguishes an expired operation whose settlement fully netted or whose
// residual was actually traded (a real result, counted in winRate/profitFactor) from one whose
// residual was only marked at period_end (a valuation, excluded the same way a period_end
// close already is, ADR-0013 "Equity and metrics"). "cash" is a residual a corporate action
// dissolved below one share before it could trade: wholly cash-settled, still a real result.
export type ResidualSettledBy = "trade" | "cash" | "period_end" | null;

export type SimulatedOperation = Operation & {
  pnl: Centavos;
  maxLoss: Centavos | "unbounded";
} & (
    | { status: "closed"; closedAt: SessionDate; closeReason: CloseReason }
    | {
        status: "expired";
        closedAt: SessionDate;
        settlement: LegSettlement[];
        residualSettledBy: ResidualSettledBy;
      }
  );

export type SimulatedOperationStatus = SimulatedOperation["status"];
export const simulatedOperationStatuses = [
  "closed",
  "expired",
] as const satisfies readonly SimulatedOperationStatus[];

export type EquityPoint = {
  session: SessionDate;
  equity: Centavos;
  cash: Centavos;
  drawdown: DecimalString;
};

export type BacktestMetrics = {
  sessions: number;
  operations: number;
  totalReturn: DecimalString;
  cagr: DecimalString | null;
  maxDrawdown: DecimalString;
  sharpe: DecimalString | null;
  winRate: DecimalString | null;
  profitFactor: DecimalString | null;
  exposure: DecimalString;
  fees: Centavos;
  taxes: Centavos;
  slippage: Centavos;
};

export type WalkForwardWindow = { from: SessionDate; to: SessionDate; metrics: BacktestMetrics };

export type MonthlyTax = {
  month: string;
  stockSales: Centavos;
  stockGain: Centavos;
  optionGain: Centavos;
  exemptGain: Centavos;
  netGain: Centavos;
  tax: Centavos;
};

export type SessionLimitBreach = LimitBreach & { session: SessionDate; ticker: Ticker };

export type BacktestRun = {
  config: BacktestConfig;
  configDigest: string;
  operations: SimulatedOperation[];
  fills: SimulatedFill[];
  missedEntries: MissedEntry[];
  limitBreaches: SessionLimitBreach[];
  equityCurve: EquityPoint[];
  metrics: BacktestMetrics;
  walkForward: WalkForwardWindow[] | null;
  taxes: MonthlyTax[];
  notes: Note[];
  provenance: Provenance;
};

export type BacktestProgress =
  | {
      status: "paused";
      checkpoint: BacktestCheckpoint;
      sessionsDone: number;
      sessionsTotal: number;
      next: DataWindow;
    }
  | { status: "complete"; run: BacktestRun };

export type BacktestProgressStatus = BacktestProgress["status"];
export const backtestProgressStatuses = [
  "paused",
  "complete",
] as const satisfies readonly BacktestProgressStatus[];

export type PositionValuation = {
  position: Position;
  price: DecimalString | null;
  priceSource: PriceSource | null;
  stale: { session: SessionDate } | null;
  value: Centavos | null;
  unrealizedPnl: Centavos | null;
  notes: Note[];
};

export type OperationValuation = {
  operation: Operation;
  pricing: OperationPricing;
  unrealizedPnl: Centavos;
};

export type PortfolioValuation = {
  at: Instant;
  positions: PositionValuation[];
  operations: OperationValuation[];
  totals: { equity: Centavos; cash: Centavos; unrealizedPnl: Centavos; greeks: Greeks };
  limitBreaches: LimitBreach[];
  notes: Note[];
  provenance: Provenance;
};

export type SettlementProposal = {
  operationId: string;
  expiry: SessionDate;
  underlyingClose: DecimalString;
  legs: LegSettlement[];
  notes: Note[];
  provenance: Provenance;
};

export type DecisionKind = "enter" | "do_not_enter" | "hold" | "adjust" | "exit";
export const decisionKinds = [
  "enter",
  "do_not_enter",
  "hold",
  "adjust",
  "exit",
] as const satisfies readonly DecisionKind[];

export type ScoreSubject = DecisionKind | "analysis";
export const scoreSubjects = [
  ...decisionKinds,
  "analysis",
] as const satisfies readonly ScoreSubject[];

export type DecisionOrigin = { kind: "signal"; strategy: StrategyVersion } | { kind: "manual" };

export type DecisionOriginKind = DecisionOrigin["kind"];
export const decisionOriginKinds = [
  "signal",
  "manual",
] as const satisfies readonly DecisionOriginKind[];

export type PnlScore =
  | { pnl: null; maxLoss: null; normalizedPnl: null }
  | { pnl: Centavos; maxLoss: "unbounded"; normalizedPnl: null }
  | { pnl: Centavos; maxLoss: Centavos; normalizedPnl: DecimalString | null };

export type ThesisScore =
  { claim: null } | { claim: ThesisClaim; held: boolean; brier: DecimalString };

export type Score = PnlScore & {
  thesis: ThesisScore;
  counterfactualPnl: Centavos | null;
  notes: Note[];
  provenance: Provenance;
};

export type ImpliedVolatilityIndexMethod = "atm_30d_variance_interpolated";
export const impliedVolatilityIndexMethods = [
  "atm_30d_variance_interpolated",
] as const satisfies readonly ImpliedVolatilityIndexMethod[];

export type ImpliedVolatilityIndex = {
  underlying: Ticker;
  session: SessionDate;
  impliedVolatility: DecimalString | null;
  method: ImpliedVolatilityIndexMethod;
  seriesUsed: Ticker[];
  notes: Note[];
  provenance: Provenance;
};

export type TrendLabel = "up" | "down" | "sideways";
export const trendLabels = ["up", "down", "sideways"] as const satisfies readonly TrendLabel[];

export type MomentumLabel = "oversold" | "neutral" | "overbought";
export const momentumLabels = [
  "oversold",
  "neutral",
  "overbought",
] as const satisfies readonly MomentumLabel[];

export type RangeLabel = "calm" | "normal" | "wide";
export const rangeLabels = ["calm", "normal", "wide"] as const satisfies readonly RangeLabel[];

export type ImpliedVolatilityLabel = "low" | "normal" | "high";
export const impliedVolatilityLabels = [
  "low",
  "normal",
  "high",
] as const satisfies readonly ImpliedVolatilityLabel[];

export type OptionLiquidityLabel = "liquid" | "thin" | "none";
export const optionLiquidityLabels = [
  "liquid",
  "thin",
  "none",
] as const satisfies readonly OptionLiquidityLabel[];

// The project's default label boundaries (ADR-0059). Every boundary is inclusive on the side of
// the extreme label: an RSI of exactly 30 reads oversold, an IV rank of exactly 70 reads high.
export const assetReadingThresholds = {
  smaShortLength: 50,
  smaLongLength: 200,
  rsiLength: 14,
  rsiOversold: "30",
  rsiOverbought: "70",
  atrLength: 14,
  atrShareCalm: "0.015",
  atrShareWide: "0.035",
  ivRankLookbackSessions: 252,
  ivRankLow: "30",
  ivRankHigh: "70",
  liquidTradedSeries: 10,
  nextExpiries: 3,
} as const;

export type AssetReadingThresholds = typeof assetReadingThresholds;

export type AssetReading = {
  ticker: Ticker;
  session: SessionDate | null;
  close: DecimalString | null;
  trend: {
    label: TrendLabel | null;
    smaShort: DecimalString | null;
    smaLong: DecimalString | null;
  };
  momentum: { label: MomentumLabel | null; rsi: DecimalString | null };
  range: { label: RangeLabel | null; atr: DecimalString | null; atrShare: DecimalString | null };
  impliedVolatility: {
    label: ImpliedVolatilityLabel | null;
    ivRank: DecimalString | null;
    latest: { session: SessionDate; impliedVolatility: DecimalString } | null;
  };
  options: {
    label: OptionLiquidityLabel;
    session: SessionDate | null;
    tradedSeries: number;
    nextExpiries: { expiry: SessionDate; series: number; tradedSeries: number }[];
  };
  thresholds: AssetReadingThresholds;
  notes: Note[];
  provenance: Provenance;
};

export type ChartDirection = "up" | "down";
export const chartDirections = ["up", "down"] as const satisfies readonly ChartDirection[];

export type ChartReadingKind =
  | "support_test"
  | "resistance_test"
  | "breakout_up"
  | "breakout_down"
  | "upswing_retracement"
  | "downswing_retracement"
  | "head_and_shoulders"
  | "inverse_head_and_shoulders"
  | "double_top"
  | "double_bottom";
export const chartReadingKinds = [
  "support_test",
  "resistance_test",
  "breakout_up",
  "breakout_down",
  "upswing_retracement",
  "downswing_retracement",
  "head_and_shoulders",
  "inverse_head_and_shoulders",
  "double_top",
  "double_bottom",
] as const satisfies readonly ChartReadingKind[];

// The way each kind is conventionally read (ADR-0094). An outcome counts how often the price then
// went this way; it is what the reading claims, not what the engine expects.
export const chartReadingDirections = {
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
} as const satisfies Record<ChartReadingKind, ChartDirection>;

export type ChartFigureKind = Extract<
  ChartReadingKind,
  "head_and_shoulders" | "inverse_head_and_shoulders" | "double_top" | "double_bottom"
>;
export const chartFigureKinds = [
  "head_and_shoulders",
  "inverse_head_and_shoulders",
  "double_top",
  "double_bottom",
] as const satisfies readonly ChartFigureKind[];

export type ChartSwingKind = "high" | "low";
export const chartSwingKinds = ["high", "low"] as const satisfies readonly ChartSwingKind[];

// ADR-0094 gives each number's source: the figure tolerance and the double top's separation are
// Lo, Mamaysky and Wang (2000); the 20-session channel is Donchian's; the rest are project
// defaults. `requiredSessions` is derived, not free: the sessions a view must hold, ending at the
// one read, for the reading not to depend on where the view starts.
export const chartReadingThresholds = {
  swingSessions: 5,
  lookbackSessions: 120,
  priceTolerance: "0.015",
  levelTurns: 2,
  breakoutSessions: 20,
  retracementRatios: ["0.382", "0.5", "0.618"],
  doubleSeparationSessions: 22,
  figureConfirmationSessions: 20,
  figureHoldingSessions: 20,
  priceJumpRatio: "0.7",
  priceJumpInterruptRatio: "0.2",
  priceJumpRangeSessions: 20,
  requiredSessions: 175,
} as const;
export type ChartReadingThresholds = typeof chartReadingThresholds;

export type ChartPoint = { session: SessionDate; price: DecimalString };

export type ChartSwing = ChartPoint & { kind: ChartSwingKind; confirmedAt: SessionDate };

export type ChartLevel = {
  role: "support" | "resistance";
  price: DecimalString;
  low: DecimalString;
  high: DecimalString;
  turns: number;
  firstTurn: SessionDate;
  lastTurn: SessionDate;
  test: Extract<ChartReadingKind, "support_test" | "resistance_test"> | null;
};

export type ChartBreakout = {
  direction: ChartDirection;
  level: DecimalString;
  volumeRatio: DecimalString | null;
};

export type ChartRetracement = {
  direction: ChartDirection;
  start: ChartPoint;
  end: ChartPoint;
  retraced: DecimalString;
  levels: { ratio: DecimalString; price: DecimalString }[];
};

// `neckline.to` is where the neckline stands at the session that confirmed the figure.
export type ChartFigure = {
  kind: ChartFigureKind;
  points: ChartPoint[];
  neckline: { from: ChartPoint; to: ChartPoint };
  confirmedAt: SessionDate;
};

// A session that opened far from the previous close: `ratio` is that open over that close.
// `interrupts` when nothing is read across it, a missing corporate-action factor (ADR-0052) being
// the likelier explanation. A gap at or beyond `priceJumpInterruptRatio`, or its inverse, always
// interrupts (ADR-0094). Below that, false when the session also traded over a wider range than any
// of the `priceJumpRangeSessions` before it, which a change of scale does not cause and a collapse
// does; without a candle on each of those sessions there is nothing to tell them apart by, and it
// interrupts.
export type ChartPriceJump = {
  ticker: Ticker;
  session: SessionDate;
  ratio: DecimalString;
  interrupts: boolean;
};

// `lookback` is null, and every reading empty, when the calendar holds fewer than
// `requiredSessions` sessions up to the one read. `holding` lists the kinds true at `session`;
// `started` the ones among them that were not at the session before, which is what an occurrence
// counts. After a session without a candle only a figure can start: whether another kind already
// held is unknown.
export type ChartReadings = {
  ticker: Ticker;
  session: SessionDate | null;
  close: DecimalString | null;
  lookback: { from: SessionDate; sessions: number; candles: number } | null;
  swings: ChartSwing[];
  levels: ChartLevel[];
  breakout: ChartBreakout | null;
  retracement: ChartRetracement | null;
  figures: ChartFigure[];
  holding: ChartReadingKind[];
  started: ChartReadingKind[];
  priceJumps: ChartPriceJump[];
  thresholds: ChartReadingThresholds;
  notes: Note[];
  provenance: Provenance;
};

// ADR-0101. Every length counts published rates. The averages' two trend lengths are ADR-0059's and
// the level rule is ADR-0094's; `levelTolerance` is a project default, half of the candles' one.
export const exchangeRateReadingThresholds = {
  averageLengths: [20, 50, 200],
  trendLengths: [50, 200],
  turnRates: 5,
  lookbackRates: 120,
  levelTurns: 2,
  levelTolerance: "0.0075",
} as const;
export type ExchangeRateReadingThresholds = typeof exchangeRateReadingThresholds;

export type ExchangeRateLevel = {
  role: "support" | "resistance";
  rate: DecimalString;
  low: DecimalString;
  high: DecimalString;
  turns: number;
  firstTurn: SessionDate;
  lastTurn: SessionDate;
  test: Extract<ChartReadingKind, "support_test" | "resistance_test"> | null;
};

// `points` holds the dates an average exists on. `lookback` is null, and `levels` empty, with fewer
// than `lookbackRates` rates.
export type ExchangeRateReading = {
  date: SessionDate | null;
  rate: DecimalString | null;
  averages: {
    length: ExchangeRateReadingThresholds["averageLengths"][number];
    latest: DecimalString | null;
    points: { date: SessionDate; value: DecimalString }[];
  }[];
  trend: TrendLabel | null;
  lookback: { from: SessionDate; rates: number } | null;
  levels: ExchangeRateLevel[];
  thresholds: ExchangeRateReadingThresholds;
  notes: Note[];
  provenance: Provenance;
};

// ADR-0094: `criticalValue` is the normal quantile that keeps the chance of a single false edge
// over every kind and horizon of one call at 5% (0.05 / 30, two-sided). A sample needs occurrences on
// `minimumSessions` sessions, worth at least `minimumWindows` separate windows of
// `bandwidthHorizons` horizons.
export const chartOutcomeThresholds = {
  horizons: [5, 10, 20],
  minimumSessions: 30,
  bandwidthHorizons: 3,
  minimumWindows: 5,
  familyConfidence: "0.95",
  criticalValue: "3.143980",
} as const;
export type ChartOutcomeThresholds = typeof chartOutcomeThresholds;
export type ChartOutcomeHorizon = ChartOutcomeThresholds["horizons"][number];

export type ChartOutcomeVerdict =
  "better_than_ordinary" | "no_difference" | "worse_than_ordinary" | "insufficient_sample";
export const chartOutcomeVerdicts = [
  "better_than_ordinary",
  "no_difference",
  "worse_than_ordinary",
  "insufficient_sample",
] as const satisfies readonly ChartOutcomeVerdict[];

export type ChartOccurrence = {
  kind: ChartReadingKind;
  ticker: Ticker;
  session: SessionDate;
  returns: { horizon: ChartOutcomeHorizon; value: DecimalString | null }[];
};

// Rates are the share of occurrences, or of ordinary sessions, whose price then went the kind's
// own way. `edge` is their difference, `interval` its range at `familyConfidence`.
export type ChartOutcomeStatistics = {
  rate: DecimalString;
  ordinaryRate: DecimalString;
  edge: DecimalString;
  standardError: DecimalString;
  interval: { low: DecimalString; high: DecimalString };
  averageReturn: DecimalString;
  ordinaryAverageReturn: DecimalString;
};

export type ChartOutcome = {
  kind: ChartReadingKind;
  direction: ChartDirection;
  horizon: ChartOutcomeHorizon;
  occurrences: number;
  sessions: number;
} & (
  | {
      verdict: Exclude<ChartOutcomeVerdict, "insufficient_sample">;
      statistics: ChartOutcomeStatistics;
    }
  | { verdict: "insufficient_sample"; statistics: null }
);

export type ChartReadingOutcomes = {
  coverage: { ticker: Ticker; from: SessionDate; to: SessionDate; sessions: number }[];
  outcomes: ChartOutcome[];
  occurrences: ChartOccurrence[];
  priceJumps: ChartPriceJump[];
  thresholds: ChartReadingThresholds;
  outcomeThresholds: ChartOutcomeThresholds;
  notes: Note[];
  provenance: Provenance;
};

export type RebalanceMode = "sell_and_buy" | "buy_only";
export const rebalanceModes = [
  "sell_and_buy",
  "buy_only",
] as const satisfies readonly RebalanceMode[];

export type LotRule = "round_lot_and_fractional" | "round_lot_only";
export const lotRules = [
  "round_lot_and_fractional",
  "round_lot_only",
] as const satisfies readonly LotRule[];

export type TradeMarket = "round_lot" | "fractional";
export const tradeMarkets = ["round_lot", "fractional"] as const satisfies readonly TradeMarket[];

export type RebalanceTrade = {
  ticker: Ticker;
  side: Side;
  market: TradeMarket;
  quantity: Quantity;
  price: DecimalString;
  value: Centavos;
  costs: Centavos;
};

export type AllocationDrift = {
  targetWeight: DecimalString;
  weightBefore: DecimalString;
  weightAfter: DecimalString;
  driftBefore: DecimalString;
  driftAfter: DecimalString;
  outsideBand: boolean;
};

export type RebalanceLine = AllocationDrift & {
  ticker: Ticker;
  // Integer share counts, not money; zero is allowed, so not a Quantity.
  heldBefore: number;
  heldAfter: number;
};

export type RebalanceProposal = {
  outsideBand: boolean;
  trades: RebalanceTrade[];
  assets: RebalanceLine[];
  cash: AllocationDrift & { before: Centavos; after: Centavos };
  valueBefore: Centavos;
  valueAfter: Centavos;
  costs: Centavos;
  provenance: Provenance;
};

export type CompanySector = "financial" | "utility" | "other";
export const companySectors = [
  "financial",
  "utility",
  "other",
] as const satisfies readonly CompanySector[];

export type ShareClass = "on" | "pn" | "unit";
export const shareClasses = ["on", "pn", "unit"] as const satisfies readonly ShareClass[];

export type StatementForm = "quarterly" | "annual";
export const statementForms = ["quarterly", "annual"] as const satisfies readonly StatementForm[];

export type StatementBasis = "consolidated" | "individual";
export const statementBases = [
  "consolidated",
  "individual",
] as const satisfies readonly StatementBasis[];

export type StatementChart = "standard" | "financial";
export const statementCharts = [
  "standard",
  "financial",
] as const satisfies readonly StatementChart[];

export type CompanyListing = {
  company: string;
  sector: CompanySector;
  tickers: { ticker: Ticker; shareClass: ShareClass }[];
};

export type StatementIncome = {
  ebit: DecimalString | null;
  equityMethodIncome: DecimalString | null;
};

export type StatementBalance = {
  totalAssets: DecimalString | null;
  currentAssets: DecimalString | null;
  cash: DecimalString | null;
  shortTermInvestments: DecimalString | null;
  longTermReceivables: DecimalString | null;
  longTermInventories: DecimalString | null;
  longTermBiologicalAssets: DecimalString | null;
  investmentProperty: DecimalString | null;
  propertyPlantEquipment: DecimalString | null;
  intangibles: DecimalString | null;
  goodwill: DecimalString | null;
  currentLiabilities: DecimalString | null;
  shortTermDebt: DecimalString | null;
  longTermDebt: DecimalString | null;
  nonControllingInterest: DecimalString | null;
};

// ADR-0087: counts as filed in the CVM capital table, whose unit (shares or thousands) is not
// known; only ratios between them are ever read, so the unit cancels.
export type FiledShareCapital = { capital: number; treasury: number };

export type CompanyStatement = {
  company: string;
  form: StatementForm;
  periodEnd: SessionDate;
  version: number;
  asOf: Instant;
  basis: StatementBasis;
  chart: StatementChart;
  fiscalYearStart: SessionDate;
  quarterStart: SessionDate | null;
  quarter: StatementIncome | null;
  yearToDate: StatementIncome;
  balance: StatementBalance;
  filedCapital: { on: FiledShareCapital; pn: FiledShareCapital } | null;
};

export type ListedShareCount = {
  ticker: Ticker;
  shares: number;
  session: SessionDate;
  asOf: Instant;
};

export type CompanyFundamentalsStatus =
  | "computed"
  | "financial"
  | "no_statement"
  | "stale_statement"
  | "incomplete_statement"
  | "no_price"
  | "no_share_count";
export const companyFundamentalsStatuses = [
  "computed",
  "financial",
  "no_statement",
  "stale_statement",
  "incomplete_statement",
  "no_price",
  "no_share_count",
] as const satisfies readonly CompanyFundamentalsStatus[];

export type CompanyFundamentalsFlag =
  "priced_at_other_class" | "unlisted_class_estimated" | "share_count_unconfirmed";
export const companyFundamentalsFlags = [
  "priced_at_other_class",
  "unlisted_class_estimated",
  "share_count_unconfirmed",
] as const satisfies readonly CompanyFundamentalsFlag[];

export const companyFundamentalsThresholds = {
  maxStatementAgeDays: 200,
  maxShareCountAgeDays: 100,
  liquidityWindowSessions: 42,
  shareCountAgreementLow: "0.8",
  shareCountAgreementHigh: "1.25",
  ratioDecimalPlaces: 6,
} as const;

export type CompanyFundamentalsThresholds = typeof companyFundamentalsThresholds;

export type CompanyFundamentals = {
  company: string;
  sector: CompanySector;
  status: CompanyFundamentalsStatus;
  ticker: Ticker | null;
  statement: {
    form: StatementForm;
    periodEnd: SessionDate;
    version: number;
    basis: StatementBasis;
    asOf: Instant;
  } | null;
  ebit: Centavos | null;
  marketCap: Centavos | null;
  enterpriseValue: Centavos | null;
  capitalEmployed: Centavos | null;
  earningsYield: DecimalString | null;
  returnOnCapital: DecimalString | null;
  evToEbit: DecimalString | null;
  averageDailyTradedValue: Centavos;
  flags: CompanyFundamentalsFlag[];
};

export type CompanyFundamentalsReading = {
  session: SessionDate;
  companies: CompanyFundamentals[];
  thresholds: CompanyFundamentalsThresholds;
  notes: Note[];
  provenance: Provenance;
};

export type CompanyRankingSpec = {
  minAverageDailyTradedValue: Centavos;
  excludeUtilities: boolean;
};

export type CompanyRankingExclusion =
  | Exclude<CompanyFundamentalsStatus, "computed">
  | "utility"
  | "non_positive_ebit"
  | "non_positive_enterprise_value"
  | "non_positive_capital"
  | "below_liquidity";
export const companyRankingExclusions = [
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
] as const satisfies readonly CompanyRankingExclusion[];

export type RankedCompany = {
  company: string;
  rank: number;
  earningsYieldRank: number;
  returnOnCapitalRank: number;
};

export type CompanyRanking = {
  ranked: RankedCompany[];
  excluded: { company: string; reason: CompanyRankingExclusion }[];
};

export type Capabilities = {
  engineVersion: string;
  timeframes: Timeframe[];
  indicators: IndicatorSpec["kind"][];
  strikeSelections: StrikeSelection["kind"][];
  expirySelections: ExpirySelection["kind"][];
  sizingRules: SizingRule["kind"][];
  exitRules: ExitRule["kind"][];
  adjustmentRules: AdjustmentRule["kind"][];
  thesisClaims: ThesisClaim["kind"][];
  pricingModels: PricingModel[];
};

export type CapabilityVocabulary = keyof Omit<Capabilities, "engineVersion">;
export const capabilityVocabularies = [
  "timeframes",
  "indicators",
  "strikeSelections",
  "expirySelections",
  "sizingRules",
  "exitRules",
  "adjustmentRules",
  "thesisClaims",
  "pricingModels",
] as const satisfies readonly CapabilityVocabulary[];

// ADR-0088 section 1: a forex calendar is generated by rule, never ingested, so it is
// synchronous like `dataWindow` and shares its `TradingSession` shape unchanged — a view never
// mixes B3 and forex rows, and no existing type changes.
export type ForexCandleSlot = { session: SessionDate; open: Instant; close: Instant };
export type ForexCalendarInput = { from: SessionDate; to: SessionDate; timeframe: ForexTimeframe };
export type ForexCalendar = {
  timeframe: ForexTimeframe;
  sessions: TradingSession[];
  slots: ForexCandleSlot[];
};

// ADR-0088 sections 2 to 6. A forex amount is an integer count of the account currency's minor
// unit, never BRL centavos; every forex price, pip and ratio scale is that ADR's section 3.
export type AccountMoney = { currency: ForexAccountCurrency; minorUnits: MinorUnits };

export type ForexConversionStep = {
  pair: ForexPair;
  price: DecimalString;
  inverted: boolean;
  stale: { session: SessionDate } | null;
};

export type ForexMarginSource = "leverage" | "rate" | "esma_default";
export const forexMarginSources = [
  "leverage",
  "rate",
  "esma_default",
] as const satisfies readonly ForexMarginSource[];

export type ForexSpreadSource = "quote" | "settings";
export const forexSpreadSources = [
  "quote",
  "settings",
] as const satisfies readonly ForexSpreadSource[];

export type ForexSizeLimit = "risk" | "margin";
export const forexSizeLimits = ["risk", "margin"] as const satisfies readonly ForexSizeLimit[];

export type ForexMargin = {
  required: AccountMoney;
  leverage: DecimalString;
  rate: DecimalString;
  source: ForexMarginSource;
};

export type ForexSpread = { pips: DecimalString; source: ForexSpreadSource; cost: AccountMoney };

export const forexDefaults = {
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
} as const;

export type ForexOperationPricing = {
  at: Instant;
  pair: ForexPair;
  side: Side;
  units: ForexUnits;
  lots: DecimalString;
  entry: DecimalString;
  entrySource: PriceSource;
  stale: { session: SessionDate } | null;
  stop: DecimalString | null;
  target: DecimalString | null;
  pipSize: DecimalString;
  stopPips: DecimalString | null;
  targetPips: DecimalString | null;
  pipValue: AccountMoney;
  notional: AccountMoney;
  margin: ForexMargin;
  spread: ForexSpread | null;
  swapPerNight: AccountMoney | null;
  risk: AccountMoney | null;
  reward: AccountMoney | null;
  rewardToRisk: DecimalString | null;
  sizing: { fraction: DecimalString; capital: AccountMoney; limitedBy: ForexSizeLimit } | null;
  conversion: ForexConversionStep[];
  notes: Note[];
  provenance: Provenance;
};

export type ForexOperation = {
  id: string;
  instrument: ForexInstrument;
  side: Side;
  units: ForexUnits;
  entry: DecimalString;
  openedAt: Instant;
};

export type ForexSwapAccrual = { nights: number; amount: AccountMoney | null };

export type ForexOperationValuation = {
  id: string;
  pair: ForexPair;
  side: Side;
  units: ForexUnits;
  lots: DecimalString;
  entry: DecimalString;
  price: DecimalString | null;
  priceSource: PriceSource | null;
  stale: { session: SessionDate } | null;
  pips: DecimalString | null;
  pipValue: AccountMoney | null;
  notional: AccountMoney | null;
  margin: ForexMargin | null;
  pricePnl: AccountMoney | null;
  swap: ForexSwapAccrual | null;
  unrealizedPnl: AccountMoney | null;
  conversion: ForexConversionStep[];
  notes: Note[];
};

export type ForexAccountValuation = {
  at: Instant;
  currency: ForexAccountCurrency;
  operations: ForexOperationValuation[];
  totals: {
    cash: AccountMoney;
    unrealizedPnl: AccountMoney | null;
    equity: AccountMoney | null;
    usedMargin: AccountMoney | null;
    freeMargin: AccountMoney | null;
    marginLevel: DecimalString | null;
  };
  stopOutLevel: DecimalString;
  stopOut: boolean | null;
  notes: Note[];
  provenance: Provenance;
};

export type ForexStrategyVersion = { id: string; definition: ForexStrategyDefinition };
export type ForexBacktestConfig = {
  strategy: ForexStrategyVersion;
  instrument: ForexInstrument;
  account: ForexAccount;
  period: { from: SessionDate; to: SessionDate };
  initialCapital: MinorUnits;
  slippagePips: DecimalString;
  walkForward: { windowSessions: number } | null;
};
export type RunForexBacktestInput = { view: MarketView; config: ForexBacktestConfig };

export type ForexCloseReason =
  "stop" | "target" | "condition" | "opposite_signal" | "time" | "stop_out" | "period_end";
export const forexCloseReasons = [
  "stop",
  "target",
  "condition",
  "opposite_signal",
  "time",
  "stop_out",
  "period_end",
] as const satisfies readonly ForexCloseReason[];

export type ForexMissedEntryReason = "conflicting_sides" | "levels_crossed" | "unsizeable";
export const forexMissedEntryReasons = [
  "conflicting_sides",
  "levels_crossed",
  "unsizeable",
] as const satisfies readonly ForexMissedEntryReason[];
export type ForexMissedEntry = {
  signalAt: Instant;
  side: Side | null;
  reason: ForexMissedEntryReason;
};

export type ForexSimulatedOperation = {
  id: string;
  side: Side;
  units: ForexUnits;
  lots: DecimalString;
  signalAt: Instant;
  openedAt: Instant;
  entryReference: DecimalString;
  entry: DecimalString;
  stop: DecimalString;
  target: DecimalString | null;
  risk: AccountMoney;
  limitedBy: ForexSizeLimit;
  closedAt: Instant;
  exitReference: DecimalString;
  exit: DecimalString;
  closeReason: ForexCloseReason;
  pricePnl: AccountMoney;
  swap: ForexSwapAccrual | null;
  spread: AccountMoney;
  slippage: AccountMoney;
  pnl: AccountMoney;
};
export type ForexEquityPoint = {
  session: SessionDate;
  at: Instant;
  equity: AccountMoney;
  cash: AccountMoney;
  drawdown: DecimalString;
};
export type ForexBacktestMetrics = {
  sessions: number;
  operations: number;
  totalReturn: DecimalString;
  cagr: DecimalString | null;
  maxDrawdown: DecimalString;
  sharpe: DecimalString | null;
  winRate: DecimalString | null;
  profitFactor: DecimalString | null;
  exposure: DecimalString;
  stopOuts: number;
  spread: AccountMoney;
  slippage: AccountMoney;
  swap: AccountMoney;
};
export type ForexWalkForwardWindow = {
  from: SessionDate;
  to: SessionDate;
  metrics: ForexBacktestMetrics;
};
export type ForexSignalLevelKind = "distance" | "level";
export const forexSignalLevelKinds = [
  "distance",
  "level",
] as const satisfies readonly ForexSignalLevelKind[];
export type ForexSignalLevel =
  { kind: "distance"; distance: DecimalString } | { kind: "level"; price: DecimalString };
export type ForexEntrySignal = {
  side: Side;
  at: Instant;
  session: SessionDate;
  stop: ForexSignalLevel;
  target: ForexSignalLevel | null;
  indicators: IndicatorReading[];
};
export type ForexBacktestRun = {
  config: ForexBacktestConfig;
  operations: ForexSimulatedOperation[];
  missedEntries: ForexMissedEntry[];
  equityCurve: ForexEquityPoint[];
  metrics: ForexBacktestMetrics;
  walkForward: ForexWalkForwardWindow[] | null;
  signalAtEnd: ForexEntrySignal | null;
  notes: Note[];
  provenance: Provenance;
};
export const MAX_FOREX_BACKTEST_BARS = 20000;

export type DataWindowInput = {
  strategy: StrategyVersion;
  instruments: Ticker[];
  calendar: TradingSession[];
  at: Instant;
  since?: Instant;
};

export type IndicatorsInput = {
  view: MarketView;
  ticker: Ticker;
  timeframe: Timeframe;
  indicators: IndicatorSpec[];
  at: Instant;
  form?: CandleForm;
  instrument?: ForexInstrument;
};

export type PriceOperationInput = {
  view: MarketView;
  at: Instant;
  legs: LegInput[] | LegSelection;
  riskProfile?: RiskProfile;
  openOperationCount?: number;
};

export type EvaluateStrategyInput = {
  view: MarketView;
  strategy: StrategyVersion;
  instruments: Ticker[];
  at: Instant;
  since?: Instant;
  openOperations?: Operation[];
  riskProfile?: RiskProfile;
};

export type RunBacktestInput = {
  view: MarketView;
  config: BacktestConfig;
  resume?: BacktestCheckpoint;
  maxSessions?: number;
};

// ADR-0102: how far a daily price usually goes, never which way. The volatility is RiskMetrics'
// (1996) exponentially weighted average of squared log returns with a zero mean; the other numbers
// are conventions and project defaults, listed with their sources in the ADR.
export const expectedRangeThresholds = {
  horizons: [5, 10, 20],
  deviations: [1, 2],
  decay: "0.94",
  lookbackReturns: 100,
  minimumReturns: 80,
  minimumWindows: 10,
  sessionsPerYear: 252,
  impliedHorizon: 20,
  impliedMaximumAge: 5,
  impliedHigherRatio: "1.1",
  impliedLowerRatio: "0.9",
} as const;
export type ExpectedRangeThresholds = typeof expectedRangeThresholds;
export type ExpectedRangeHorizon = ExpectedRangeThresholds["horizons"][number];
export type ExpectedRangeDeviations = ExpectedRangeThresholds["deviations"][number];

export type ExpectedRangeBand = {
  deviations: ExpectedRangeDeviations;
  low: DecimalString;
  high: DecimalString;
};

// `windows` is how many of the `sessions` tested would not overlap.
export type ExpectedRangeRecord = {
  from: SessionDate;
  to: SessionDate;
  sessions: number;
  windows: number;
  inside: { deviations: ExpectedRangeDeviations; rate: DecimalString }[];
};

export type ImpliedComparison = "higher" | "similar" | "lower";
export const impliedComparisons = [
  "higher",
  "similar",
  "lower",
] as const satisfies readonly ImpliedComparison[];

// Volatilities are annualized. `session` is the implied-volatility index point's own, and
// `recentVolatility` is that session's too; `bands` lie around the last price.
export type ExpectedRangeImplied = {
  session: SessionDate;
  impliedVolatility: DecimalString;
  recentVolatility: DecimalString;
  ratio: DecimalString;
  comparison: ImpliedComparison;
  horizon: ExpectedRangeThresholds["impliedHorizon"];
  bands: ExpectedRangeBand[];
};

export type ExpectedRange = {
  session: SessionDate | null;
  price: DecimalString | null;
  volatility: DecimalString | null;
  horizons: {
    horizon: ExpectedRangeHorizon;
    bands: ExpectedRangeBand[];
    record: ExpectedRangeRecord | null;
  }[];
  implied: ExpectedRangeImplied | null;
  thresholds: ExpectedRangeThresholds;
  notes: Note[];
  provenance: Provenance;
};

// ADR-0103: stocks ranked among themselves by twelve-month momentum, the latest month left out.
// The sources of each number are listed in the ADR.
export const relativeStrengthThresholds = {
  formationSessions: 252,
  skippedSessions: 21,
  maximumAge: 5,
  minimumTradedShare: "0.8",
  groups: 3,
  minimumRanked: 30,
} as const;
export type RelativeStrengthThresholds = typeof relativeStrengthThresholds;

export type RelativeStrengthGroup = "strongest" | "middle" | "weakest";
export const relativeStrengthGroups = [
  "strongest",
  "middle",
  "weakest",
] as const satisfies readonly RelativeStrengthGroup[];

export type RelativeStrengthExclusion =
  "no_recent_price" | "short_history" | "thin_trading" | "price_jump";
export const relativeStrengthExclusions = [
  "no_recent_price",
  "short_history",
  "thin_trading",
  "price_jump",
] as const satisfies readonly RelativeStrengthExclusion[];

// `group` is null when too few tickers are ranked to be split into thirds.
export type RankedStrength = {
  ticker: Ticker;
  momentum: DecimalString;
  rank: number;
  group: RelativeStrengthGroup | null;
};

// `session` is the newest calendar session closed at the instant; `from` and `to` are the sessions
// the return is measured between, null when the calendar is too short. `ranked` is by rank and
// `excluded` by ticker.
export type RelativeStrength = {
  session: SessionDate | null;
  from: SessionDate | null;
  to: SessionDate | null;
  ranked: RankedStrength[];
  excluded: { ticker: Ticker; reason: RelativeStrengthExclusion }[];
  median: DecimalString | null;
  thresholds: RelativeStrengthThresholds;
  notes: Note[];
  provenance: Provenance;
};

export type MarkToMarketInput = {
  view: MarketView;
  at: Instant;
  positions: Position[];
  operations: Operation[];
  cash: Centavos;
  riskProfile?: RiskProfile;
};

export type ProposeSettlementInput = { view: MarketView; operation: Operation };

export type ScoreInput = {
  view: MarketView;
  subject: ScoreSubject;
  decidedAt: Instant;
  horizon: SessionDate;
  confidence: Confidence;
  claim: ThesisClaim | null;
  operation?: Operation;
  realizedFills: Fill[];
  origin: DecisionOrigin;
  costModel: CostModel;
};

export type ImpliedVolatilityIndexInput = { view: MarketView; underlying: Ticker; at: Instant };

export type AssetReadingInput = { view: MarketView; ticker: Ticker; at: Instant };

export type ChartReadingsInput = { view: MarketView; ticker: Ticker; at: Instant };

export type ChartReadingOutcomesInput = { view: MarketView; tickers: Ticker[]; at: Instant };

export type ExpectedRangeInput =
  | { source: "asset"; view: MarketView; ticker: Ticker; at: Instant }
  | { source: "exchange_rate"; rates: ExchangeRateObservation[]; at: Instant };

export type RelativeStrengthInput = { view: MarketView; tickers: Ticker[]; at: Instant };

// ADR-0104: the PTAX against the real exchange rate since the real floated, and the change that
// would make 12 months in dollars pay what the CDI pays. The thirds are compared as counts times 3,
// never as a rounded share.
export const exchangeRateValuationThresholds = {
  since: "1999-01-01",
  recentMonths: 120,
  minimumMonths: 60,
  verdictThirds: { cheap: 1, expensive: 2 },
  maximumMonthsBehind: 6,
  minimumRatesInMonth: 15,
  maximumRateAgeDays: 15,
  breakEvenMonths: 12,
} as const;
export type ExchangeRateValuationThresholds = typeof exchangeRateValuationThresholds;

export type ExchangeRateVerdict = "cheap" | "middle" | "expensive";
export const exchangeRateVerdicts = [
  "cheap",
  "middle",
  "expensive",
] as const satisfies readonly ExchangeRateVerdict[];

export type ExchangeRateValuationGap =
  | "no_rate"
  | "rate_too_old"
  | "no_index"
  | "index_too_old"
  | "index_month_without_rates"
  | "too_few_months";
export const exchangeRateValuationGaps = [
  "no_rate",
  "rate_too_old",
  "no_index",
  "index_too_old",
  "index_month_without_rates",
  "too_few_months",
] as const satisfies readonly ExchangeRateValuationGap[];

// `month` is the month's first day, as Bacen dates it.
export type MonthlyValue = { month: SessionDate; value: DecimalString };

// An annual rate as a fraction.
export type DatedRate = { date: SessionDate; annualRate: DecimalString };

export type ExchangeRateStanding = {
  from: SessionDate;
  to: SessionDate;
  months: number;
  shareBelow: DecimalString;
  average: DecimalString;
  distance: DecimalString;
  verdict: ExchangeRateVerdict;
};

export type ExchangeRateBreakEven = { change: DecimalString; rate: DecimalString };

// `points`, `highest`, `lowest` and `average` are in reais of `indexMonth`, the money in which
// `rate` itself is today's real rate. `missing` says why `real` is null.
export type ExchangeRateValuation = {
  date: SessionDate | null;
  rate: DecimalString | null;
  real: null | {
    indexMonth: SessionDate;
    monthsBehind: number;
    points: MonthlyValue[];
    highest: MonthlyValue;
    lowest: MonthlyValue;
    all: ExchangeRateStanding;
    recent: ExchangeRateStanding | null;
  };
  missing: ExchangeRateValuationGap | null;
  interest: null | {
    domestic: DatedRate;
    foreign: DatedRate;
    foreignEffective: DecimalString;
    breakEven: { invested: ExchangeRateBreakEven; idle: ExchangeRateBreakEven };
  };
  thresholds: ExchangeRateValuationThresholds;
  notes: Note[];
  provenance: Provenance;
};

// One published reference rate, such as Bacen's PTAX: one figure a day, neither a candle nor a
// traded price (ADR-0101).
export type ExchangeRateObservation = { date: SessionDate; asOf: Instant; rate: DecimalString };

export type ExchangeRateReadingInput = { rates: ExchangeRateObservation[]; at: Instant };

export type ExchangeRateValuationInput = {
  rates: ExchangeRateObservation[];
  // Bacen gives the index no publication instant, so `at` cannot cut it: a reader looking at the
  // past must cut the series itself.
  realIndex: MonthlyValue[];
  // `foreign` is quoted simple over 360 days, as the EFFR is; `domestic` is effective.
  interest: { domestic: DatedRate; foreign: DatedRate } | null;
  at: Instant;
};

export type RebalanceAsset = {
  ticker: Ticker;
  // An integer share count, not money; zero is allowed, so not a Quantity.
  held: number;
  price: DecimalString;
  roundLot: Quantity;
  targetWeight: DecimalString;
};

export type RebalancePolicy = {
  band: DecimalString;
  minimumTrade: Centavos;
  mode: RebalanceMode;
  lots: LotRule;
};

export type ProposeRebalanceInput = {
  assets: RebalanceAsset[];
  cash: Centavos;
  cashWeight: DecimalString;
  policy: RebalancePolicy;
  costModel: CostModel;
};

export type CompanyFundamentalsInput = {
  view: MarketView;
  companies: CompanyListing[];
  statements: CompanyStatement[];
  shareCounts: ListedShareCount[];
  at: Instant;
};

export type RankCompaniesInput = { companies: CompanyFundamentals[]; spec: CompanyRankingSpec };

export type PriceForexOperationInput = {
  view: MarketView;
  at: Instant;
  account: ForexAccount;
  instrument: ForexInstrument;
  side: Side;
  size: ForexSize;
  entry?: DecimalString;
  stop?: DecimalString;
  target?: DecimalString;
};

export type MarkForexAccountInput = {
  view: MarketView;
  at: Instant;
  account: ForexAccount;
  cash: MinorUnits;
  operations: ForexOperation[];
};

export type FillAtInput = {
  costModel: CostModel;
  assetClass: "stock" | "option";
  side: Side;
  reference: DecimalString;
  quantity: Quantity;
  // True for a fill the engine prices from a reference (ADR-0013 "Fills": an option's reference
  // slipped by `optionSlippageRate` against the side); false for a price someone actually paid.
  slippage: boolean;
};

export type FillAt = { price: DecimalString; costs: Centavos };

export interface Engine {
  capabilities(): Capabilities;
  dataWindow(input: DataWindowInput): DataWindow;
  forexCalendar(input: ForexCalendarInput): Result<ForexCalendar>;
  indicators(input: IndicatorsInput): Promise<Result<IndicatorSeries>>;
  priceOperation(input: PriceOperationInput): Promise<Result<OperationPricing>>;
  evaluateStrategy(input: EvaluateStrategyInput): Promise<Result<Evaluation>>;
  runBacktest(input: RunBacktestInput): Promise<Result<BacktestProgress>>;
  markToMarket(input: MarkToMarketInput): Promise<Result<PortfolioValuation>>;
  proposeSettlement(input: ProposeSettlementInput): Promise<Result<SettlementProposal>>;
  score(input: ScoreInput): Promise<Result<Score>>;
  impliedVolatilityIndex(
    input: ImpliedVolatilityIndexInput,
  ): Promise<Result<ImpliedVolatilityIndex>>;
  assetReading(input: AssetReadingInput): Promise<Result<AssetReading>>;
  chartReadings(input: ChartReadingsInput): Promise<Result<ChartReadings>>;
  chartReadingOutcomes(input: ChartReadingOutcomesInput): Promise<Result<ChartReadingOutcomes>>;
  expectedRange(input: ExpectedRangeInput): Promise<Result<ExpectedRange>>;
  relativeStrength(input: RelativeStrengthInput): Promise<Result<RelativeStrength>>;
  proposeRebalance(input: ProposeRebalanceInput): Promise<Result<RebalanceProposal>>;
  priceForexOperation(input: PriceForexOperationInput): Promise<Result<ForexOperationPricing>>;
  markForexAccount(input: MarkForexAccountInput): Promise<Result<ForexAccountValuation>>;
  runForexBacktest(input: RunForexBacktestInput): Promise<Result<ForexBacktestRun>>;
  companyFundamentals(input: CompanyFundamentalsInput): Promise<Result<CompanyFundamentalsReading>>;
  rankCompanies(input: RankCompaniesInput): Promise<Result<CompanyRanking>>;
  exchangeRateReading(input: ExchangeRateReadingInput): Promise<Result<ExchangeRateReading>>;
  exchangeRateValuation(input: ExchangeRateValuationInput): Promise<Result<ExchangeRateValuation>>;
  fillAt(input: FillAtInput): FillAt;
}
