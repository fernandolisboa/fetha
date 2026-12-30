---
status: accepted
date: 2026-09-09
---

# The engine public interface: seventeen methods over one market view, frozen

## Context

ADR-0006 made `packages/engine` a pure package whose public interface would be designed
deliberately and frozen by a later ADR. Three candidate designs were written in
`docs/design/engine-interface/` (A minimal, B flexible, C common-caller) and compared into a
hybrid on the base of C, chosen by the owner on 2026-09-09. ADR-0006 said "designed twice"; this
ADR revises that to "three candidates compared into a hybrid". This ADR freezes the interface.
Everything outside the package (`apps/web`, the AI layer, tests of other modules) depends on the
types below and nothing else; the implementation behind them is private and arrives in Phase 5
tickets.

## Decision

The engine exposes one `Engine` interface with exactly ten methods (fifteen since the `assetReading`,
ADR-0088 and ADR-0089 addenda below, seventeen since the `companyFundamentals` and `rankCompanies`
addendum, eighteen since the `proposeRebalance` one, nineteen since the `fillAt` one,
twenty-one since the `chartReadings` and `chartReadingOutcomes` one, twenty-two since the
`exchangeRateReading` one, twenty-three since the `expectedRange` one, twenty-four since the
`relativeStrength` one, twenty-five since the `exchangeRateValuation` one), one constant
(`ENGINE_VERSION`), one `as const` array per closed vocabulary it declares (`noteCodes`,
`engineErrorCodes`, `settlementOutcomes`, ...) and the types they use. Every input and every
artifact is plain JSON: decimals travel as `DecimalString`, money as integer `Centavos` (BRL,
ADR-0001), quantities as integer `Quantity` (positive, for legs and fills) or `SignedQuantity`
(non-zero, for net positions), a stated confidence as `Confidence` (a `DecimalString` in
`[0, 1]`), dates as ISO `SessionDate`, times as ISO-8601 UTC `Instant`. The numeric scalars are
branded by their Zod schemas, so a plain `string` or `number` does not type-check where a
validated scalar is expected; dates, instants and tickers are plain strings. No `decimal.js`
instance, class, `Date` or `bigint` crosses the seam. `Instant` is canonical millisecond-precision
UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`, `packages/contracts`' `z.iso.datetime({ precision: 3, offset:
false })`); every comparison and every deduplication key inside the engine that identifies a row
by its instant uses `internal/instant.ts#instantMs` (or `compareInstants`, built on it), not
string equality, so two canonical representations of the same instant are never treated as
distinct rows. Closed vocabularies (`Timeframe`,
`IndicatorSpec`, `StrikeSelection`, `ExpirySelection`, `SizingRule`, `ExitRule`,
`AdjustmentRule`, `CostModel`, `RiskProfile`, `Structure`, `LegTemplate`, `Condition`,
`StrategyDefinition`, `ThesisClaim`) are Zod schemas in `packages/contracts`; the engine imports
their derived types only (`import type`, enforced by lint), so `contracts` owns the vocabulary and
the engine stays pure. The engine declares every other type.

Shape (from C): named async methods returning `Promise<Result<T>>`, one `MarketView` input type for
every computation, the engine sorts and truncates the view itself, per-item failures are `null`
plus `notes` rather than a whole-call error, `Provenance` and `notes` on every artifact.
Visibility (from B): every data row carries `asOf` and the single rule is `row.asOf <= at`;
`capabilities()` reports the implemented `kind`s; the backtest checkpoint is tied to a
`configDigest`; `dataWindow()` tells `market-data` what to load. Composition (from A):
`priceOperation` accepts concrete legs or a selection so "instantiate and price" is one call;
`evaluateStrategy` takes a batch of instruments with optional `since` for catch-up; provenance
carries a truncation report.

### The frozen interface

The following is `packages/engine/src/api.ts` verbatim. Code and this ADR must match; when they
disagree, the code is a bug (or this ADR has been superseded).

```ts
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
```

### Semantics

#### Visibility

- A row is visible to a computation at instant `t` iff `row.asOf <= t`. `asOf` is the candle
  close for candles, the ex-date session open for corporate-action factors, the session close
  for daily option prices, the publication time for macro points, the quote timestamp for quotes,
  the listing time for option series, the publication time for dividend yields and
  implied-volatility index points. The calendar is the only collection exempt (a published
  schedule).
- Every method has one **truncation instant** for the whole call: `at` when the input carries
  one; the horizon session close for `score`; the operation's `expiry` session close for
  `proposeSettlement`; the `period.to` session close for `runBacktest`. Rows later than it are dropped before any
  computation and counted in `provenance.truncated` with reason `after_at`; rows for instruments
  the call does not reference are counted with reason `unreferenced_instrument`.
- The rule also quantifies over every **evaluation instant** inside a call. `evaluateStrategy`
  with `since` evaluates at each candle close `c` in `(since, at]` on the view truncated at `c`,
  and the proposal it prices has `pricing.at = c`. `runBacktest` evaluates each session on the
  view truncated at that session's close and fills a signal from session D with session D+1 data
  only (ADR-0004); an intraday run evaluates at each candle close of the strategy's timeframe and
  fills at the next candle of that timeframe (ADR-0011, sharpened under "Fills" below). `score`
  never reads a row later than the horizon close, `proposeSettlement` never reads one later than
  the expiry close, whatever the view contains. Rows dropped by an inner instant are simply
  invisible to that evaluation; they are not reported.

#### Candles and corporate actions

- The view carries **nominal candles only**, plus `corporateActions`: one factor per instrument
  and ex-date, `asOf` = the ex-date session open, `factor` = the multiplier that makes prices
  before the ex-date comparable with prices after it. The factor becomes visible at the open, not
  the close, so every evaluation inside the ex-date session (intraday candles included) reads the
  same adjusted series as the session close does; the ex-date candle itself is never adjusted
  (`exDate > s` fails for it). The engine derives the **adjusted series
  at each evaluation instant `c`**: a nominal candle of session `s` has `open`, `high`, `low`
  and `close` multiplied by the product of that ticker's factors with `exDate > s` and
  `asOf <= c`; `tradedQuantity` is divided by that same product and rounded half up to the
  nearest integer, per the glossary's corporate-action factor applying "to earlier prices and
  quantities": a 2-for-1 split (factor `0.5`) halves the adjusted price and doubles the adjusted
  share count of every session before the ex-date, so the traded financial value (price times
  quantity) stays comparable across the event, up to the integer rounding of the share count. A
  factor ingested later therefore never rewrites an artifact computed at an earlier instant (I1).
  This amends ADR-0004 on one point: the ingestion layer records and versions factors
  (`dataVersion`), the engine applies them.
- Indicators, conditions and `iv_rank` read the adjusted series; strikes, option prices, fills,
  settlement and thesis claims read nominal. `IndicatorsInput.form` defaults to `adjusted`;
  `IndicatorSeries.candles` are the candles in the requested form.
- `tradedQuantity` is the integer count of shares or contracts traded in the candle or session;
  the DSL price field of the same name reads it. `OptionDayPrice.tradedQuantity` and `trades` have
  no adjusted form: option series are exchange-adjusted instead of engine-adjusted (Q51,
  `splitFactor`, see below; superseded by #69 part 2, 0.8.0 addendum — B3's own series epoch is
  not always visible in time, so the engine now derives a strike itself when it isn't). A candle's
  financial volume
  in reais is not a stored field (only `tradedQuantity` is), so there is nothing to leave
  unscaled: were a financial-volume field added later, it would stay nominal, since price times
  quantity is already invariant under the split and scaling it again would double-count the
  factor.

#### Rates, time and greeks (ADR-0002 conventions)

- **Risk-free rate**: the latest visible `cdi` macro point. Its `annualRate` is the CDI annual
  rate compounded over 252 business days, so the model's continuous rate is
  `r = ln(1 + cdi)` and the per-session simple rate used by metrics is
  `(1 + cdi)^(1/252) - 1`. `OperationPricing.riskFreeRate` reports `r`.
- **Dividend yield**: the latest visible `annualYield` for the underlying, an annual simple
  yield, converted to the model's continuous yield `q = ln(1 + annualYield)`; zero with note
  `dividend_yield_defaulted` when none is visible. `OperationPricing.dividendYield` reports `q`.
- **Time to expiry** in years is `(n + (1 - f)) / 252`, where `n` is the number of sessions
  strictly after the session containing `at` up to and including the expiry session and `f` is
  the fraction of that session elapsed at `at` (`(at - open) / (close - open)` clamped to
  `[0, 1]`). At a session close `f = 1`, so a daily evaluation uses `n / 252`; at the expiry
  session close it is zero.
- **Greeks** per leg: `delta` per 1.00 of underlying, `gamma` per 1.00 of underlying squared,
  `theta` per session (annual theta / 252, negative when the leg loses value with time; the
  same 252-session clock as time to expiry, so theta times sessions elapsed is the model's decay
  over that span; a per-calendar-day figure on screen is a UI conversion, never an engine output
  and never used in attribution),
  `vega` per 1 volatility point (0.01), `rho` per 1.00 of rate. Aggregate greeks (operation and
  portfolio) are signed sums, `sum(sign * quantity * greek)` with `sign = +1` for `buy` and `-1`
  for `sell`; a stock leg contributes `delta = sign * quantity` and zero elsewhere.
- **Volatility source** behind every `fairValue`, reported in `LegValuation.volatilitySource`:
  `given` when the caller supplied `LegInput.volatility` (what-if pricing; `impliedVolatility` is
  still solved from the market price when there is one); `own_implied` when the leg has a market
  price at `at` and the volatility is solved from it; `last_trade_implied` when the leg is
  `stale` and the volatility solved from its last trade is repriced at `at` (ADR-0014 Q42);
  `closing_iv_index` for `fair_value` fills in intraday backtests (ADR-0011 as amended by
  ADR-0014), read as the latest implied-volatility index point visible at the fill instant,
  which is the previous session's close for an intraday fill. `null` when there is no `fairValue`.

#### Operations, positions and strategy versions

- **`Operation.expiry`** is the one expiry every option leg of the operation shares (ADR-0014
  Q43), `null` exactly when the operation has no option legs. The engine checks it wherever an
  `Operation` comes in (`evaluateStrategy`, `markToMarket`, `proposeSettlement`, `score`): an
  option leg whose series in the view expires on another session, an option leg on an operation
  with `expiry: null`, or a stock-only operation with an expiry is `invalid_input` with the leg's
  path.
- **`Position.quantity`** is a `SignedQuantity`: positive for a net long, negative for a net short
  (a written option or a short stock position). `averageCost` is the average price of the fills
  that opened the net position, unsigned. A position valuation multiplies price by the signed
  quantity, so a short position has a negative `value` and gains when the price falls. A closed
  position is not a position: the caller omits it, and zero is unrepresentable in the type.
- **`StrategyVersion` coherence.** The definition and the structure must describe the same thing:
  `definition.structureId !== structure.id` is `invalid_input` (path `definition.structureId`).
  When the structure has no option legs, a definition with `strikes`, an `expiry`, a
  `days_before_expiry` exit or a `roll` adjustment is `invalid_input`; when it has option legs, a
  definition without `expiry` is `invalid_input` and `strikes.length` must equal the number of
  distinct strike ranks. The schema cannot see the structure, so these checks must run wherever a
  `StrategyDefinition` meets a `Structure` before the engine ever sees them — the strategy editor,
  at save time, needs to reject an incoherent definition without a round trip through the engine.
  Since the engine may import `@fetha/contracts` as types only (no runtime call across that
  boundary) and `@fetha/contracts` cannot depend on the engine, the rule set exists as two
  independent implementations: the engine's own `validateCoherence`
  (`packages/engine/src/internal/evaluate-strategy.ts`) and `checkStrategyCoherence`
  (`packages/contracts/src/strategy-coherence.ts`), the latter used by `apps/web` at the action
  edge. A conformance test
  (`apps/web/src/modules/strategies/coherence-conformance.test.ts`) runs both implementations
  over the same fixture matrix — every rule, one passing and one failing case — through the
  engine's public `evaluateStrategy` and the contracts function respectively, and fails the day
  they drift. Any change to this rule set must edit both files and add a fixture to that matrix.

#### `priceOperation`

- With `LegInput[]`, each leg is priced as given. With a `LegSelection`, `strikes[i]` resolves
  strike rank `i + 1` of the structure's option legs; `strikes.length` must equal the number of
  distinct ranks, else `invalid_input`. `delta.target` is an absolute delta in `(0, 1)`
  (schema) matched to the listed strike whose `|delta|` at `at` is nearest; `moneyness.percent`
  is relative to spot, positive above and negative below (`spot * (1 + percent)`, then the
  nearest listed strike); `nearest.price` picks the listed strike nearest to the price. Resolved
  strikes must be strictly ascending in rank order, and legs that share a rank share a strike
  (a straddle). When two distinct ranks resolve to the same strike the selection is degenerate:
  `degenerate_strikes` with the resolved strikes. No listed series for a rank is
  `no_series_matches`.
- Expiry: the `business_days` window `[min, max]` counts sessions strictly after the session of
  `at`; the earliest listed expiry inside the window is chosen; `min >= 1` (schema) so a
  same-session expiry is never selected. `expiry` is required whenever the strategy selects
  strikes (schema); the engine additionally rejects a structure with option legs and no expiry
  as `invalid_input` (see "Operations, positions and strategy versions").
- Quantity: a `Quantity` is structure units, each leg's quantity is `ratio * units`; a
  `SizingRule` needs `riskProfile.declaredCapital`, else `unsizeable` (`no_declared_capital`);
  `fixed_risk` with an unbounded max loss is `unsizeable` (`unbounded_max_loss`). Without a
  `riskProfile` pricing proceeds with note `no_risk_profile` and empty `limitBreaches` (ADR-0014
  Q44); `openOperationCount` feeds the `maxOpenOperations` limit.
- Prices: `priceSource` is `given`, else `mid` when bid and ask are visible, else `last`, else
  `close`, else `average` (note `iv_from_average_price`). A leg with no visible price is `null`
  with note `no_market_price` and is priced at fair value only when a volatility source exists.

#### Indicators

Reference formulas, on the adjusted close unless stated:

- `sma`: arithmetic mean of the last `length` closes.
- `ema`: `k = 2 / (length + 1)`, seeded with the SMA of the first `length` candles.
- `rsi` per Wilder: the first average gain and loss are simple means over `length` changes, then
  Wilder smoothing `avg = (prev * (length - 1) + current) / length`;
  `RSI = 100 - 100 / (1 + avgGain / avgLoss)`, 100 when `avgLoss = 0` and `avgGain > 0`, `null`
  when both averages are zero (a flat window has no momentum to rank).
- `atr`: Wilder-smoothed true range, `TR = max(high - low, |high - prevClose|, |low - prevClose|)`,
  the first ATR being the simple mean of the first `length` true ranges.
- `iv_rank`: a 0-100 percentile rank of the underlying's implied-volatility index,
  `100 * below / (lookbackSessions - 1)`, where `below` counts the points strictly below the
  current one in the window of the `lookbackSessions` most recent visible index points (current
  included). ADR-0008's `iv_rank > 50` reads on this scale.

Every indicator is `null` until it has enough candles or points. `iv_rank` on an intraday
timeframe aligns each candle to the latest implied-volatility index point with
`point.asOf <= candle.asOf`, never a point published at that same session's close but after the
candle formed; the alignment compares instants (`internal/align-by-instant.ts`), never session
dates, so a same-session closing point cannot leak into an earlier intraday reading.

`dataWindow` requests a warm-up of `3 * length` candles for the recursive indicators (`ema`,
`rsi`, `atr`), instead of the mathematical minimum (`length` for `ema`, `length + 1` for `rsi`
and `atr`), so a live evaluation and a backtest seeded from the same `from` reconcile: the
mathematical minimum seeds correctly but a live evaluation replaying only that many candles has
not converged to the same recursive average a backtest computes from a longer history, and the
gap compounds through Wilder smoothing. `sma` and `iv_rank` need no such warm-up: `sma` has no
memory across windows and `iv_rank`'s lookback is already a session count, not a candle count.

#### `evaluateStrategy`

Evaluates at every candle close of the strategy's timeframe in `(since, at]`, or once at the
latest close `<= at` when `since` is omitted. Every evaluation produces an `EvaluationRecord`;
only `entry`, `exit` and `adjust` outcomes also produce a `Signal`. `no_series_match`,
`degenerate_strikes`, `insufficient_data` and `unsizeable` are records, never signals (ADR-0014
Q45), with the failed selection or rule in `detail`. The engine does not mark late signals: it
has no clock; the caller compares `signal.at` with its own time (ADR-0010).

**Stock-only scope (#15), lifted by #23.** #15 implemented the structures whose legs are all
`stock`; #23 extends `evaluateStrategy` to structures with option legs by delegating strike/expiry
selection and pricing to `priceOperation` itself (see the #23 addendum below), so the sections
below apply to every structure unless a note says otherwise. Decisions #15 took to make the
stock-only subset concrete, still in force:

- **Condition truncation per evaluation instant.** Each evaluation instant `c` reads the adjusted
  candle and indicator values `indicators()` would return at `at = c` (candle close,
  corporate-action adjustment, indicator warm-up, all included), which is what makes I1 hold at
  every inner instant, including a corporate-action factor whose `asOf` falls inside a later
  instant's window but not an earlier one's. #15 computed them literally, one fresh series per
  instant; since #58 they come from series computed once per ticker and factor epoch (see the
  #58 addendum), with byte-identical results. `provenance.truncated`, by contrast, is computed once
  for the whole call at `at` (rows for instruments outside `instruments`, or with `asOf` after
  `at`); per-instant truncation is not reported, matching "rows dropped by an inner instant are
  simply invisible to that evaluation; they are not reported."
- **Missing instrument.** A `StrategyVersion` has no instrument of its own; the only way one can
  be "referenced but absent" is through `openOperations`. An operation whose `underlying` is not
  among `instruments` is `invalid_input` (path `openOperations[i].underlying`): the batch is what
  the engine computes candles and indicators for, so an operation outside it has nothing to
  evaluate against. An operation with a non-stock leg, or a stock-only operation carrying an
  `expiry`, is `invalid_input` for the same reason coherence rejects them on the definition side
  (paths `openOperations[i].legs` and `openOperations[i].expiry`); a stock leg whose own `ticker`
  differs from its operation's `underlying` is `invalid_input` the same way (path
  `openOperations[i].legs[j].ticker`). An instrument in `instruments` with no candle for the
  strategy's timeframe is not silently skipped: it gets exactly one `insufficient_data`
  `EvaluationRecord` at `at`, so the caller can tell "nothing to evaluate" from "the batch
  produced nothing." The same holds when the instrument has candles but none falls in
  `(since, at]`: that also gets one `insufficient_data` record at `at`, distinct in `detail` from
  the no-candles-at-all case. Every such record's `session` is resolved from `view.calendar` (the
  last session whose `open <= at`, the rule `dataWindow` already uses), not by slicing `at`'s own
  date; the fallback — slicing `at`'s own ISO date, a UTC slice rather than a B3-calendar one —
  triggers whenever the calendar does not cover `at`, whether because `view.calendar` is empty or
  because every session it does carry opens after `at`, not only when the view carries no calendar
  row at all.
- **Batch validation.** Duplicate tickers in `instruments`, duplicate `id`s in `openOperations`,
  and duplicate `(series, asOf)` rows in `macro` or `(underlying, asOf)` rows in `dividendYields`
  are `invalid_input`, checked once for the whole call — including when `instruments` is empty,
  so an inconsistent view is never silently accepted just because nothing was asked of it. The
  same pass rejects a non-positive candle price anywhere in `view.candles` and a non-positive
  corporate-action factor anywhere in `view.corporateActions` (true index in the path in both
  cases, including rows for tickers outside `instruments` — `buildCandleSeries` also checks both,
  but only over the per-ticker slice it is called with, so this batch-wide pass is what gives a
  correct index and unreferenced-ticker coverage) and a macro `annualRate` or dividend
  `annualYield` of `-1` or below, which would make `ln(1 + rate)` undefined downstream.
- **Entry gating.** At evaluation instant `c`, an open operation for the instrument participates
  only when `op.openedAt <= nominalCandle.session`; before that session the instrument is treated
  as having no open operation and entry gating applies normally (ADR-0014 Q47 states the
  no-pyramiding rule this gating implements). `Operation` carries no `closedAt`, so an operation
  closed inside `(since, at]` is never represented in `openOperations`: catch-up re-evaluates
  entry for every instant from the close onward as if the instrument were flat again, which is
  correct only when the caller pre-filters `openOperations` by `strategyVersionId` (an operation
  the caller closed under a different version, or intends to keep open regardless of what this
  version's entry condition says, must not be passed in). When an active operation exists, only
  that instrument's exit rules are evaluated and entry is skipped entirely for that instant. The
  `openOperationCount` a proposal's `maxOpenOperations` limit check is priced against is the same
  `op.openedAt <= nominalCandle.session` count, taken over the whole batch's `openOperations`
  (every instrument, not just the one being priced): an operation the batch will open later never
  counts toward an earlier instant's limit.
- **Sizing and risk for a stock leg.** A `SizingRule`'s "unit" is one structure unit (`ratio *
units` per leg, as in `priceOperation`); `fixed_fractional` budgets `fraction *
declaredCapital` and divides by the notional cost of one unit; `fixed_risk` budgets the same
  fraction against the unit's max loss, which is bounded (the entry price) for a `buy` leg and
  unbounded for a `sell` leg, so `fixed_risk` on a structure with any short stock leg is
  unsizeable. Fewer than one unit is unsizeable (`EvaluationOutcome`, not `EngineError`; the
  `detail` string is freeform since `EvaluationRecord` carries no structured reason).
- **Pricing a stock-only proposal.** A stock leg needs no strike or expiry selection, so
  `evaluateStrategy` still prices a stock-only proposal directly rather than through
  `priceOperation` (see the #23 addendum for the structures that do need it). `spot` and each
  leg's `price` are the
  nominal close (a real, tradable price; adjusted prices are a synthetic construct for indicator
  continuity only). Each leg's `greeks` are its per-unit sensitivity (`delta: "1.000000"`,
  everything else zero, per the "a stock leg contributes `delta = sign * quantity`" rule); the
  aggregate `greeks.delta` is `sum(sign * quantity)`. `maxLoss`/`maxGain` are positive magnitudes
  (so `normalizedPnl = pnl / maxLoss` keeps realized-loss sign correct elsewhere in the engine):
  a net-long combination has `maxGain: "unbounded"` and a bounded `maxLoss` at the payoff's value
  as the underlying goes to zero; a net-short combination is the mirror; a delta-neutral pair
  (`netSlope = 0`) is bounded both ways at that same zero-price payoff. `breakEvens` is exact
  (`[entryPrice]`) for a single leg and left empty for multi-leg stock structures, a v1
  simplification noted here rather than solved generically. `payoff` is three points
  (`spot * 0.8, 1, 1.2`), a minimal table; a fuller grid is deferred with the rest of payoff
  computation to its own ticket. Limit checks against `riskProfile` always run in warn mode
  (ADR-0014 Q49: `evaluateStrategy` has no `limits: LimitMode` the way `BacktestConfig` does);
  a breach is noted (`limit_breach_warned`) and the proposal still built, per ADR-0014 Q39's warn
  semantics, plus `maxPremiumBought` checked against the proposal's net premium when the structure
  is net debit (superseded by the #513 addendum: option legs only). The nested `OperationPricing.provenance.truncated` on a proposal is always `[]`:
  truncation is reported once at the evaluation's own `provenance.truncated`, not per proposal.
- **Exit rule evaluation.** `profit_target` and `stop_loss` are evaluated numerically against the
  operation's own legs and the current nominal close (never `unknown`, since prices are always
  present once a candle exists); `condition` reuses the same three-valued (`true`/`false`/
  `unknown`) tree evaluator as entry. Rules are tried in the order ADR-0014 Q48 fixes; further
  rules are not evaluated once one signals. Each numeric rule is checked against a base computed
  once per operation from its entry legs via `priceStockLegs` (ADR-0014 Q50): `profit_target`
  against `|netPremium|`, `stop_loss` against `maxLoss` when finite else `|netPremium|`; a zero
  base means the rule can never fire, and the evaluation record's `detail` says so. Before that
  comparison, the nominal close — not the entry price — is rebased onto the entry price's own
  scale, dividing by the product of the ticker's visible corporate-action factors with `exDate` in
  `(op.openedAt, nominalCandle.session]` (the same factors, and the same convention,
  `buildCandleSeries` uses to adjust a candle series, but applied in the opposite direction here).
  Per-leg pnl is `side × quantity × (close / f − entryPrice)` in centavos, with `side = +1` for a `buy` leg and `−1` for a `sell` leg: `quantity` and `entryPrice` are
  true money on the scale the operation was opened at and are never touched, so a position opened
  before a split is compared to the post-split close on the same scale instead of firing a stop or
  target on the split alone, and the money is right, not just the sign — scaling `entryPrice` by
  `f` instead (the earlier, incorrect approach) leaves the pnl off by a factor of `1/f`.
  `days_before_expiry` cannot appear on a stock-only definition
  (coherence rejects it), so the evaluator's exhaustive `switch` throws if it somehow does — a
  bug, not a runtime outcome. `EvaluationRecord.outcome` for an instant with an open operation is
  `signal` if any exit fired, `insufficient_data` if none fired but some `condition` rule was
  `unknown`, else `conditions_not_met`.
- **Capabilities.** Both `SizingRule` kinds (`fixed_fractional`, `fixed_risk`) are implemented in
  full; of the `ExitRule` kinds, `profit_target`, `stop_loss` and `condition` are implemented and
  `days_before_expiry` stays unsupported (it is meaningless without an expiry, which a stock-only
  structure's coherence check forbids). No `AdjustmentRule` kind is implemented: the only one,
  `roll`, needs option legs the same way.

#### `runBacktest`

- Advances from `resume.cursor` (or `period.from`) while data, `maxSessions` and the period
  allow, then returns `paused` with a checkpoint and `next`, the `DataWindow` the next call needs
  (`from` = the close of the first session the strategy's lookback reaches back to from the
  cursor, `to` = the `period.to` session close), or `complete`. The checkpoint `state` depends
  only on rows with `asOf <=` the cursor session's close; that is the truncation instant of the
  paused run (I7). A resumed call's `view.calendar` must be the same calendar the run started
  with (`market-data` builds it once from the shared reference data and hands it to every chunk);
  a resumed view missing a candle an open position's mark needs is `insufficient_data`, naming
  the underlying and session, not a thrown exception, and `resume.schema` must equal the
  checkpoint schema the engine currently produces, alongside `configDigest` and `engineVersion`,
  else `checkpoint_mismatch`.
- Sizing fractions and risk-profile limits apply to the run's current equity;
  `riskProfile.declaredCapital` is ignored inside a run. `config.sizing` overrides the strategy's
  sizing rule when present. Missed entries, warn mode and fill-time failures follow ADR-0014.
- **Fills.** In a daily run a signal evaluated at session D's close fills with session D+1
  data: stocks at the next session's open (`next_session_open`), options at the next session's
  average traded price (`next_session_average`). In an intraday run a signal at candle `k` of the
  strategy's timeframe fills at candle `k + 1` of that timeframe: stock at that candle's open
  (`next_candle_open`); options at model fair value on that candle's open spot with the latest
  implied-volatility index point visible at that instant (`fair_value`; ADR-0011 as amended by
  ADR-0014), plus slippage. `Fill.price` includes slippage: the option reference price times
  `(1 + optionSlippageRate)` for a buy and `(1 - optionSlippageRate)` for a sell, at scale 2.
  `Fill.costs` = B3 fee (`b3FeeRate` on the gross traded value) plus brokerage. A single
  `b3FeeRate` over every fill is the accepted v1 simplification of B3's per-instrument fee
  table.
- **Simulated operations.** A `SimulatedOperation` is `closed` (by an exit rule, by a roll into
  `toOperationId`, or by `period_end`) or `expired` (reached its `expiry`, with the per-leg
  `settlement`). The status is a discriminated union so an expired operation carries no
  `CloseReason` and a closed one no `settlement`; expiry is therefore a status, not a close
  reason. There is no `open` status: a complete run holds nothing. An operation still held at the
  `period.to` session close is closed there with `closeReason: { kind: "period_end" }` at the
  mark of that close (a stale mark per ADR-0014 Q42 when a series did not trade), with no
  slippage and no costs, since it is a valuation and not a trade; no fill is recorded and it is
  not a taxable event. Such an operation counts in `metrics.operations` but is excluded from
  `winRate` and `profitFactor`. A rolled operation is `closed` with reason `rolled` and
  the new operation records `rolledFrom`; there is no `adjusted` status in a run (the lifecycle
  status of a real operation belongs to `portfolio`, not to this seam). A missed entry is not an
  operation: nothing was filled, so it has no id, legs, entry prices or P&L, and it is recorded in
  `missedEntries` (ADR-0014 Q38), never in `operations`.
- **Settlement in a run.** At an operation's `expiry` the engine applies the settlement rule of
  `proposeSettlement` (ADR-0014 Q41) without asking: in-the-money legs are exercised or assigned
  at the strike, out-of-the-money legs expire worthless, stock legs are kept. The stock fills this
  produces carry `source: "settlement"`, price = strike, no slippage, and `costs` as any stock
  fill; they are listed in `run.fills` and, per leg, in `settlement[i].fills` (the same fills; an
  attribution view, never counted twice). Stock those fills create nets out inside the operation
  when the structure closes on itself (a vertical with both legs in the money, an assigned
  covered call against its stock leg). Residual stock that does not net out (a lone long call
  exercised leaves long stock, a lone long put exercised leaves short stock, a lone short put
  assigned leaves long stock, a lone short call assigned leaves short stock) is closed at the
  next session's open with `source: "next_session_open"`, attributed to the operation (its
  `operationId`, listed in `run.fills`, not in `settlement[i].fills`), and the operation's `pnl`
  is realized only then; `closedAt` stays the expiry session, since the status describes what
  ended the operation. A `kept` stock leg is closed the same way, so an `expired` operation is
  always fully realized. When the expiry session is `period.to` there is no next session and
  the residual is marked at that close under the `period_end` rule above, with the same
  exclusions from `winRate` and `profitFactor`.
- **Operation P&L** (`SimulatedOperation.pnl`) is realized: fills net of costs, slippage already
  inside the prices, before taxes (taxes are monthly and not attributable to one operation).
- **Taxes** (`MonthlyTax`, `month` as `YYYY-MM` of the closing fill's session). `stockSales` is
  the gross value of stock sells in the month; `stockGain` and `optionGain` are the net realized
  gains on stock and option closes. A month is exempt when
  `stockSales <= monthlyStockSalesExemption`; then `exemptGain = max(stockGain, 0)` and the stock
  result is dropped entirely (gains are exempt, losses do not offset option gains), otherwise
  `exemptGain = 0` and the whole `stockGain` is taxable. `netGain = taxableStockGain + optionGain`
  and `tax = max(netGain, 0) * incomeTaxRate`; no loss carry-forward (ADR-0004). An exercised or
  assigned option folds its premium into the stock price with no separate option gain: an
  assigned covered call is a stock sale at strike plus premium, an exercised long call a stock
  purchase at strike plus premium, an exercised long put a stock sale at strike minus premium, an
  assigned short put a purchase at strike minus premium. Tax for month M is deducted from cash on
  the last session of month M+1; tax not yet deducted at `period.to` is deducted on the final
  session.
- **Equity and metrics.** `EquityPoint.equity` is cash plus the mark of every open position at
  the session close; `drawdown = 1 - equity / runningPeak`, zero at a new peak, where
  `runningPeak` starts at `initialCapital` and is the largest equity seen so far (so a run that
  never rises above its initial capital reports the drawdown from that capital). Daily simple
  returns are `r_t = equity_t / equity_(t-1) - 1` (the first against `initialCapital`); the
  risk-free rate per session is `rf_t = (1 + cdi_t)^(1/252) - 1` from the CDI point visible at
  that close. Then `totalReturn = equity_last / initialCapital - 1`;
  `cagr = (equity_last / initialCapital)^(252 / sessions) - 1`;
  `sharpe = mean(r_t - rf_t) / sampleStdev(r_t - rf_t) * sqrt(252)`, `null` when the standard
  deviation is zero; `maxDrawdown` is the largest `drawdown`; `exposure` is the fraction of
  sessions with at least one operation held at the close. `winRate` and `profitFactor` are
  computed over the **settled operations**: those `expired`, plus those `closed` with a reason
  other than `period_end`; operations closed by `period_end` are excluded because their `pnl` is
  a mark, not a result. `winRate` is settled operations with `pnl > 0` over settled operations,
  `null` when none settled; `profitFactor` is gross wins over gross losses of settled
  operations, `null` when there are no losses; `fees` is the sum of
  `Fill.costs`, `taxes` the sum of `MonthlyTax.tax`, `slippage` the sum over option fills of
  `|price - reference| * quantity`, informational only (it is already inside `Fill.price`).
  `cagr` and `sharpe` are `null` with note `short_window_not_annualized` when the run has fewer
  than 126 sessions. `cagr` alone is `null` with note `non_positive_equity` when
  `equity_last <= 0` (the power has no real value); `sharpe` is unaffected by that case.
- **Walk-forward** (ADR-0014 Q37) cuts the period into consecutive windows of `windowSessions`
  sessions from `period.from` (the last may be shorter) and reports the metrics above per
  window, computed on that window's slice of the equity curve; an operation belongs to the
  window where it opened. There is no optimization and the windows are not out-of-sample; they
  show instability of one strategy version over time. ADR-0023 sharpens two details: a window's
  drawdown restarts from the window's own starting equity, and a month's tax counts in the one
  window holding that month's last session.
- `seed` is the only entropy; nothing in v1 consumes it, and it is part of the config so that
  any future consumer stays reproducible.

#### `markToMarket`, `proposeSettlement`, `score`, `impliedVolatilityIndex`, `dataWindow`

- **`markToMarket`**: `totals.equity = cash + sum of position values`, position values being
  price times signed quantity (a net short position has a negative value); operations are an
  attribution view over the same fills and never add to totals. A series with no trade that
  session is marked at its last trade with `stale` set and `fairValue` alongside (ADR-0014 Q42).
- **`proposeSettlement`** takes the expiry from `operation.expiry`; an operation with
  `expiry: null` has nothing to settle and is `invalid_input` (path `operation.expiry`). It
  exercises or assigns any option leg in the money at that expiry session's close by any amount
  (ADR-0014 Q41); stock legs are `kept`. The outcome is constrained by the leg: a stock leg is
  `kept` with `intrinsicValue: null`; a long option leg is `exercised` or `expired_worthless`; a
  short option leg is `assigned` or `expired_worthless`; option legs always report their
  `intrinsicValue` (zero when worthless). `fills` are the stock fills the outcome implies, at the
  strike: empty for `kept` and `expired_worthless`, one stock fill for `exercised` (buy for a
  call, sell for a put) and for `assigned` (sell for a call, buy for a put). The proposal never
  becomes a fill on its own; the user confirms or corrects (ADR-0014 Q41).
- **`score`** follows ADR-0005 as amended by ADR-0014. `confidence` is a `Confidence` scalar, so
  the `[0, 1]` range is the schema's, not the engine's, to check. The P&L part is a union that
  encodes the dependent nullability: without an `operation` (a strategy-version analysis, or a
  decision on no operation) `pnl`, `maxLoss` and `normalizedPnl` are all `null` together with
  note `no_operation`, `counterfactualPnl` is `null`, `realizedFills` must be empty, and the score
  is the thesis component only. With an `operation`: `pnl` is its P&L between `decidedAt` and the
  horizon session close from `realizedFills` plus marks; `maxLoss` is the operation's;
  `normalizedPnl` is `pnl / maxLoss`, and is `null` exactly when `maxLoss` is `"unbounded"`
  (note `unbounded_max_loss`), `0` (note `zero_max_loss`) or `null`; the first and last cases are
  the type's, the zero case is a rule the type cannot express. The thesis part is `{ claim: null }`
  without a claim (note `no_thesis_claim`), or the claim with `held` and
  `brier = (confidence - held)^2`, `held` as 1 or 0; `held` and `brier` exist only with a claim.
  `counterfactualPnl` is set for `do_not_enter` only, using `origin` to choose the exit rule.
- **`impliedVolatilityIndex`** (`atm_30d_variance_interpolated`): for each of the two listed
  expiries bracketing 30 calendar days from the session of `at` (`T1 <= T30 <= T2`, `T1 < T2`,
  all in the engine's years), the at-the-money volatility is the implied volatility of the call
  and the put with strike nearest the forward `F = spot * e^((r - q) * T)`, averaged when both
  are visible; the index is `sqrt((w * s1^2 * T1 + (1 - w) * s2^2 * T2) / T30)` with
  `w = (T2 - T30) / (T2 - T1)` (linear in total variance). `T30` is `(n + (1 - f)) / 252`, the
  same exact-tenor basis `resolveTimeToExpiryYears` gives every bracket (`n` whole sessions to
  the date 30 calendar days ahead plus the fraction `f` of the session of `at` already elapsed):
  a whole-session count here bracketed the same view differently at a session's open than at its
  close (PR #53 round 3 item 2). An expiry exactly at 30 days
  is used alone. `impliedVolatility` is `null` with note `iv_index_not_bracketed` when fewer
  than two expiries bracket 30 days or no ATM volatility can be solved. Ingestion persists the
  result so `iv_rank` reads it back from `MarketView.impliedVolatilityIndex`.
- **`dataWindow`** is synchronous and needs no view: from the strategy it derives lookback per
  timeframe, whether a chain, macro rates, corporate actions or the implied-volatility index are
  needed, and uses the calendar to turn candle counts into `from`. `to` is `at`. `candles`,
  `corporateActions`, `macro` and `dividendYields` are always requested, not gated by the
  indicators or the structure's legs: `evaluateStrategy` prices its own stock-only proposals with
  `priceStockLegs`, which reads `cdi` and the underlying's dividend yield regardless of whether
  the structure carries option legs. A structure with a leg whose `role` is not `stock`
  additionally requests `optionSeries` and `optionPrices` (the chain), regardless of what the
  entry/exit/adjustment conditions read.
  - **Anchor.** The lookback is computed from `since` when present, else from `at` (`since ??
at`); the anchor session is the last calendar session whose `open <= anchor`. This lets a
    caller ask for the window a batched `evaluateStrategy(since, at]` run needs, which is the
    window the earliest evaluation instant (`since`) needs, not the latest (`at`).
  - **Per-session candle count.** Every session contributes `floor((session.close - session.open)
/ timeframeMinutes)` of its own candles, minimum 1 — its own open/close, not the anchor
    session's, so a half-day (early close) session contributes fewer candles than a full one and
    the walk below never overcounts it. Each prior session (strictly before the anchor session) is
    assumed fully closed and contributes its own full count this way.
  - **Candles already closed in the anchor session.** `min(candlesPerSession(anchorSession),
max(0, floor((min(anchor, anchorSession.close) - anchorSession.open) / timeframeMinutes)))` —
    the candles of the anchor session that have already closed by the anchor instant, clamped to
    the anchor session's own candle count so an anchor hours after that session's close (or a
    half-day anchor session) never reports more closed candles than the session actually has; a
    forming candle never counts. For `D1`, the anchor session contributes one closed candle
    exactly when `session.close <= anchor`, zero when the anchor falls mid-session (a daily candle
    is not observable before its session closes).
  - **Warm-up multiplier.** The candle count requested per indicator is `length` for `sma`,
    `3 * length` for the recursive indicators (`ema`, `rsi`, `atr`; see "Indicators" above), 1 for
    `iv_rank` (its lookback is a session count, tracked separately). `dataWindow` walks sessions
    backward from the anchor, each contributing its per-session candle count (per the two rules
    above), until the running total covers the largest requested count across every indicator the
    strategy references.
  - **`iv_rank`'s lookback** is independent of the candle-count walk: the anchor session
    contributes an IV point only if it has closed by the anchor (`anchorSession.close <= anchor`,
    the same test used for the `D1` candle rule above); when it has, the walk reaches back
    `lookbackSessions - 1` further sessions from the anchor session; when it has not (the anchor
    falls mid-session, so the anchor session's own point is not yet visible), the walk reaches back
    `lookbackSessions` further sessions instead, so the window still contains `lookbackSessions`
    closed points. Either way it is a session count, not a candle count, and the two walks (candle
    and `iv_rank`) combine by taking whichever reaches further back.
  - **`from`** is the close of the session immediately preceding the earliest needed session, so
    every candle of that session has `asOf > from` (a candle's `asOf` is its close, always after
    its session's open); when the earliest needed session is the calendar's first session (no
    preceding session), `from` falls back to that session's `open`, which still satisfies `asOf >
from` for every candle in it.
  - **Calendar clamp.** `Math.max(0, ...)` on the earliest needed session index: a calendar
    shorter than the lookback yields a shorter window than requested, not a negative index or a
    thrown error; callers see `insufficient_data` from the computing method (`indicators`,
    `evaluateStrategy`, ...) when the window turns out too short to seed an indicator, not from
    `dataWindow` itself, which never fails. When no calendar session opens at or before the
    anchor but the calendar is non-empty (`since` reaches back before the calendar's first
    session), `from` falls back to that first session's `open`, not to `at`; `at` is the fallback
    only when the calendar is empty, since there is then no session to anchor to.

### Error union

`EngineError` is the complete list of whole-call failures: `invalid_input` (semantic, after Zod),
`unsupported` (a `kind` the contracts allow but the engine does not implement, when the call
cannot produce a result at all without it; see `capabilities()` and, for the one call that can
still produce a result while ignoring such a kind, the #377 addendum below), `missing_instrument`,
`insufficient_data` (naming the `DataWindow` that would suffice), `no_series_matches`,
`degenerate_strikes`, `unsizeable`, `checkpoint_mismatch`. Anything else that can go wrong is a
`null` field with a `Note` on the item or a `Note` on the artifact. A thrown exception from the
engine is a bug.

### Ordering constraints

Arrays in `MarketView` may arrive in any order; the engine sorts (I3). Duplicate keys (same
`date` for calendar sessions; same ticker, timeframe and `asOf` for candles; same ticker and
`exDate` for corporate-action factors;
same ticker and session for option prices; same series and `asOf` for macro points) are
`invalid_input` — the engine consumes macro points latest-visible-by-`asOf` only (`rates.ts`'s
`latestVisible`), never by `date`, so a `(series, asOf)` tie is what the check keys on, not a
`(series, date)` one. The caller (`market-data`'s `loadMarketView`) is expected to collapse such a
tie itself, in favour of the later `date`, before the view ever reaches this check: two
observations stamped the same `asOf` (a real occurrence — CDI at year end, or any series whose
publication schedule maps several dates onto one `asOf`) are not two independent points to the
engine, they are one observation recorded twice, and the more recent `date` is the more accurate
reading of it. A duplicate `(ticker, asOf)` in `optionSeries` is a narrower case: it is not
rejected, because a legitimate new row (a new strike epoch, a superseded expiry) always
advances `asOf`, so a true tie on `(ticker, asOf)` is data noise, not a signal the caller needs
surfaced; it resolves deterministically to the lower-strike row regardless of array order (PR
#53 round 4 item 4). `since < at`. `resume.configDigest` must equal the digest of `config` and
`resume.engineVersion` must equal `ENGINE_VERSION`, else `checkpoint_mismatch`; the caller
restarts the run from `config` (runs are immutable anyway). `calendar` must cover every session a
call touches, else `insufficient_data`. `MarketView.dataVersion` and `datasetNotes` are copied
into `provenance` unchanged (`null` and `[]` when absent).

A duplicated calendar date is walked twice by every session count (time to expiry, a lookback),
so every method that reads `view.calendar` rejects it as `invalid_input` at path `view.calendar`
(#40). `dataWindow` cannot fail, so it keeps one row per date instead: the earliest-opening row.
When two rows for the same date differ in hours, that row is not necessarily the one that yields
the widest window, so the window returned is only a refetch hint for a calendar the computing
methods reject anyway, not a guarantee tied to the deduplicated calendar's own window.

### Invariants

Each invariant is a property test in `packages/engine/src/invariants/`, written with `fast-check`
and landing with the first implementation ticket that makes it testable.

- **I1 Future-blind** (`i1-future-blind.property.test.ts`): for every method and every
  evaluation instant `c` inside it (the call's truncation instant, each close in `(since, at]`
  for `evaluateStrategy`, each session close for `runBacktest`, the horizon close for `score`,
  the expiry close for `proposeSettlement`), appending rows with `asOf > c` to the view never
  changes the artifact computed at `c`; rows later than the call's truncation instant appear in
  `provenance.truncated`. In particular, appending a corporate-action factor whose ex-date
  session opens after `c` never changes an artifact computed at `c`, and one whose ex-date
  session opens at or before `c` adjusts every candle before its ex-date at every evaluation
  instant inside that session alike.
- **I2 Chunk-invariance** (`i2-chunk-invariance.property.test.ts`): any sequence of `runBacktest`
  calls with any `maxSessions` values and their checkpoints yields a `BacktestRun` deep-equal to
  one uninterrupted call modulo `provenance.truncated`: the truncation report depends on the view
  slice each chunk receives, so the property test compares the runs with `truncated` stripped.
- **I3 Order-invariance** (`i3-order-invariance.property.test.ts`): any permutation of any
  `MarketView` array yields a deep-equal artifact.
- **I4 Determinism** (`i4-determinism.property.test.ts`): identical inputs yield deep-equal
  artifacts; the engine reads no clock, environment or `Math.random`; `seed` is the only entropy.
- **I5 Numeric discipline** (`i5-numeric-discipline.property.test.ts`): every `Centavos`,
  `Quantity`, `SignedQuantity` and `tradedQuantity` in an artifact is an integer, `Quantity`
  positive and `SignedQuantity` non-zero; every `DecimalString` is
  canonical at ADR-0001 scales (prices 2, greeks, volatilities and ratios 6, probabilities 4
  per the ADR-0082 addendum below; forex prices, pips, lots and leverage at the ADR-0088
  section 3 scales, with every `MinorUnits` an integer, per the ADR-0088 addendum below);
  `JSON.parse(JSON.stringify(x))` is the identity on every artifact.
- **I6 Provenance** (`i6-provenance.test.ts`): every artifact carries `provenance.engineVersion`
  equal to `ENGINE_VERSION`, the pricing model, the truncation report, the view's `dataVersion`
  and `datasetNotes`, and a `Note` for each approximation applied (`european_pricing` per
  ADR-0002, `intraday_option_fill_at_fair_value` and `short_window_not_annualized` per ADR-0011).
- **I7 Prefix-consistency** (`i7-prefix-consistency.property.test.ts`): a run over `[from, D]`
  and a run over `[from, to]` with `to > D` produce identical fills and equity curve up to and
  including session D, and identical operations except those still held at D's close: the
  shorter run closes them with reason `period_end` at that close's mark (no fill, no cost, so
  equity at D agrees modulo the period-end tax sweep), the longer run carries them on. `D` being
  the shorter run's own `period.to` finalizes and deducts that month's tax there even when the
  month is not yet over, which the longer run only does at the month's real last session — the
  two only disagree on `equity`/`cash` at `D` when that month already has a non-zero stock gain
  or sale by `D`, and only by exactly that tax. A checkpoint paused at cursor D carries no
  information from rows with `asOf` later than D's close.

An eighth test, `capabilities.conformance.test.ts`, asserts that every `kind` reported by
`capabilities()` is a member of the matching `contracts` enum and that every member of those
enums is either reported or explicitly listed as unsupported.

### Change policy

Additive changes are allowed without a new ADR: new optional input fields, new fields on
artifacts, new `NoteCode`, `EvaluationOutcome`, `EvaluationReason` and `MissedEntryReason`
members, new `kind`s in a contracts vocabulary (schema, engine code, capabilities and tests
together). Every closed union the engine declares has an `as const` array beside it, and
`api.test.ts` asserts that each array enumerates its union exactly, so adding a member means
adding it to the type, the array and the test in one change; the arrays are what `capabilities()`,
the UI and the AI prompts iterate over. Renames, removals, signature changes, new or removed
methods, changes to the visibility rule or to the meaning of an existing field require a
superseding ADR. In practice `ENGINE_VERSION` does not bump on every additive change: #16, #21,
#25, #59 and #80 all added fields to a frozen type and left it unchanged, while #23 bumped it
(`"0.1.0"` to `"0.2.0"`) because it changed the shape of a checkpointed or persisted artifact
(`SimulatedOperation` gained `residualSettledBy`, a field on the checkpointed backtest state),
not merely because it was additive. The rule the repo actually follows: a bump tracks a
checkpoint- or persistence-breaking shape change, never additivity by itself; checkpoints are
valid only for the version that produced them. "Persistence-breaking" is judged on what remains
on disk after the change's own migration has run, not on the raw diff: #73 renamed a field of a
`contracts` type the frozen block imports (`CostModel.brokerage.optionPerContract` to
`optionPerOrder`), a non-additive change recorded as an addendum below rather than as a
superseding ADR because the frozen block's text is byte-identical and every persisted copy of
the old shape is rewritten in place by the same PR, so no reader under `"0.2.0"` ever meets it.

The `money` module exports (`Money`, `add`, `subtract`, `formatBRL`, `NonIntegerAmountError`) were
legacy and outside this interface, existing only because the `apps/web` placeholder page rendered
`formatBRL`. Issue #8 removed them from `packages/engine`; `apps/web` now formats currency with its
own pt-BR formatter (`apps/web/src/lib/format/brl.ts`), and nothing outside this package may import
money helpers from `@fetha/engine`. Issue #14 landed the first computation (`capabilities()`,
`dataWindow()` and `indicators()`, with SMA, EMA, Wilder RSI, Wilder ATR and `iv_rank`), so the
coverage gate is live from that ticket on, not vacuous.

### #21 addendum: `priceOperation`, `impliedVolatilityIndex` and the option-pricing seam

Issue #21 implements `priceOperation` in full (concrete legs and `LegSelection`, strike and
expiry selection, sizing) and `impliedVolatilityIndex`, landing the option-pricing seam this ADR
describes above ("Rates, time and greeks", "`priceOperation`", "Indicators", "`markToMarket`, ...
`impliedVolatilityIndex`"). Review round 1 (PR #53) surfaced gaps the sections above left
implicit or wrong; this addendum records what shipped and the rules that came out of the fix.

- **BSM/IV on doubles at the `black-scholes.ts` seam.** ADR-0001 fixes decimal arithmetic for
  prices, greeks and money everywhere the engine's public types are concerned; it does not reach
  into a pricing model's internal numerics. `black-scholes.ts` and `implied-volatility.ts` compute
  entirely in `number` (decimal.js has no closed-form normal CDF/PDF, and Abramowitz & Stegun
  7.1.26 on doubles is far below the 6-decimal-place scale a `DecimalString` reports at), and
  convert to `Decimal` only at `option-pricing.ts`'s `priceOptionLeg`, the one seam between this
  model and the rest of the engine. That seam now guards non-finite output as a last line (a
  non-positive spot/strike is rejected earlier, at `invalid_input`, so this is defense in depth,
  not the primary check) rather than let `toDecimalString`'s finiteness invariant throw out of
  `priceOperation`.
- **Selection tie-breaks are deterministic.** Nearest-strike and nearest-|delta| selection (both
  `nearest` and `delta` `StrikeSelection` kinds) break an exact tie by the lower strike, then the
  lexicographically earlier ticker, never by which candidate a `MarketView` array happens to list
  first: `MarketView.optionSeries`/`optionPrices` order is not meaningful (I3), so a caller that
  reshuffles rows before calling must resolve the same operation. Nearest-|delta| selection also
  now prices every candidate through the same mid/last/close/average ladder pricing itself uses
  (`resolve-market-price.ts`, shared by `price-operation.ts` and `resolve-leg-selection.ts`)
  instead of a `.find` over `optionPrices` alone, so a selection and its own pricing a moment
  later never disagree over which price was "current." On a shared strike rank (a straddle),
  the two rights disagree exactly at asymmetric delta targets; the governing delta is the
  first right the structure declares at that rank, never a best-of-both or an average, since
  both legs must land on one strike.
- **Time-to-expiry failure is not silently `t = 0`.** A concrete option leg whose listed expiry
  precedes the session of `at` is `invalid_input` (path `legs.expiry`); one the calendar does not
  cover (neither `at` nor the expiry date has a session) is `insufficient_data` for `candles`.
  `resolveLegSelection`'s own time-to-expiry lookup for the strike it already chose cannot fail by
  construction (the chosen expiry already passed the `business_days` window check against the
  calendar), so its former silent-zero fallback is an `invariant` now, not a code path a test can
  reach with well-formed data.
- **Concrete legs are validated as one operation.** `resolveLegSelection` builds a
  consistent set of legs by construction; a caller-supplied `LegInput[]` does not. Every
  stock leg must share the underlying inferred for the operation (the first stock leg's
  ticker, or the first option leg's listed underlying); every option leg must share one
  listed expiry — both `invalid_input` (path `legs`). A leg with no listed series is still
  `missing_instrument`, reported by its own valuation, not by this check.
- **Sizing: `zero_units` and the non-debit divisor.** `UnsizeableReason` gains `zero_units`
  (additive, `api.ts` and the frozen block above updated together): a `SizingRule` that would
  otherwise size to fewer than one unit is unsizeable, per "Quantity" above ("fewer than one
  unit is unsizeable") — it is never clamped up to one unit, the bug round 1 found. A
  `fixed_fractional` quantity on a non-debit structure (`netPremium >= 0` — premium received, or
  exactly zero as in a zero-cost risk reversal) sizes against the structure's bounded max loss,
  not the premium received or paid, which understates the capital actually at risk. A net-debit
  structure still sizes on the premium paid; when it carries a short leg its max loss can exceed
  that premium, and today the risk-limit check is what catches it ([issue #131](https://github.com/fernandolisboa/fetha/issues/131): size net-debit
  structures on bounded max loss too). An unbounded max loss on a non-debit `fixed_fractional`
  structure is `unsizeable`
  (`unbounded_max_loss`), the same reading `fixed_risk` already gave a naked short option.
  `zero_units` conflated two distinct reasons — a genuinely zero max loss or premium, and a
  positive per-unit cost the declared capital and fraction cannot afford one unit of — so
  `UnsizeableReason` gains `unaffordable_budget` (additive, `api.ts` and the frozen block above
  updated together): `unitsFromPerUnit` (`price-operation.ts`) keeps `zero_units` only for
  `perUnit.lte(0)` and reports `unaffordable_budget` when a positive per-unit cost floors to
  fewer than one unit; `sizeStockEntry`'s own `StockSizingReason` (`sizing.ts`) carries the same
  split so a stock entry and an option entry report the same distinction for the same situation
  ([issue #59](https://github.com/fernandolisboa/fetha/issues/59)).
- **Spot precedence matches leg precedence.** The underlying's own spot and a leg's own price
  both resolve `mid` (bid/ask average) before `last`, `last` before a day's `close`, `close`
  before `average` — one ladder, not two, so a leg that happens to be the underlying itself prices
  the same way whether it is read as "the spot" or "a leg."
- **`risk_free_rate_defaulted`.** A visible `cdi` point's absence is now a note (additive
  `NoteCode`, `api.ts` and the frozen block updated together) alongside the existing
  `dividend_yield_defaulted`, so a caller can tell the continuous rate was assumed zero rather
  than read from `MarketView.macro`. An `annualRate`/`annualYield` at or below -1 (which would
  make the continuous-rate conversion's `ln()` throw) is `invalid_input` before conversion.
- **`iv_not_converged` also covers a spuriously "matched" price.** A price within
  `PRICE_TOLERANCE` (1e-8) of the model's price at some sigma is not, on its own, evidence
  that sigma is pinned by the price: deep in/out of the money near expiry, price is
  near-flat across almost the whole `[1e-4, 5]` sigma domain, so bisection can satisfy the
  tolerance inside a bracket that never meaningfully narrowed. `solveImpliedVolatilityRaw`
  now also requires, at the accepted sigma: local vega ≥ 1e-3 (raw, pre-scaling), and the
  price spanned by the accepted bracket's own endpoints (`|price(high) - price(low)|`) ≥
  1e-4. Both thresholds sit two orders of magnitude below well-conditioned fixtures
  (vega ~5-10, bracket price width ~0.8-1.5) and two above the near-intrinsic case the
  fix's test uses (vega <1e-3, bracket price width <1e-4).
- **`impliedVolatilityIndex` is implemented**, per "`markToMarket`, ..., `impliedVolatilityIndex`,
  `dataWindow`" above: `atm_30d_variance_interpolated`, bracketing the 30-calendar-day point
  between the two nearest listed expiries (or using one that lands on it exactly) and
  interpolating linearly in total variance. `markToMarket` and `proposeSettlement` are still
  unimplemented, but no longer misreport `"pricingModels"` as the reason (BSM is implemented, by
  `priceOperation` and now `impliedVolatilityIndex`); they report `"adjustmentRules"` instead
  (`capabilities().adjustmentRules` is genuinely empty), with `unsupportedAdjustmentRuleKinds[0]`
  as the `kind`, the same pattern `score()` already used for `thesisClaims`.
- **A sizing preview values legs, not a whole operation.** `resolveSizingUnits` used to call
  the same `priceConcreteLegs` a real pricing pass calls, built a full `OperationPricing`
  around it with an empty, fabricated `Provenance`, and — because `priceConcreteLegs`
  resolved the risk-free rate and dividend yield itself — resolved both a second and (once
  more, for the final pricing pass) a third time in one `priceOperation` call over a
  `LegSelection`. `valueLegs` now does exactly the per-leg valuation, notes and net premium
  a preview or a full pricing pass shares; `resolveOperationRates` resolves the rate and
  yield once per call and both `priceSelection` and the concrete-legs path thread the
  result through `resolveSizingUnits` and `priceConcreteLegs` rather than re-resolving.
- **Scope stopped at `priceOperation` until #23.** Strike and expiry selection landed here first;
  `evaluateStrategy` refused any structure with a non-`stock` leg with `unsupported`
  (`strikeSelections`) until #23 lifted that refusal by delegating to this same seam (see the #23
  addendum).
- **`priceStockLegs` (#54) is now an adapter over `priceLegsAtSpot`** — see the #54 addendum
  after the #58 addendum below.

### #16 addendum: `runBacktest` for stock-only strategies (extended by #23)

Issue #16 implements `runBacktest` for the same stock-only subset #15 implements in
`evaluateStrategy`, and reuses `evaluateStrategy` itself as the sole source of entry and exit
decisions inside the run: each session's signals come from one `evaluateStrategy` call at that
session's close, with the run's own `openOperations` and a synthetic `riskProfile` whose
`declaredCapital` is the run's current equity (never the config's, per "Sizing and risk" above).
`runBacktest` is therefore a scheduler and accounting layer around the evaluator, not a second
decision engine, so live and backtest reconcile by construction rather than by parallel
implementation. Gaps the "Semantics" section above left implicit, resolved conservatively:

- **Daily-only in v1.** The "Fills" section describes both a daily and an intraday fill model, but
  intraday fills need option fair-value pricing (`fair_value`, ADR-0011/ADR-0014) that #21 has not
  landed yet, and stock-only intraday backtesting was not asked for by this ticket. `runBacktest`
  refuses any `strategy.definition.timeframe !== "D1"` with `invalid_input` at
  `config.strategy.definition.timeframe`, naming the v1 daily-only scope: the timeframe is a
  scheduling restriction this ticket imposes, not a `kind` `capabilities()` reports as a vocabulary
  member, so `unsupported` (reserved for a member `capabilities()` names and then refuses) is the
  wrong code here. Lifting this is additive (a new fill path, no signature change) once #21 lands.
- **Exit-fill retry has no cap, and a stranded entry retry is finalized at `period.to`.** These
  are permanent rules, not #16-scope stopgaps, so they are recorded in ADR-0014 as Q52 and Q53
  rather than here.
- **A calendar month gap never leaves a tax deduction unpaid.** The deduction scheduled after a
  month finalizes is paid on that month's own last session in `periodSessions` — whichever
  session follows it in the run, gap or not — so a month transition never finds one still
  pending, real ANBIMA calendar or a synthetic gap alike; `run-backtest.ts` asserts this as an
  invariant rather than guarding it defensively.
- **v1 has no cash constraint.** Sizing already keeps an entry inside the run's current equity,
  but costs, slippage and taxes are charged on top of it and can still push `cash` below zero
  (a large fixed brokerage fee against a small position, for instance). A run does not refuse or
  clamp this; it is recorded once, additively, as note `negative_cash` on the run
  ("cash went below zero during the run; v1 has no cash constraint") when any `EquityPoint.cash`
  in the run is negative. A margin or buying-power constraint is a future ticket, not a #16 gap.
- **A non-positive equity is clamped to a positive sizing budget, not refused.** The synthetic
  `riskProfile.declaredCapital` fed to each session's `evaluateStrategy` call is
  `max(equity, 1)`: `declaredCapital` is a `Centavos` and cannot be zero or negative, and a run
  whose equity has gone non-positive must still be able to call `evaluateStrategy` for the
  remaining sessions rather than fail outright. The run records this once, additively, as note
  `non_positive_equity` on the run ("equity was non-positive at least once during the run and was
  clamped to a positive sizing budget") whenever the clamp changed the value at least once.

### #23 addendum: option structures in `evaluateStrategy` and `runBacktest`

Issue #23 lifts the stock-only scope #15 and #16 imposed: both `evaluateStrategy` and
`runBacktest` now evaluate and backtest structures with option legs. Neither invents a second
pricing path: entry signals delegate strike/expiry selection and pricing to `priceOperation`
itself; exit rules and `runBacktest`'s own fills delegate to `priceLegsAt`, `priceOperation`'s
public per-instant pricing seam (`price-operation.ts`'s own internals — `resolveLegSelection`,
`priceConcreteLegs`, `valueLegs` — stay private, called only from within that module). This
closes the interim contradiction the #21 addendum flagged: `capabilities().strikeSelections`
already reported `delta`/`moneyness`/`nearest` as implemented while `evaluateStrategy` refused
every one of them; now the vocabulary and the evaluator agree everywhere a caller can check.

- **`evaluateStrategy` entry signals for an option structure.** At an evaluation instant with no
  active operation, the engine builds the same `LegSelection` a human-priced proposal would
  (`structure`, `underlying`, `definition.strikes`, `definition.expiry`, `definition.sizing` as
  the selection's `quantity`) and calls `priceOperation` directly. `no_series_matches`,
  `degenerate_strikes` and `unsizeable` map onto the matching `EvaluationRecord` outcome
  (`no_series_match`, `degenerate_strikes`, `unsizeable`), exactly as ADR-0014 Q45 already
  specifies for the stock-only case; `insufficient_data` from selection or sizing (a calendar gap,
  an unpriced leg) maps onto `insufficient_data`. Every other `priceOperation` error
  (`invalid_input`, `missing_instrument`) is returned as `evaluateStrategy`'s own error: none of
  the batch-wide validation this ADR already runs (positive candle prices, valid rates) leaves a
  reachable path to one from a well-formed call, so this is defense in depth, not a designed
  outcome.
- **Exit rules unify stock and option legs through one pricing path, resolved per instant, never
  once per batch (round 2 review item 2).** `profit_target` and `stop_loss` price every leg twice
  per operation per evaluated instant `c`, both times through `priceLegsAt` — never a second,
  hand-rolled ladder: once with every leg "given" at its own `entryPrice` (`computeExitRuleBases`,
  ADR-0014 Q50's base), and once with no given price at all, so `priceLegsAt` resolves each leg's
  own current market price off the same mid/last/close/average ladder `priceOperation` uses,
  falling back to the model's fair value when no market price is visible
  (`evaluateNumericExitRule`). Both calls share `priceLegsAt`'s own spot resolution
  (`resolveUnderlyingSpot`'s quote-mid/last/close ladder) and rate resolution, so the base and the
  current read are never computed against a different spot than each other. The current-side
  comparison rebases only a stock leg's own premium onto the entry scale for a corporate action
  (Q51, `splitFactor`): an option leg's listed series is exchange-adjusted instead (a new ticker
  is listed post-adjustment), and `splitFactor` is always 1 for one, so dividing by it there is a
  no-op (superseded by #69 part 2, 0.8.0 addendum — `resolveOptionStrike` now reads the strike as a
  property of the series itself at this path's own session, with no entry instant involved).
  Resolved fresh at every instant `c` a since..at
  catch-up batch visits, not once for the
  whole batch at `at`: an option leg's time-to-expiry and rates both move within a catch-up, so a
  base resolved once at the batch's own end would let an earlier instant see a later instant's
  rates (round 1 item 13). When either pricing call cannot price an operation at all (a
  caller-supplied view missing a leg's series or candle history, the same class of gap
  `runBacktest`'s own `missingMarkError` already reports elsewhere), the instant is recorded
  `insufficient_data` rather than failing the whole call; a live evaluator degrading one
  operation's exit read for one instant is preferable to refusing every other ticker's evaluation
  in the same batch.
- **`days_before_expiry` is implemented.** The number of sessions strictly after the evaluation
  instant's own session up to and including `op.expiry`, read from the same `view.calendar` every
  other calendar lookup in this ADR uses; the rule fires when that count is at or below
  `rule.businessDays`. `capabilities().exitRules` moves it from unsupported to implemented, so
  `unsupportedExitRuleKinds` is empty.
- **Open-operation coherence extended to option legs.** `evaluateStrategy` now accepts an
  `Operation` with option legs (previously `invalid_input` unconditionally): the coherence check
  the "Operations, positions and strategy versions" section already states for every `Operation`
  entry point — an option leg's listed expiry must match `op.expiry`, and an operation with option
  legs must carry a non-null `expiry` — is enforced explicitly rather than by refusing the whole
  shape. As of round 2 item 3, this runs through the same `validateOperationCoherence`
  (`internal/operation-coherence.ts`) `markToMarket` and `proposeSettlement` share (see the #25
  addendum below): the same underlying/right match and `openedAt <= at` checks apply to a
  caller-supplied `openOperations[i]` here too, not only the expiry match this paragraph
  originally described — a hand-rolled copy previously let `evaluateStrategy` accept an operation
  either of those two would reject.
- **`runBacktest` fills generalize per leg, atomically per operation.** A stock leg still fills at
  the next session's open (`next_session_open`); an option leg now fills at the next session's
  average traded price (`next_session_average`), reading the same `OptionDayPrice.average` a
  caller supplies for reference data, with `tradedQuantity > 0` as the same liquidity gate a stock
  candle's own `tradedQuantity` already is. Every leg of one operation must be ready in the same
  session or the whole entry or exit retries together (ADR-0014 Q38, Q52): a structure never fills
  half its legs and leaves the rest pending, which would leave an unhedged position the strategy
  never asked for. Corporate-action rebasing (Q51) stays scoped to a stock leg's own ticker for the
  same exchange-adjustment reason exit rules do; an option leg's fill quantity is never rescaled.
  **Superseded by #69 part 2 (see the addendum below, `ENGINE_VERSION` `0.8.0`):** every leg, stock
  or option, now rebases by the underlying's own split factor product.
- **Settlement in a run delegates to `propose-settlement.ts`'s own `settleLeg`** (#72), the same
  way fills already delegate to `priceOperation`. At #23's own time of writing `proposeSettlement`
  was itself still unimplemented (the #21 addendum), so #23 implemented the exercise/assignment
  rule ADR-0014 Q41 already specifies (in-the-money by any amount, at the expiry session's close)
  inline, once, in `resolveExpiringOperations`. `propose-settlement.ts` landed soon after (#25,
  merged as #61) with its own private `settleLeg` making exactly this same in-the-money/intrinsic-
  value/outcome decision, leaving the duplication as a seam for #72 to close: `settleLeg` is now
  exported, and `resolveExpiringOperations` calls it per leg instead of reimplementing the
  decision. `run-backtest.ts` keeps only what is proper to a backtester: reading `settleLeg`'s
  outcome and intrinsic value as-is; overlaying its own cost model onto the bare, cost-free fill
  `settleLeg` returns for a non-worthless leg (a settlement proposal is not itself a trade, the #25
  addendum below); the average-cost residual bucketing; cash movement; and stock/option tax
  bucketing. A stock leg's own split-adjusted quantity and cost-basis bucketing — never a
  `settleLeg` concern, since a stock leg's outcome is always `kept` — stays inline, untouched.
  - **Strike-validation delta, reconciled.** `settleLeg` rejects a non-positive listed strike
    (`invalidInput`, "a listed strike must be positive (<ticker>)"); the inline code
    `resolveExpiringOperations` replaced never checked this. Every real listed strike is positive
    (B3 does not list a non-positive strike), so no fixture reaches this branch and the delegation
    is not an observed behavior change — but it is a new, stricter guard against malformed
    reference data at this one call site, disclosed here rather than silently introduced. A
    malformed `MarketView` that previously settled against a zero or negative strike (producing a
    nonsensical fill) now fails the run with `invalid_input` instead. The series ticker is folded
    into the message itself, not just the `legs[i].strike` path, since `runBacktest` reads the
    offending value off `view.optionSeries[]`, not off a caller-supplied field.
  - **Price-scale delta, reconciled.** `settleLeg`'s fill price is the listed strike serialized at
    `max(PRICE_SCALE, strike's own decimal places)`, not at `PRICE_SCALE` alone: a strike with more
    than two decimals (reachable — `decimalStringSchema` carries no scale, and the persisted column
    is `numeric(18, 8)`) keeps its exact value instead of rounding to centavos. `runBacktest` reuses
    that same string for the recorded fill, `fillCosts`, `grossCentavos` and the buy/sell cost
    accumulators, so a run's money is unchanged for every strike (main and this branch agree, byte
    for byte, in centavos); the only change to a run's artifacts is that the recorded settlement
    price is written in canonical form at no less than two decimals: trailing zeros beyond the
    strike's own precision are dropped (`"11.00000000"` → `"11.00"`) and a strike with fewer than
    two decimals is padded (`"183000"` → `"183000.00"`).
    `proposeSettlement`, which was rounding a >2dp strike to centavos before this ticket, now
    settles it at its exact value instead — a real money delta for that one caller, scoped to
    strikes `proposeSettlement` never saw exercised in a fixture.
  - **Residual accounting is average-cost matching, not a leg-by-leg pairing.** Every stock-typed
    contribution touching an operation's expiry session — its own stock leg, if any, and every
    settlement fill an exercise or assignment produces — is bucketed into a total bought quantity
    and cost and a total sold quantity and proceeds; `min(bought, sold)` is realized immediately at
    the two average prices, and the unmatched remainder (signed, zero when everything nets) is the
    residual ADR-0013's "Settlement in a run" section already describes, closed at the next
    session's own open or marked at `period_end` when the run ends first. This generalizes the
    worked examples in that section (a covered call's assignment against its stock leg, a vertical
    with both legs in the money) to any leg mix without special-casing which two legs are "the
    pair."
  - **An option leg's own premium is realized once, uniformly.** Every option leg's contribution to
    the operation's pnl is `-sign(side) * entryPrice * quantity`, computed identically whether it
    expires worthless or is exercised/assigned: the intrinsic value an in-the-money leg carries
    shows up entirely in the stock trade the exercise or assignment produces, never a second time
    on the option leg itself (mirroring the tax rule ADR-0014 already states: "an exercised or
    assigned option folds its premium into the stock price with no separate option gain").
  - **A settlement's realized pnl is taxable when it happens, not when the residual finally
    closes.** `resolveExpiringOperations`'s fully-matched (`residualQuantity === 0`) pnl, and a
    deferred settlement's own `pnlSoFar` once its residual closes or the run ends, are added to the
    run's monthly stock gain the same way an ordinary exit already is; only the residual's own mark
    at `period_end` (a valuation, never a trade) is excluded, the same rule a stock-only
    `period_end` close already follows.
  - **Known simplification, disclosed rather than fixed here: no separate `optionGain` bucket.**
    ADR-0013's "Taxes" section already names `stockGain` and `optionGain` as the two components of
    a month's net gain, but `computeMonthlyTax`'s `optionGain` parameter has been hardcoded to zero
    since #16 (a stock-only run has no option gains to report). #23 folds a settled option
    operation's — and an ordinary option-leg exit's — realized pnl into `stockGain` rather than
    introducing the split, so it is taxed under the stock exemption rules rather than always taxed
    with no exemption as ADR-0013 intends. Splitting the two buckets (tracking a leg's own role
    through every pnl-accumulating call site, not only the ones #23 touches) is left for a
    follow-up ticket rather than risked here.
- **Capabilities partition is now consistent.** `capabilities().strikeSelections`,
  `.expirySelections` and `.exitRules` report exactly what both `priceOperation` and
  `evaluateStrategy` implement; `unsupportedStrikeSelectionKinds`, `unsupportedExpirySelectionKinds`
  and `unsupportedExitRuleKinds` are all empty. `unsupportedAdjustmentRuleKinds` (`roll`) is
  unchanged: a `roll` adjustment needs its own settlement-and-reopen semantics in `runBacktest`,
  tracked separately from #23.
- **Round 1 hardening, briefly.** `runBacktest` mark, tax-timing and fill gaps: a settlement's
  residual stock is marked in equity while pending (`computeMarkValue`, item 1); a pending exit
  superseded by settlement is dropped, not left to throw on the next session (item 2); settlement
  fill costs fold into `pnlSoFar`, not just `metrics.fees` (item 3); option fills apply
  `optionSlippageRate` and `brokerage.optionPerContract`, and `metrics.slippage` sums real option
  slippage (item 4); the final session's own settlement and period-end sweep run, and fold their
  gain into `currentMonthStockGain`, before that same session's month is finalized — and the
  equity point recorded after, against the pre-tax mark but post-tax cash, or the final tax
  deduction would silently drop out of the equity curve (item 5); a settlement's stock leg
  rebases through the same corporate-action factor an open mark or a stock-leg exit already do
  (item 6); an expired operation whose residual was only marked, not traded, at `period_end` is
  now excluded from `winRate`/`profitFactor` via `SimulatedOperation.residualSettledBy` the same
  way a `period_end` close already is (item 7); `evaluateStrategy`'s exit-rule bases go through
  one pricing path (`priceLegsAt`, once #25 landed `priceConcreteLegs`/`resolveOperationRates`
  un-exported) instead of a second ladder, resolved per catch-up instant rather than once at the
  batch's own `at`, and priced against the underlying's real current spot rather than the first
  leg's own entry price (items 8, 13); `ENGINE_VERSION` bumped to `0.2.0` for the additive
  `residualSettledBy` field, with `residualQuantity` validated as a safe integer on resume (item
  12); settlement requires the expiry session's own close, never a stale one (item 14); an
  unresolved option series at fill time is `missing_instrument`, not a silently null `expiry`
  (item 15); `missingMarkError`'s `collections` follow the leg's own role (item 16).
  - **`optionGain` is now its own bucket** (superseding the "known simplification" above):
    `currentMonthOptionGain` accumulates a worthless-expiring option leg's own premium loss or
    gain and an ordinary pre-expiry option-leg exit's own pnl; an exercised or assigned leg's
    premium still folds into the stock trade it produced, staying in `stockGain`, per ADR-0013
    "Taxes" (item 11).
  - **Known gap, disclosed rather than fixed here: no option-series rollover across a corporate
    action.** A real split forces a re-listed, exchange-adjusted option series (a new ticker,
    Q51), which the engine has no way to resolve yet — settlement still reads an option leg's
    original ticker and unadjusted listed strike against the underlying's adjusted close. Flagged
    once, run-wide, as note `option_strike_unadjusted_across_corporate_action` whenever a
    settlement sees a non-trivial split factor on an operation with an option leg, rather than
    refused (item 18); tracked in issue #69. Premise superseded by ADR-0056 (option series keep
    their ticker; strikes are point-in-time).
    **Resolved by #69 part 2 (see the addendum below, `ENGINE_VERSION` `0.8.0`):** the engine
    derives a strike itself only for a factor ex-dated on the pricing session capped at the
    series' own expiry (`through`), whose own epoch cannot exist yet. A factor ex-dated earlier,
    with no epoch of its own confirming the strike reflects it, keeps the strike as read and fires
    this same note, repurposed (not retired) — now meaning "this strike may not reflect a
    corporate action" rather than "this strike does not."
  - **`brokerage.optionPerContract` is charged once per fill, per leg, not scaled by the fill's
    own contract count (round 2 item 11).** `run-backtest.ts`'s `fillCosts` adds it as a flat
    per-order charge alongside `b3FeeRate`'s own proportional fee, the same shape
    `brokerage.stockPerOrder` already has for a stock leg — never `× leg.quantity`. The field
    name suggests a per-contract charge; the current behavior is "per order" (one option fill,
    any contract count, one brokerage charge), matching how a real Brazilian broker's own
    fixed-fee plans are usually quoted. Documented here as the intended v1 behavior rather than
    changed under a round-2 review pass: renaming the field is a `packages/contracts` schema
    change reaching every config fixture and the config digest across both packages, out of
    scope for a fix-forward batch. Tracked in issue #73: rename to `optionPerOrder` or scale by
    contract count.
  - **#73 resolved: `brokerage.optionPerContract` renamed to `brokerage.optionPerOrder`.** The
    behavior above is unchanged — still a flat per-order charge, never scaled by contract count —
    only the field name now matches it. `configDigest` hashes the config's own JSON, so every
    stored `configDigest` computed before this rename no longer matches a freshly computed one; a
    completed run's stored `result` is migrated in place (0016_option_per_order.sql), but a
    paused run's checkpoint carries no digest of its own beyond the one checked against the
    (also migrated) config at resume time, so a mismatch there is indistinguishable from any
    other config edit between chunks: `runBacktestChunk` already treats it as a recoverable
    `checkpoint_mismatch` and restarts the run from session zero against the current (migrated)
    config, per this ADR's "Round 1 hardening" `checkpoint_mismatch` handling — accepted as the
    consequence for any run left paused across the rename, not fixed further. Classification
    under the change policy: a non-additive rename of a `contracts` field the frozen block
    exposes through `BacktestConfig.costModel`, recorded as this addendum (the frozen block's
    text is unchanged) and not bumping `ENGINE_VERSION`, because the checkpointed
    `BacktestState` carries no `CostModel` and the migration leaves no persisted artifact in the
    old shape; a bump would only restart the same paused runs a second way, through
    `engineVersion`, and label migrated completed rows as produced by a version whose on-disk
    shape they no longer have. Two consequences accepted with the migration: it disables the
    row-immutability triggers of `backtest_runs` and `decisions` inside its own transaction
    (a key rename is the one write those triggers were never meant to block, and the invariant
    is never observable as absent), and a completed run's stored `configDigest` is left stale
    on purpose, because nothing reads it back for comparison; only the resume path digests, and
    it digests the migrated config.

### #25 addendum: `markToMarket` and `proposeSettlement`

Issue #25 implements both remaining stubbed methods. Neither needed an additive change to
`api.ts` or a new ADR: every type both methods return (`PortfolioValuation`, `OperationValuation`,
`PositionValuation`, `SettlementProposal`, `LegSettlement`) was already frozen. This addendum
records the semantic decisions the frozen types and ADR-0014 left open.

- **`markToMarket` composes, never re-implements.** Both methods reuse the `priceOperation` seam:
  `priceLegsAt` (`price-operation.ts`, the resolve-spot/resolve-rates/`priceConcreteLegs` glue
  `priceOperation`'s own concrete-legs branch uses) is called on an `Operation`'s own legs (mapped
  to `LegInput`, entry prices dropped) at the mark instant, giving each operation's
  `OperationValuation.pricing` through the exact same mid/last/close/average ladder, stale-mark
  (Q42) and fair-value logic a `priceOperation` call gives. Nothing in `mark-to-market.ts`
  computes a price, a greek or a payoff on its own.
- **Operation coherence is checked once, shared.** ADR-0013's "Operations, positions and strategy
  versions" says the engine checks `Operation.expiry` coherence wherever an `Operation` comes in;
  `markToMarket` (`operations[i]`) and `proposeSettlement` (`operation`) now share one
  `validateOperationCoherence` (`internal/operation-coherence.ts`) — joined, as of the #23 round 2
  batch, by `evaluateStrategy` (`openOperations[i]`, see the #23 addendum above): a stock-only operation must
  carry no expiry, an operation with option legs must carry one, every stock leg's ticker must
  equal the operation's `underlying`, every option leg whose series is visible in the view
  (`resolveSeries`, at the same instant the caller is truncated to — `at` for `markToMarket`, the
  expiry session close for `proposeSettlement`) must list that same underlying, expiry and the
  leg's own role as its right, and the operation cannot have been opened after that same instant
  (round 1 item 7; skipped when the calendar does not cover it, since `markToMarket` already
  fails the whole call with `insufficient_data` in that case — round 1 item 8). A leg whose series
  simply is not visible is not rejected here; it surfaces later as that leg's own
  `missing_instrument`. `evaluateStrategy`'s own coherence checking (ADR-0013 "Entry gating") was
  still separate at this addendum's own time of writing — it only ever validated an operation it
  built itself, never a caller-supplied one. #23 round 2 closed that gap: `evaluateStrategy` now
  runs a caller-supplied `openOperations[i]` through this same `validateOperationCoherence` too
  (see the #23 addendum above), so all three entry points reject the same malformed `Operation`
  the same way.
- **Unrealized P&L is computed per leg, on the entry price's own scale.** For each operation leg,
  the mark used is `pricing.legs[i].price ?? pricing.legs[i].fairValue`; a leg with neither
  (`no_market_price` with no solvable fair value, already noted on `pricing`) contributes zero
  unrealized P&L, since `OperationValuation.unrealizedPnl` is a plain `Centavos`, never `null` —
  there is no honest non-zero number to report and no field to carry an "unknown" flag on. Every
  leg's own effective quantity and entry price are rebased across a corporate-action factor per
  ADR-0014 Q51 (PR #55) — not just the stock leg's, since an option leg's own ticker naturally
  carries no factor (a split forces a series rollover, out of scope for both this ticket and
  #23; superseded by #69 part 2, 0.8.0 addendum — an option leg's own strike and effective
  quantity are now rebased too, capped at the leg's own expiry) and the same rebasing therefore
  leaves it untouched. `unrealizedPnl` is
  `sum(sign(side) * effectiveQuantity * (markOnEffectiveScale − effectiveEntryPrice))` in
  centavos. An operation whose listed expiry has already passed by the mark session is not
  rejected outright (round 1 item 3): its option legs are valued at intrinsic (the underlying's
  own close at the expiry session, the same instant `proposeSettlement` uses) with note
  `settlement_pending`, so the portfolio can still be marked on any day after an expiry the user
  has not yet confirmed a settlement for.
- **Totals come from positions only, greeks included.** ADR-0013 already says
  `totals.equity = cash + sum(position values)` and that operations are "an attribution view ...
  and never add to totals"; this addendum extends the same rule to `totals.unrealizedPnl` (also
  summed over `positions` only) and to `totals.greeks.delta`, for the same double-counting reason
  — a stock leg opened through a tracked `Operation` is expected to also appear in `positions`.
  `delta` sums every priced position's own signed quantity (a stock position's delta is always 1
  per share regardless of role, strike or expiry) plus every operation's own _option_-leg deltas
  only, never a stock leg's (round 3 item 3, superseding an earlier round 1 draft of this
  paragraph that summed every operation's whole `pricing.greeks.delta`, stock legs included, and
  so double-counted a ticker held both ways). The other four greeks have no stock-leg
  contribution to begin with, so summing every operation's own aggregate `pricing.greeks` for
  them is unaffected by this restriction; they stay operations-only, the only artifact in the
  call with the structured leg information they need. `PortfolioValuation.limitBreaches` flattens
  each operation's own per-operation limit breaches (`maxLossPerOperation`,
  `maxExposurePerOperation`, `maxPremiumBought`); `maxOpenOperations` is reported at most once at
  the portfolio level instead (round 1 item 4), since every operation's own pricing call checks
  it against the same `operations.length - 1` and would otherwise report the identical breach
  once per operation.
- **A standalone `Position` is priced through the same market-price ladder as a leg,
  never rebased.** `PositionValuation` uses `resolveLegMarketPrice` (mid/last/close/average,
  `stale` when the price row's session precedes the mark session, Q42) exactly as a leg would;
  `value = price * quantity` and `unrealizedPnl = (price − averageCost) * quantity`, both correct
  for a short position because `quantity` is already signed (`SignedQuantity`). `Position` carries
  no `openedAt`, so — unlike an `Operation` leg — its `averageCost` is never rebased by a
  corporate-action factor here; keeping a position's average cost on the current scale as splits
  occur is the caller's responsibility on ingestion, not this call's.
- **`proposeSettlement`'s in-the-money test reads the underlying's own nominal close on the
  expiry session,** resolved by `latestVisible` (asOf ≤ the expiry session's close, latest wins)
  rather than the first array match, so a same-session candle revision resolves the same way
  regardless of `MarketView.candles` order (I3) and a revision published after the expiry close
  stays invisible to the proposal (I1) — the same reasoning `resolve-series.ts` already documents
  for a series with several strike epochs. `sessionByDate` (`internal/calendar.ts`) resolves the exact
  `TradingSession` for `operation.expiry`, distinct from `sessionAtOrBefore`'s "last session at or
  before an instant": `proposeSettlement` receives no `at`, only the operation's own `expiry`
  date, and needs that session's own close as the truncation instant. When the calendar has no
  `TradingSession` for that date at all, `insufficient_data` names a midnight-UTC instant on that
  date purely as an informational hint for the caller to fetch, since resolving a real instant is
  exactly what is missing; when the calendar does cover the session but no candle is visible for
  it, the window is that session's own `open..close` instead (round 1 item 10), a real, resolvable
  window rather than the same placeholder.
- **Settlement outcome and fills follow ADR-0014 Q41 exactly**: in the money by any amount at the
  expiry close, mirroring B3's automatic exercise; a stock leg is always `kept`; a long option leg
  is `exercised` or `expired_worthless`; a short option leg is `assigned` or `expired_worthless`;
  every option leg reports `intrinsicValue` (zero when worthless), never `null`. The one fill a
  non-worthless option leg implies is priced at the strike, dated at the expiry session's close,
  with zero cost (`Fill.costs`): a settlement proposal is not itself a trade, it is what the user
  confirms or corrects before one is recorded (ADR-0014 Q41), so no B3 fee or brokerage applies
  yet, noted as `settlement_costs_not_modeled` whenever at least one leg actually proposes a fill
  (round 1 item 10). Multiple legs of a covered structure (a covered call, a vertical) each settle
  independently; netting the resulting stock fills into the structure's own position, and
  attributing the residual, is a `runBacktest`/`portfolio` concern (ADR-0013 "Settlement in a
  run"), not this proposal.
- **Round 1 hardening, briefly.** `resolveLegMarketPrice` gained a `stock` rung (the latest
  visible D1 candle close, stale per Q42) alongside the existing `optionPrices` ladder, since a
  stock ticker never appears in `optionPrices` (item 1). `markToMarket` and `proposeSettlement`
  now share `validateViewIntegrity`, rejecting a duplicate calendar date or a duplicate
  `(ticker, timeframe, asOf)` candle as `invalid_input`, since `sessionByDate`,
  `sessionAtOrBefore` and `latestVisible` all resolve such a tie by array order otherwise (item
  11); `splitFactorProduct` returns a `Result` and rejects a non-positive corporate-action factor
  the same way, shared with `evaluate-strategy.ts`'s exit-rule rebasing (item 8). Two `NoteCode`
  members are additive: `settlement_pending` (an operation valued at intrinsic past its own
  expiry) and `settlement_costs_not_modeled` (a settlement proposal's fill costs).
- **Round 3 hardening, briefly.** An operation's own expiry session is only actually expired
  once that session's own close has passed: `markToMarket` treating the whole session as expired
  from its open read the expiry candle before it was visible at `at`, a look-ahead (I1, round 3
  item 1); the intrinsic path now gates on `at >= expirySession.close`. A stock leg's own
  corporate-action factor can dissolve its effective count (`quantity / F`) below one unit
  (an odd lot across a grouping) or, for a near-zero `F`, past a safe integer; the latter is
  `invalid_input`, the same as `runBacktest`'s own guard, and the former excludes the leg from
  `pricing.legs` and the aggregate greeks/payoff (there is no `Quantity` below one to give it)
  while still folding its residual value into `unrealizedPnl` on the unrounded effective
  quantity, noted with the additive `less_than_one_effective_unit`; every leg's own
  `unrealizedPnl` contribution now always uses the unrounded effective quantity, matching
  `runBacktest`'s own P&L (Q51 — "the effective count is never rounded mid-run"), not just the
  dissolved ones (round 3 item 2). `totals.greeks.delta` summed both `operations[].pricing.greeks`
  (which already includes each operation's own stock legs) and every position's own quantity —
  double counting a ticker held both ways; delta now sums only priced positions' own quantity
  plus every operation's option-leg greeks, stock legs excluded (round 3 item 3). A resumed
  `runBacktest` chunk could fill or mark against a view whose `corporateActions` had never been
  validated by `evaluateStrategy` in that same session, reaching `splitFactorProduct`'s
  now-actually-reachable invariant; `runBacktest` validates `view.corporateActions` positivity
  itself, upfront, before its own session loop (round 3 item 4). An expired operation whose
  expiry candle was still missing at the mark session aborted the whole `markToMarket` call, the
  same failure round 1 item 3 already fixed for a missing calendar session; a missing candle on
  an otherwise-known session instead excludes just that operation's own option legs (a stock leg
  never consults this basis) from `pricing.legs` and the aggregate greeks/payoff, notes
  `no_market_price` and folds zero into `unrealizedPnl`, leaving the rest of the operation and
  every other operation in the same call to value normally (round 3 item 5). A per-leg
  `settlement_pending` note never surfaced on `OperationPricing.notes` itself, only on the leg
  that carried it; `priceConcreteLegs` now aggregates it at the operation level next to
  `no_market_price`, the same way (round 3 item 6). `validateViewIntegrity` covers a duplicate
  `optionPrices` `(ticker, asOf)` row too, the same tie-by-array-order hazard round 1 item 11
  already fixed for `calendar` and `candles` (round 3 item 7). A leg-level pricing error from
  `markToMarket` (a non-positive listed strike, say) reported a bare `legs.strike` or
  `legs[TICKER].strike`, not the leg's own position in its own operation; `valueOneLeg` now takes
  its own error path from the caller (`legPathAt`, threaded through `valueLegs`,
  `priceConcreteLegs` and `priceLegsAt`, defaulting to the plain `legs[i]` `priceOperation`
  needs), so `markToMarket` reports `operations[i].legs[j]` and `proposeSettlement` reports
  `legs[j]`, both indexed by the leg's own position, never its ticker (round 3 item 8). A stale
  option mark (Q42) whose own session predates a corporate-action ex-date visible on the
  underlying sits on a pre-action price scale the current spot no longer shares; solving implied
  volatility from it would read the split itself as a phantom volatility move. `priceOptionLeg`
  gained `suppressStaleImpliedVolatility`, set by `valueOneLeg` whenever such an ex-date falls
  strictly after the stale row's own session and at or before the mark session: the solve is
  skipped, `impliedVolatility`, `volatilitySource`, `fairValue` and `greeks` stay `null`, and the
  additive `stale_price_across_corporate_action` note explains why, alongside `stale_price`
  (round 3 item 9). `resolveOperationRates` and `priceConcreteLegs` are un-exported: `priceLegsAt`
  and `priceOperation` are the module's only public surface. `resolveExpiryClose(view,
operation)` (`internal/resolve-expiry-close.ts`) replaces `markToMarket`'s and
  `proposeSettlement`'s own duplicate `sessionByDate` calls and matching `insufficient_data`
  shape for a calendar gap on an operation's own expiry. The `stale_price` and `no_risk_profile`
  `Note` messages, independently declared a third time each, are now the shared
  `STALE_PRICE_NOTE`/`NO_RISK_PROFILE_NOTE` constants (`internal/notes.ts`) (round 3 item 10).

### #26 addendum: standalone option positions in `markToMarket`

The real portfolio (#26, ADR-0021) passes option positions that belong to no operation. Before
#26, `markToMarket` priced every `Position` as a stock, so such a position came back without a
price. It now prices a position as an option when `resolveSeries(view, ticker, at)` finds a listed
series (same mid/last/close/average ladder and stale-mark rule as a leg), and leaves option
positions out of `positionsDelta`: `PositionValuation` carries no greeks, so the portfolio delta
stays the stock positions' delta plus each operation's own. No type in `api.ts` changed.

### #22 addendum: payoff sampled at every strike and break-even (`computePayoffProfile`)

Issue #22 (the operation builder UI) surfaced a gap in `computePayoffProfile`
(`internal/price-operation.ts`): `OperationPricing.payoff` sampled only 0.8×spot, spot and
1.2×spot, so a UI drawing a line through those points alone could miss every real kink (a
leg's strike) between them — a collar's floor and cap, in particular, rendered as a smooth
slope instead of the flat segments `maxLoss`/`maxGain` already reported (PR #76 round 2 item
1). This is additive: `PayoffPoint` itself (`{ underlying: DecimalString; pnl: Centavos }`)
is unchanged, so `api.ts` and the rest of this ADR's frozen block stay byte-identical
(`scripts/check-adr-0013-frozen-block.sh` stays green) — only which spots `computePayoffProfile`
evaluates changed.

- **Sample set**: the three original factor-based spots (0.8×/1×/1.2×spot) plus every distinct
  leg strike already collected for `maxLoss`/`maxGain` and every break-even the function already
  solves, unioned, rounded to `PRICE_SCALE`, de-duplicated by that rounded value and sorted
  ascending. Every point is still a real evaluation of `payoffAt`, not an interpolation — a
  break-even sample gets its own `payoffAt` call rather than being assumed exactly zero, which is
  slightly more honest than assuming zero when a break-even itself was rounded to `PRICE_SCALE`.
- **Ordering is a caller-visible guarantee, not an implementation detail**: `apps/web`'s
  `payoff-chart.tsx` connects `payoff` points in array order with no sort or interpolation of its
  own, so an unsorted or duplicated array would draw a wrong line silently. The engine test for
  this addendum asserts ascending order and uniqueness alongside the collar's reference values.

### #58 addendum: incremental evaluation

`runBacktest` evaluates the strategy once per session over the same view, and #15's literal
reading recomputed every adjusted series and indicator from scratch each time, so a run cost
O(sessions²): 1,250 sessions × 20 instruments took minutes. The engine now reads the same values
incrementally, with no change to the public interface or to any output:

- **Factor epochs.** A ticker's nominal series is sorted by `asOf` and every indicator (SMA, EMA,
  RSI, ATR, IV rank) is causal, so the readings at instant `c` of a series built over every candle
  equal those of the series truncated at `c`, provided the same corporate-action factors are
  visible. The engine builds each ticker's adjusted series and indicators once per factor epoch
  (the number of its factors visible so far, in `asOf` order) and reads index `c` from it; a factor
  published later starts a new epoch and a fresh series. An IV index whose points are not
  published in session order is not prefix-stable, so a ticker reading `iv_rank` over one falls
  back to a per-instant recomputation.
- **One evaluator per view.** `runBacktest` builds one internal evaluator per call and asks it once
  per session. Validation and per-ticker series are computed on first use and shared by every
  evaluator over the same `MarketView` object, which covers a caller that runs a backtest in chunks
  over one loaded view. Each validation still fails on the first call that would have reached it,
  in the original order.
- **Lookup indexes.** Calendar lookups (`sessionAtOrBefore`), latest-visible reads of quotes,
  candles, option day prices, CDI and dividend yields, option-series resolution and
  `runBacktest`'s own per-session candle and option-price reads use indexes built once per input
  array instead of a scan per call. Each returns exactly the row its scan returned, ties included.
- **Inputs are immutable.** Every cache is keyed on the identity of an input object or array. The
  engine never mutates its inputs and callers must not either: a view mutated in place after a
  call could be answered from a stale index.

Golden outputs recorded from the #15 reading (`packages/engine/src/invariants/__golden__`: SMA,
EMA/RSI/ATR and IV-rank runs with corporate actions, a chunked run and a `since..at` catch-up)
guard the equality; `pnpm --filter @fetha/engine bench` times the 1,250 × 20 run.

### #54 addendum: `priceStockLegs` as an adapter over `priceLegsAtSpot`

`stock-pricing.ts`'s `priceStockLegs` (the #15/#16 addenda above) grew its own copy of
`price-operation.ts`'s risk-limit checks, max-loss/max-gain sign logic, payoff sampling and
aggregate-greeks reduction, and had already diverged from it by the time #54 found it.
`price-operation.ts` now exports `priceLegsAtSpot(view, at, underlying, spot, legs, riskProfile,
openOperationCount, provenanceBase)` — everything `priceLegsAt` does once it already has a spot
(resolve the operation's rates once, then price the legs through the still-private
`priceConcreteLegs`) — and `priceStockLegs` is a thin adapter over it: it converts each
`StockLegInput` to a `LegInput` with `price` set to that leg's own `entryPrice` (so the
mid/last/close/average ladder short-circuits to `source: "given"` regardless of
`view.quotes`/`view.candles`, keeping the call as deterministic on an arbitrary or empty `view`
as it always was — `priceStockLegs`'s own callers already know the price they want priced, unlike
`priceOperation`'s, which may not), calls `priceLegsAtSpot` with the caller's own explicit `spot`,
and restores `StockLegInput.priceSource` (a caller record of where the price came from that
`LegInput`/`Leg` has no field for, and that the ladder's own `"given"` would otherwise overwrite)
onto each resulting `LegValuation`. `priceConcreteLegs` and `resolveOperationRates` stay private;
`priceLegsAt`, `priceOperation` and `priceLegsAtSpot` are the module's exported surface.
`stock-pricing.ts` carries no computation of its own. Two divergences surfaced only once both
paths ran the same fixtures, both resolved in `price-operation.ts`'s favor:

- _Break-evens for two or more stock legs._ `priceStockLegs` special-cased `breakEvens` to
  `[entryPrice]` for exactly one leg and `[]` for any other leg count, never generalized when
  multi-leg stock structures became reachable. `computePayoffProfile`'s general algorithm (the
  #22 addendum) already handles a net stock position correctly for any leg count — a single leg's
  crossing point matches the old special case exactly, for a positive entry price; a flat
  (net-delta-zero) payoff now correctly reports no break-even rather than the one point it
  happens to sample (a later fix — no distinguished crossing exists when the payoff is
  identically zero, so reporting the sampled `0` misled a payoff chart into drawing a crossing
  that never happens). `evaluateStrategy`'s own fixtures never exercise more than one stock leg,
  so no golden changed from either fix; `stock-pricing.test.ts` gained direct coverage.
- _The payoff chart sampled the underlying at full precision, not at the rounded value it
  reports._ `priceStockLegs` computed each of its three payoff points' `pnl` from the
  full-precision `spot * factor`, rounding only the displayed `underlying` string — so the `pnl`
  next to a displayed `"20.49"` was actually priced at `20.488`, a label/value mismatch a payoff
  chart plotting these pairs would silently misrepresent. `computePayoffProfile` rounds the
  sampled underlying to `PRICE_SCALE` before pricing at it (needed there since the same rounded
  value is also deduplicated against each strike and break-even sample), which is the more
  correct rule and is now the only one. This does change eight `pnl` values in
  `catch-up-evaluation.json`, in four payoff blocks (the 0.8× and 1.2× point of each; never the
  `underlying`, `breakEvens`, `netPremium`, `maxLoss`/`maxGain` or any other field) — the
  smallest, most mechanical possible re-record of that golden, made only after `git diff`
  confirmed nothing else in it moved. `stock-pricing.test.ts` gained a test asserting the
  rounded-first sample directly.

A stock proposal's `payoff` is therefore no longer always exactly three points:
`computePayoffProfile` also samples each break-even, so a break-even that does not coincide with
a 0.8×/1×/1.2× spot sample adds a point of its own.

## Considered options

- **A, minimal**: two functions (`compute(view, query)` and `step(view, input, budget)`) over a
  query union and a caller-assembled view. Highest leverage per entry point and language-agnostic
  by construction, but the real interface is the query union, the conditional return type hurts
  error messages, and ordering was rejected rather than normalized. Kept from A: legs-or-selection
  pricing, batch evaluation with `since`, the truncation report.
- **B, flexible**: eleven methods over a `MarketDataset` with the `asOf` visibility rule,
  vocabularies as `kind` unions reported by `capabilities()`, `inputsDigest` provenance, separate
  `instantiate`, `analyzeStructure` and `walkForward` methods, a `Money` object with currency.
  Best look-ahead story and extension path; too many methods for the common callers, a walk-forward
  optimizer the DSL cannot feed, and `inputsDigest` costs a hash of the whole view per call. Kept
  from B: `asOf` on every row, `capabilities()` with a conformance test, `configDigest`
  checkpoints with `next: DataWindow`, synchronous `dataWindow()`.
- **C, common-caller**: ten async methods, one `MarketView`, engine-side truncation, per-item
  `null` plus notes, JSON wire format, `underlyingImpliedVolatility`. Chosen as the base because
  the three common callers (pricing action, chunked backtest handler, nightly evaluation) each
  become one call with one input object. Changed: truncation keyed on `asOf` instead of
  session-or-close heuristics, `instantiateStructure` folded into `priceOperation`, `Leg`
  declared by the engine over `LegTemplate` from `contracts`, checkpoint keyed on config not view
  fingerprint, `AsOf = date | instant` replaced by `Instant` only (one comparison, one rule),
  caller-provided adjusted candles replaced by nominal candles plus point-in-time factors.
- **Hybrid (this ADR)**: C's shape with B's visibility and capabilities and A's composition.
  Flagged as YAGNI and left out: `inputsDigest`, a pluggable pricing model (ADR-0002 fixes BSM;
  CRR will be an additive input field), candle resampling, a batch indicators call across
  tickers, `Signal` records for non-firing evaluations (they are `EvaluationRecord`s instead).
  Kept despite a YAGNI flag: `LegInput.volatility`, so that `volatilitySource: "given"` has an
  input path (what-if pricing in the builder); it is one optional field and is removable without
  a superseding ADR if the builder never uses it.

## Consequences

`market-data` gains one job, building a `MarketView` from its tables for a set of instruments and
a `DataWindow`, with nominal candles and corporate-action factors rather than a precomputed
adjusted series; every other module calls the engine with that view and reads a `Result`. The
object a server action receives is the object stored and the object sent to the AI, with
provenance attached, which is what ADR-0009 needs. The engine can be replaced by a worker or
another language behind the same `Engine` type, with one constraint: `dataWindow` is synchronous
and stays in-process in any replacement (callers use it before loading data; it must never await
I/O or a message round-trip). Any web-side Zod schema that validates leg input must be asserted
against the engine type at its definition site (`satisfies z.ZodType<LegInput>`) so the two
cannot drift. The cost is uniformity: pricing three legs means assembling a view instead of
passing scalars, and a backtest chunk re-sends its view slice each request; both are bounded and
were accepted knowingly. Multi-expiry structures are excluded from v1 by the `Structure` schema
(ADR-0014 Q43), so payoff is always at one expiry.

## Addendum: persisted engine artifacts get a contracts-side parsing envelope (2026-09-11)

`backtest-run-repository.ts` stores an engine `BacktestRun` (and `BacktestCheckpoint`) as `jsonb`
and must re-validate it on every read, since a row written months ago by an older engine version
is untyped data by the time it comes back out of Postgres. Re-validating means owning a second
schema for a type this ADR calls frozen and says "everything outside the package depends on the
types below and nothing else" — apparently contradicting that rule. It does not: the rule is
about _behaviour_ (nothing outside the package re-implements engine logic or reaches into
`internal/`); a parsing envelope for the engine's own declared output shape, at the one edge that
persists and later re-reads it, is validation, not a second implementation. `packages/contracts`
cannot import from `packages/engine` (contracts is the lower layer; the engine depends on it, not
the reverse), so `backtest-report.ts`'s `backtestRunSchema` mirrors the frozen `BacktestRun` shape
by value — the same pattern `scalars.ts` already uses for the engine's `optionRights`,
`exerciseStyles` and `macroSeriesKinds` vocabularies (round 4 of #18's review correctly kept that
mirror over deleting it in favour of importing the engine's own arrays, since contracts cannot
depend on the engine either way).

Two obligations come with owning that mirror, both closed by #18 rounds 5–6:

1. **A compile-time pin.** `backtest-run-repository.ts` reads a stored run through
   `backtestRunSchema.parse(value) as unknown as BacktestRun` — the `as unknown as` deliberately
   severs the link an ordinary cast would give for free, so nothing at build time catches the
   contracts-side schema and the engine-side type drifting apart.
   `apps/web/src/modules/backtests/backtest-run-type-pin.test.ts` is a compile-time-only
   `expectTypeOf` assertion, at the one place both packages are visible, checking the two shapes
   stay assignable both ways — `config` included: it is mutually assignable today and excluding it
   would have left the largest, most strictly-parsed subtree of the artifact unpinned (round 6
   item 2). Three fields stay excluded from that two-way check and are instead checked
   one-directionally (engine → contract): `operations`, `notes` and `provenance`. That direction
   catches an engine-side field rename or removal (the contract's declared shape no longer accepts
   what the engine now produces) but not an engine-side _addition_ — `simulatedOperationSchema`,
   `noteSchema` and `provenanceSchema` are all `z.strictObject`, so the contract side is _stricter_
   about extra keys here, not a looser superset as an earlier draft of this addendum claimed. An
   engine-side addition to any of these three is instead caught at runtime, not compile time, by
   `run-chunk.integration.test.ts:271`'s own round-trip through the real schema. The
   fields are excluded from the two-way compile-time check for two different reasons:
   `operations`, because contracts' `legSettlementSchema` is a flat `z.strictObject` where the
   engine's own `LegSettlement` correlates role, side and outcome into a real discriminated union
   (`backtest-run-repository.ts`'s `asEngineRun` names this correctly); `notes` and `provenance`,
   because `noteSchema.code` and `provenanceSchema.pricingModel` are `z.string()` rather than
   mirrors of the engine's `NoteCode` and `PricingModel` vocabularies (tracked as #91, not silently
   left).
2. **Tolerant parsing at the persisted boundary, on its actual merit.** `backtestRunSchema`,
   `backtestMetricsSchema` and `walkForwardWindowSchema` use `z.object`, not `z.strictObject`.
   `z.object` tolerates _extra_, unrecognised keys — it protects a row written by a schema _newer_
   than the one reading it. It does **not** help the opposite case: a row written by an _older_
   engine version, missing a key a newer schema now expects, still fails `z.object` the same way
   it would fail `z.strictObject`, because both require every declared (non-optional) key to be
   present. So when #30 adds a required field to `WalkForwardWindow`, every historical run that
   predates it still throws reading it back — `z.object` alone does not close that.
   The actual rule for a field added to a persisted, pinned engine artifact, in order: **first
   choice, a backfill migration** of existing rows so every stored `WalkForwardWindow` already has
   the new field by the time the schema requires it — the pin in obligation 1 stays exactly as
   strict as it is today, no exception needed. This backfill writes to `result` on rows whose
   `status` is already `complete`, which `backtest_runs_immutable_once_complete`
   (`drizzle/0008_groovy_justin_hammer.sql`) exists specifically to block — the same migration that
   performs the backfill must `DROP TRIGGER`/`DROP FUNCTION` and recreate both after the `UPDATE`,
   never leave the table permanently without the trigger. Without this, #30's implementer hits a
   red migration instead of a red typecheck, and the tempting way out is to leave the invariant
   suspended rather than restore it in the same migration. **`.optional()` in the contracts mirror
   is not a substitute for a backfill** — it is a _temporary, one-release_ escape only, and it is
   coarser than it sounds: `Pinned<T>` excludes a field by `Omit<T, "x"> & { x: unknown }` over
   _top-level_ `BacktestRun` keys only, so a field added inside `WalkForwardWindow` cannot be
   excluded on its own — the whole `walkForward` subtree has to leave the pinned set for that one
   release, not just the new field within it (adding `field?: T` to a schema whose type is inside
   `Pinned<T>` makes `expectTypeOf<PinnedContract>().toExtend<PinnedEngine>()` fail outright, since
   an optional contract field is not assignable to the engine's required one — the pin and an
   unconditional `.optional()` cannot both hold at once). Un-exclude and re-pin `walkForward` the
   release after the backfill lands. What `z.object` genuinely buys, on its own and without either
   of the above: tolerating a field _removed_, _renamed_, or a schema _rolled back_ to an older
   shape after a deploy — an unrecognised key left over from a newer write is dropped rather than
   rejecting the whole row. That is the honest scope of this relaxation; it does not extend to
   every nested schema (operations, fills, provenance, ...) — only the fields named here — and
   widening it further is a decision for whoever hits the next concrete case, not a blanket rule.
   A third option sits between a backfill and `.optional()`'s one-release exception: when a
   field's pre-change value is determined by construction — every row persisted before the field
   existed is unambiguously zero, empty or otherwise a fixed value, not genuinely missing data —
   the contracts mirror may give it `.default(<that value>)` instead, as `legSettlementSchema`
   does for `residualValue` (addendum below): the output type stays required (no `| undefined`
   leaking into code that reads it), the pin holds exactly as written (a schema with `.default()`
   still satisfies the same required field the pinned engine type declares), and no backfill
   migration or `.optional()` exception window is needed at all.

`backtestCheckpointSchema` keeps `z.strictObject`: a checkpoint is round-tripped within a single
run's own lifetime, resumed by the same or a very close engine version (`checkpoint_mismatch`
already handles a version bump by restarting), never read back across an arbitrary span of engine
history the way a completed run's `result` is.

## Addendum: `EvaluationRecord.reason`, a stable code alongside `detail` (2026-09-26, #80)

`EvaluationRecord.detail` was a free English sentence built ad hoc by `evaluate-strategy.ts`
(`"no candles for this instrument and timeframe"`, `"fixed_risk sizing is unsizeable against an
unbounded max loss"`, ...). `apps/web/src/modules/strategies/strings.ts` translated it to pt-BR by
matching that exact sentence, which is brittle: any wording change to the engine's prose silently
breaks the pt-BR translation with no compile-time signal. This addendum adds a required
`reason: EvaluationReason` field to `EvaluationRecord`, a closed vocabulary (`evaluationReasons`,
same pattern as `noteCodes`) with exactly one code per distinct detail sentence the engine emits;
where a sentence carries a value (`profit_target`/`stop_loss` in the zero-base message, the
sizing reason inside `sizingDetail`), the code names the situation and leaves the value out, the
same rule `#19 round 3 item 7`'s web-side prefix codes (`engine_error:`, `catchup_clamped:`)
already followed for details `evaluate-signals.ts` itself synthesizes outside the engine. `detail`
is unchanged — an English sentence, kept for logs and debugging, never translated by the UI going
forward. `reason` is additive to a frozen type (a new required field on an existing shape, not a
new method or a narrowed one), the same class of change #21/#23/#25/#26 above made to other frozen
types.

`apps/web` translates by `reason` now (`strings.ts`'s `reasonText`, an exhaustive
`Record<EvaluationReason, string | null>` — `null` for `signal`/`conditions_not_met`, which add
nothing beyond their own outcome label — that fails to typecheck if the engine ever adds a code the
web has not translated yet), and keeps the old exact-sentence
`evaluationDetailEn`/`evaluationDetailPtBR` maps (`detailFor`) as a fallback for any row with no
`reason`: the `evaluations` table's own `reason` column is nullable and no backfill was written for
the rows already on disk (`reason IS NULL`, `detail` still whatever English sentence the writing
engine version produced) — a stored evaluation row is an operational log entry, not a value the
owner audits or acts on twice, so leaving old rows exactly as they are and falling back to the
legacy string match for them was judged safe and proportionate; rewriting is available later if
that judgment changes. This fallback is not a one-time migration shim, though: the web-authored
codes `unknown_structure`, `engine_error:<code>`, `catchup_clamped:<count>` and
`unsatisfiable_collection:<collection>` stay unaffected by `reason` going forward too —
`evaluate-signals.ts` writes those directly into `detail` itself and always sets `reason: null`,
never having an `EvaluationRecord` to read a `reason` from in the first place — so `detailFor` keeps
serving every row that class of failure produces, not only the rows written before this addendum. A
follow-up issue to give the web's own failure codes a typed vocabulary of their own, so `detailFor`
can eventually be retired entirely, will be filed separately; this addendum does not build it.

`EvaluationRecord.detail` is now a pure function of `reason` for every record the engine itself
emits (`evaluate-strategy.ts`'s `sizingDetail`, `zeroBaseMessage`, and the fixed strings at each
`record(...)` call site all key off the same `reason` the call passes), so it carries no
information beyond what `reason` already carries for those rows. It stays for now only because
`apps/web`'s legacy fallback still needs an exact-sentence string to match for a pre-#80 row; it is
deprecated in favour of `reason` and slated for removal in a superseding revision once that fallback
is no longer needed.

The `evaluations.reason` column is plain `text`, validated by Zod (`evaluationReasonSchema`) on
read, with no CHECK constraint against `evaluationReasons`: its sibling `outcome` column already
follows that pattern, and a CHECK duplicating the engine's vocabulary into Postgres would force a
migration for every new reason with nothing in CI catching one left out.

## Addendum: `EvaluationRecord.detail` removed (2026-09-27, #133, see ADR-0039)

`EvaluationRecord.detail` is removed from the frozen block above; `ENGINE_VERSION` is not bumped.
ADR-0039 records the full reasoning (the field had been a pure function of `reason` since the
addendum just above, `apps/web` gained its own typed vocabulary for the outcomes it authors itself,
and the change-policy rule stated earlier in this document applies: `EvaluationRecord` is never
checkpointed or persisted as a JSON blob, so this is not a persistence-breaking shape change).

## Addendum: an option-premium B3 fee beside `b3FeeRate` (2026-09-27, #89, see ADR-0040)

The "Fills" rule that a single `b3FeeRate` covers every fill is superseded for option fills.
`CostModel` gains an optional `b3OptionFeeRate`, charged on an option fill's gross premium when the
cost model carries it; `b3FeeRate` stays the fee on every stock fill, including the stock delivered
at expiry or exercise. A cost model stored before ADR-0040 has no `b3OptionFeeRate` and keeps the
single-rate behavior, and its config digest is unchanged, so `ENGINE_VERSION` is not bumped under
the change policy stated earlier in this document.

## Addendum: report vocabularies mirrored in contracts (2026-09-27, #91)

The "persisted engine artifacts" addendum above left `notes` and `provenance` out of the two-way
compile-time pin because `noteSchema.code` and `provenanceSchema.pricingModel` were `z.string()`.
`packages/contracts` now mirrors `noteCodes`, `pricingModels`, `marketViewCollections` and
`truncationReasons` by value, `apps/web/src/modules/market-data/enum-drift.test.ts` fails the build
when either side changes alone, and `backtest-run-type-pin.test.ts` pins `notes` and `provenance`
both ways. Only `operations` stays one-directional, for the discriminated-union reason given above.
A new engine vocabulary member ships with its mirror in the same change, so a stored report never
meets a parser that does not know its codes.

## Addendum: metrics computed over observed sessions only; `ENGINE_VERSION` bumped to `0.3.0` (2026-09-27, #92, see ADR-0041)

`NoteCode`/`noteCodes` in the frozen block above gain `candle_less_sessions_excluded` and
`warm_up_sessions_excluded` (mirrored into `packages/contracts`'s `noteCodeSchema` per the #91
addendum above); `ENGINE_VERSION` moves from `"0.2.0"` to `"0.3.0"`. ADR-0041 records the full
reasoning: `runBacktest`'s checkpointed `BacktestState` gains `hasCandle: boolean[]` and
`firstTradableSession: SessionDate | null`, a persistence-breaking shape change under this
document's own change-policy rule (the same class #23 made for `SimulatedOperation
.residualSettledBy`). "Equity and metrics" above is amended: `sessions`, `sharpe`, `exposure` and
the `MIN_ANNUALIZED_SESSIONS` (126) threshold are now computed over the subsequence of period
sessions that carry a universe candle and fall on or after the strategy's own first tradable
session; `maxDrawdown` and `totalReturn` are computed over every session from the first tradable
session onward, gaps included (a gap's carried-forward mark is a real mark, and cash can move on an
unobserved session, e.g. a month-end tax deduction); `cagr`'s exponent counts that same
post-warm-up span, gaps included (calendar time passed even where no candle was observed), while
its base still reads the whole curve's final equity. See ADR-0041 for the full account, including
why `cagr`'s clock and `sessions`' count deliberately read different denominators.

## Addendum: a resumed chunk's calendar is kept identical outside the engine, not by `runBacktest` itself (2026-09-27, #90)

The `runBacktest` entry above states that "a resumed call's `view.calendar` must be the same
calendar the run started with (`market-data` builds it once from the shared reference data and
hands it to every chunk)". That sentence describes an intent, not an enforcement mechanism: the
engine itself never compares one chunk's `view.calendar` to the previous chunk's, and
`TradingSession` gains no `asOf` field to compare it by — the frozen block above is unchanged.

The identity is enforced by the caller. `apps/web`'s `run-chunk.ts` reloads the calendar on every
chunk (`market-data`'s `loadMarketViewWithCalendarVersion`, which returns the same view
`loadMarketView` would alongside the stamp below) and compares a
`calendarVersion` stamp — `max(as_of)` over the trading sessions the run's window loaded — against
the one it persisted on the run's first chunk, failing with `data_version_changed` on a mismatch
the same way it already does for `MarketView.dataVersion`. `calendarVersion` is deliberately kept
out of `dataVersion` itself: `trading_sessions.as_of` is a wall-clock stamp (moved by a real
open/close revision or a removed session, ADR-0017), not a session-close instant, and folding it into `dataVersion`'s
`max(asOf)` over market-data collections would let it dominate that max and mask a real revision to
a candle, corporate action, macro point or the option chain — the defect this addendum's own fix
corrected. `run-chunk.ts` persists `calendarVersion` in a column next to `dataVersion`
(`backtest_runs.calendar_version`, migration 0022); a run stamped before that column existed
carries `null` and is stamped, not failed, on its next chunk, mirroring `dataVersion`'s own
null-on-first-chunk behavior.

**A removed session**: `upsertTradingSessions` never deletes a row, which left a date that stopped
being a trading session in the calendar with its old `as_of`. ADR-0017's #183 addendum closes that:
the calendar step deletes a date its year no longer lists and re-stamps every surviving session, so
this addendum's `calendarVersion` comparison fails the run exactly as it does for a revised
session.

## Addendum: recursive indicators read over a fixed trailing window; `ENGINE_VERSION` bumped to `0.4.0` (2026-09-29, #239, see ADR-0048)

"Condition truncation per evaluation instant" above is amended for `ema`, `rsi` and `atr`: each
evaluation instant `c` reads them over a trailing window ending at `c`, not over every candle the
view holds before `c`, so the reading no longer depends on the call's `since` or on a backtest's
start. The window is `3 * length` candles for `ema` and `6 * length` for `rsi` and `atr` (the
"Indicators" warm-up and `dataWindow`'s "Warm-up multiplier" above move to the same counts, now in
`internal/indicator-warm-up.ts`), bounded by calendar sessions the way `dataWindow` walks them: the
ticker's candles from the earliest session that walk reaches from `c`, so a session without a
candle never pulls in an older one. A call without `since` whose latest candle predates `at`'s
session ends that window at `at` instead, the anchor `dataWindow` built the view from. `sma`,
`iv_rank`, the adjusted candle itself and `engine.indicators()` are unchanged.
For those three kinds the evaluator no longer reads the values of the per-ticker, per-factor-epoch
series the #58 addendum describes (the cache still computes and validates them); it recomputes each
reading over its window at the instant it is read (`sma`, `iv_rank` and the adjusted candle still
come from that cache).
`ENGINE_VERSION` moves from `"0.3.0"` to `"0.4.0"`. The change policy above gains a case: a bump
also tracks a change to how an existing indicator reading a condition acts on is computed, even with
no shape change, because stored signals and evaluations carry `engineVersion` in their provenance and
a re-evaluation of the same session must be able to tell a rule change from a data change. ADR-0038's
sizing fix changed no such reading and correctly did not bump. ADR-0048 records the reasoning and the
cost.

## Addendum: an `sma` reading needs its whole window of sessions; `ENGINE_VERSION` bumped to `0.5.0` (2026-09-29, #250, see ADR-0050)

The 0.4.0 addendum left `sma` reading the last `length` candles present before `c`. It now reads
them only when all `length` of them fall inside the window of `length` calendar sessions that
`dataWindow` walks back from the window's end (the same `earliestCandleSession` walk, the same end
rule); otherwise the reading is `null`. A session without a candle for the ticker therefore leaves
the SMA unread for as long as that session stays in its window, in a one-night run, a catch-up, a
re-evaluation and a backtest bar alike. `dataWindow`'s request for `sma` (`length` sessions) is
unchanged, as are `iv_rank` and `engine.indicators()`. Under the change policy's 0.4.0 case this
moves a reading conditions act on, so `ENGINE_VERSION` moves from `"0.4.0"` to `"0.5.0"`.

## Addendum: an `iv_rank` reading needs its whole window of sessions; `ENGINE_VERSION` bumped to `0.6.0` (2026-09-29, #254, see ADR-0051)

The 0.5.0 addendum left `iv_rank` ranking the last `lookbackSessions` IV points present at `c`. It
now reads the rank only when the oldest of those points falls inside the window of
`lookbackSessions` calendar sessions `dataWindow` walks back from the window's end for the IV index
(the same `earliestIvSession` walk, one session further while the anchor session is open, the same
end rule); otherwise the reading is `null`. `dataWindow`'s request for `iv_rank` is unchanged, as
is `engine.indicators()`. Under the change policy's 0.4.0 case this moves a reading conditions act
on, so `ENGINE_VERSION` moves from `"0.5.0"` to `"0.6.0"`.

## Addendum: a daily candle is identified by its session; `ENGINE_VERSION` bumped to `0.7.0` (2026-09-30, #38, see ADR-0055)

A `D1` candle is identified by `(ticker, session)`: at an instant `t`, a session reads its latest
version with `asOf <= t`, in the series slot its first version took. `evaluateStrategy` never
evaluates a restatement as an instant of its own: a catch-up evaluates each session at its first
version's `asOf`; a call without `since` reads the latest session's version visible at `at` and is
evaluated at the latest visible `asOf` of the ticker's daily rows. Every lookup that picks one row
per session (fills, marks, last-known closes, the underlying spot) reads the latest visible
version, so a restated view obeys I3. Intraday candles stay keyed by `asOf`, and the #58 cache is
kept for every ticker without a restated session. Under the change policy's 0.4.0 case this moves
readings conditions act on, so `ENGINE_VERSION` moves from `"0.6.0"` to `"0.7.0"`.

## Addendum: every leg rebases across a corporate action; option strikes derive when no listed epoch reflects it yet; `ENGINE_VERSION` bumped to `0.8.0` (2026-10-01, #69 part 2)

Part 1 of #69 (PR #268) gave `MarketView.optionSeries` one row per strike epoch per ticker and
`resolveSeries` the instant-aware lookup over them. This addendum is part 2: it removes the
stock-only gate the #23 round-2 batch and the "Known gap" note above left on corporate-action
rebasing, and gives the engine a way to price an option leg correctly even before an exchange gets
around to listing the adjusted series.

- **Every leg of an operation on underlying `U` rebases.** `legPnlCentavos`, the entry- and
  exit-fill resolvers, `computeMarkValue`, `evaluateNumericExitRule`'s current-premium read,
  `priceOperation`'s per-leg valuation, `markToMarket`'s existing-operation path and `score.ts`'s
  max-loss/pnl bases all key the corporate-action factor by `operation.underlying`, never by
  `leg.ticker`, and apply `splitFactorProduct`'s product of every factor visible in
  `(entryOrOpenedAt, at]` to a stock AND an option leg alike: `effectiveQuantity = quantity /
factor`, `effectiveEntryPrice = entryPrice * factor`. A listed option series itself still comes
  from the exchange exactly as adjusted (part 1's per-epoch `resolveSeries`); this rebasing is for
  the leg's own held quantity and cost basis, which a corporate action changes the same way it
  changes a stock leg's.
- **A dissolved leg is dropped, not refused.** Where the stock-only gate used to make a
  non-stock-ticketed corporate action an `invalid_input` refusal of the whole mark or score, a
  factor that dissolves a leg below one effective unit now drops that leg (note
  `less_than_one_effective_unit`) and continues pricing or scoring the rest of the operation,
  matching the existing stock-leg precedent instead of carving out a second rule for option legs.
- **New shared helper, `internal/option-strike.ts` — correctness round 2: the strike is a property
  of the series, not of the holding.** Round 1's entry-anchored rule (comparing the strike visible
  at the operation's own entry instant against the strike visible now) returned three BLOCKING
  correctness findings and the quant review's own X1/X2/X3 shapes below: an entry instant has
  nothing to do with which strike a listed series actually carries at a later read. The rule is now
  anchored purely on the series and the calendar, with no entry concept at all —
  `resolveOptionStrike(view, ticker, underlying, atSession, at)` (the `entrySession` parameter is
  gone) returns `{ series, strike, adjustment }`, where `adjustment` is `"none" | "derived" |
"unconfirmed"`:
  - `E` = the latest epoch of `ticker` visible at `at` (`resolveSeries`, part 1).
  - `through = min(atSession, E.expiry)` — correctness round 3 BLOCKING 2: every bound below
    compares against `through`, never the uncapped `atSession`. A factor ex-dated on the series'
    own last session can never get an epoch of its own, no matter how much later it is read (the
    series itself ceases to exist at that session); comparing against the uncapped read session
    instead made the same factor read `"derived"` on the expiry session itself but
    `"unconfirmed"` days later purely because the caller's own read instant moved — the strike
    must be stable across every read instant once the operation has stopped changing.
  - `W` = the underlying's visible factors (`asOf <= at`) whose `exDate` falls in
    `(session(E.asOf), through]`.
  - Every factor already reflected by a real strike transition is dropped first, one-to-one
    (correctness round 3 BLOCKING 1, replacing round 2's many-to-one `isFactorReflected`): walk
    every visible factor with `exDate <= through` — not just `W`, since an out-of-window factor
    can still be the one that actually claims a transition a later, in-window factor would
    otherwise be mistaken for — oldest `exDate` first, and let each claim the earliest
    not-yet-claimed transition between two consecutive visible epochs of the same ticker whose
    target strike equals its own source strike times the factor, rounded half-up to the cent
    (`round_half_up(P.strike * F.factor, 2) == Q.strike`). The original check compared a factor
    against _any_ earlier epoch, so a second, epoch-less factor identical to an already-reflected
    one (two repeated 2-for-1 splits, both factor `0.5` — the common B3 case) was silently
    credited with an event it did not produce, reading `"none"` forever instead of ever flagging
    the second split. One-to-one matching fixes this: the earliest factor always gets first claim
    on the transition that actually followed it. This is also what lets an ADR-0056 step-3 epoch
    — one backfilled with an `asOf` earlier than the real ex-date it reflects — be recognized as
    already-adjusted without comparing against any entry instant. Four refinements from
    correctness rounds 4-5 complete the rule:
    - a factor may claim transition `i` (`epochs[i - 1] -> epochs[i]`) only when its own `exDate`
      is strictly after `session(epochs[i - 1].asOf)` — an unrelated, chronologically earlier
      factor (e.g. a split of the underlying from years before this series even listed) cannot
      claim a transition it could not possibly have caused (round 4 BLOCKING 1);
    - two `optionSeries` rows sharing an exact `(ticker, asOf)` — a true data-integrity duplicate,
      never a re-listing — collapse to the single row `resolveSeries` itself would pick for that
      instant, before any transition is built, so the chain is a pure function of the row set,
      never of `MarketView.optionSeries`'s own array order (I3, round 4 BLOCKING 2);
    - the chain only ever includes epochs of the ticker's own `expiry` and `right`, so a reused B3
      ticker's unrelated, elapsed cycle can never join it (round 5 advisory 3);
    - a duplicated `(ticker, exDate)` corporate-action row is rejected outright as `invalid_input`
      (`corporateActionIntegrityError`), not collapsed — every quantity path
      (`splitFactorProduct`) multiplies every visible factor unconditionally, so a silent collapse
      agreeing with the strike path alone while every quantity path double-applies the same
      duplicate was worse than refusing the duplicate (round 5 BLOCKING 1; ADR-0013's own ordering
      constraints and the database's `primaryKey(ticker, exDate)` already treat it as one event).
  - If nothing is left in `W` after that filter, the strike is `E.strike` as read, `adjustment:
"none"`.
  - If everything left is ex-dated exactly on `through` itself — the one session where that
    session's own close-stamped epoch cannot exist yet — the engine derives: `E.strike` times the
    product of those factors, rounded half-up to the cent (`Decimal.ROUND_HALF_UP`), `adjustment:
"derived"`, noted `option_strike_derived_across_corporate_action`.
  - Otherwise (something left over is ex-dated strictly before `through`, with no epoch
    confirming it) the strike stays `E.strike` as read, `adjustment: "unconfirmed"`, noted
    `option_strike_unadjusted_across_corporate_action`: a genuine ingestion gap (the registry
    simply hasn't listed the adjusted series yet) and an already-correct, early-dated backfill
    (ADR-0056 step 2, "the latest strike under the registry's first sighting") read identically
    from here, so the strike is kept and flagged rather than guessed either way.
  - Quantity and entry-price rebasing (`splitFactorProduct`, below) are unaffected by this
    round and stay entry-anchored, as they always have — only the strike itself moves to a
    series-property rule. Every caller (`propose-settlement.ts`'s `settleLeg`,
    `price-operation.ts`'s per-leg valuation, `evaluate-strategy.ts`'s exit-rule bases,
    `score.ts`'s `buildEntryPricedLegs`, `run-backtest.ts`'s per-settlement note tracking) passes
    only `atSession`/`at`, with no entry instant to thread at all; `sessionAtOrBefore`
    (`internal/calendar.ts`, #58) still resolves a session from an instant.
  - **The one residual this rule leaves, accepted as-is** (pinned in `option-strike.test.ts`): a
    correctly backfilled, early-dated single epoch (ADR-0056 step 2) that nothing ever confirms
    with a later, un-backfilled epoch keeps the right strike forever but reads `"unconfirmed"`
    forever too — a false alarm the data alone cannot distinguish from a genuine gap. The
    source-side remedy, a follow-up and not made here: bound ADR-0056's own backfill step so a
    registry-sourced epoch's `asOf` never predates the corporate-action factor's own ex-date
    session open when a matching factor row exists, closing the ambiguity at the source instead of
    flagging around it here. Tracked as issue #272. Closed for underlyings with a recorded factor
    by ADR-0056's #272 addendum (`option_series_strikes.not_before`, migration 0045); a cycle the
    bound leaves alone (never traded, or traded before the ex-date) keeps this residual.
  - **A second residual, newly documented (correctness round 3, advisory 6): a non-split re-strike
    can coincide numerically with the one-to-one match.** A cash-dividend epoch (no factor of its
    own) can land, by coincidence, on exactly `round_half_up(P.strike * F, 2)` for some unrelated,
    genuinely unreflected factor `F`. Example: a dividend re-strike 27.19 -> 24.72, then a 10%
    bonus (`F = 0.90909...`) with no epoch of its own: `27.19 * F` also rounds to 24.72, so the
    bonus is wrongly read as already reflected (`"none"` instead of `"derived"`/`"unconfirmed"`).
    The data alone cannot distinguish a coincidence from a real match, and the band is one cent
    wide, so this is low-probability; accepted as-is, alongside the first residual, rather than
    fixed.
- **`proposeSettlement`'s fill quantity stays nominal.** Only the strike is split-adjusted by this
  addendum; a proposed fill's `quantity` is still `leg.quantity`, the real portfolio's own nominal
  holding. Rebasing a real position's recorded quantity across a corporate action is a follow-up for
  ADR-0021's hand-adjusted holdings, not changed here. Tracked as issue #271.
- **Further follow-ups, not made here.** `resolveLegSelection` and `impliedVolatilityIndex` both
  still read a leg's or a series' strike as listed, never through `resolveOptionStrike`, so a
  selection or an IV-index point built across a corporate action can disagree with a priced leg's
  own adjusted strike (issue #270). `runBacktest`'s own mark can compare a stale pre-split price
  against an already-rebased post-split quantity on the same session a split takes effect (issue
  #273). The implied-volatility index itself is not recomputed across a corporate action, a gap the
  owner has accepted as-is for now (issue #275).
- **`option_strike_unadjusted_across_corporate_action` is repurposed, not legacy.** Correctness
  round 2 brings it back into active use with a new meaning: "this strike may not reflect a
  corporate action" (`adjustment: "unconfirmed"` above), fired whenever a factor is ex-dated before
  the read session with no epoch of its own confirming the strike reflects it. The other note,
  `option_strike_derived_across_corporate_action`, now fires only for the narrower `"derived"`
  case — a factor ex-dated exactly on the read session itself, applied with confidence since that
  session's own epoch cannot exist yet. Where each note is attached differs by caller, not a single
  "run-wide" shape: `priceOperation`/`markToMarket` attach it per `LegValuation`, on the leg whose
  strike it actually adjusted; `proposeSettlement` attaches it per settlement proposal; `score`
  attaches each code at most once per scored result (`STRIKE_ADJUSTMENT_CODES`, deduped by code,
  `notes.ts`); `runBacktest` rolls at least one leg-level occurrence up into one note per code on
  `BacktestRun.notes`, run-wide, since the frozen `createStrategyEvaluator` return has no per-leg
  note slot to attach it to instead — issue #269 tracks giving it one, so a report panel can show
  which leg or operation the note actually came from rather than only that the run saw one.
- **Exercise and assignment rebase too, capped at the leg's own expiry.** An exercised or assigned
  option leg becomes a real stock trade; its rebased `effectiveQuantity` floors to a whole share
  count for the real fill (a trade cannot execute a fraction of a share), and any fractional
  residue left over is cash-settled immediately at the same strike, mirroring the residue
  `resolvePendingExitFills` already carries for a stock-leg exit. The full, unrounded
  `effectiveQuantity` — not the floored trade quantity — still feeds the aggregate
  `buyQty`/`sellQty`/`buyCost`/`sellProceeds` bucketing average-cost and residual-position tracking
  already use, so a settlement nets correctly against a stock leg in the same operation (a collar,
  a covered call) or produces the correct residual stock position when there is none. An option
  ceases to exist at its own listed expiry, so `mark-to-market.ts`'s quantity-rebasing window for a
  non-stock leg is capped at `min(atSession, operation.expiry)` the same way the strike's own
  derivation window is — a corporate action ex-dated after expiry rebases whatever stock position
  the exercise or assignment produced, never the option leg itself (review round 1 repro 1: a
  factor ex-dated three sessions after expiry otherwise inflated a settled call's unrealized P&L by
  its full notional).
- **`score.ts`'s `settlementPnl` applies its own `effectiveEntry`/`effectiveQuantity`, capped the
  same way.** `settlementPnl` (score.ts:356–357) computes its own factor-rebased entry price and
  quantity for each settled leg, independent of whatever rebasing `buildEntryPricedLegs` applied
  earlier in the same call — not "on top of" it, since the two serve different purposes (entry-side
  basis versus settlement-side pnl). Before review round 1, this factor's window ran through
  `min(expiry, horizon)` for every leg, including option legs, so a factor ex-dated after an
  option's own expiry still rebased its settled intrinsic value a second time; the window is now
  capped at `expiry` for every outcome except `"kept"` (a stock leg, which has no expiry of its own
  and rebases all the way to the horizon instead) — repro 2: the same shape as repro 1, one session
  earlier, inflating a settled call's pnl by its own notional instead of zeroing it.
- **Property I8** (`invariants/i8-split-invariant-settlement.property.test.ts`; filed under I8, not
  I5, since this catalog's own I5 is reserved for "Numeric discipline"): a split on the underlying
  does not change an option leg's economic P&L beyond the derived strike's own cent rounding, for a
  long call, a long put, a short (assigned) put, and a covered call across a non-whole-reciprocal
  split (3-for-2, factor 2/3, which leaves a genuine fractional residue on both its stock and
  option legs). Fixed example (B3's own 2024 BBAS3 2-for-1, ex-date 2024-04-16): 100 BBASD350 calls
  bought at R$1.00, strike 27.19, split factor 0.5, settling weeks later through a real listed
  epoch of 13.60 (27.19 × 0.5 = 13.595, rounded half-up to 13.60) — correctness round 2's rule only
  derives with confidence on the ex-date's own session, so by the time a real backtest settles, the
  registry's own epoch is what every fixture here relies on, exactly as real B3 data would by
  settlement — underlying closes at 14.50 at expiry: pnl = 200 × (14.50 − 13.60) − 100 × 1.00 =
  R$80.00; the same fixture's epoch dated at the ex-date's own close, and separately backfilled
  before the ex-date per ADR-0056's own step 3, both reach the exact same R$80.00, never
  re-deriving on top of it. The never-split twin (same relative move, pre-split
  scale: close 29.00, strike unchanged at 27.19):
  pnl = 100 × (29.00 − 27.19) − 100 × 1.00 = R$81.00. The R$1.00 gap is exactly the strike's own
  half-cent rounding (27.19 × 0.5 = 13.595) over 200 effective shares. A `fast-check` property
  generalizes the same identity over a long call, a long put and a short (assigned) put, any split
  factor whose reciprocal is a whole number (no fractional-residue noise), any strike, premium and
  quantity, against a closed-form expected pnl. A separate, concrete example — rather than a
  generalized property, since a bare option leg's own two-layer residue settlement (the real,
  floored exercise cash-settled at the strike; the aggregate residual cash-settled at the
  underlying's close) makes a single closed-form intractable — covers the non-whole-reciprocal
  3-for-2 case through a covered call instead, whose 1:1 stock/option ratio rebases both legs by
  the same factor and nets the residue to exactly zero, checked against the run's own
  cash-conservation identity (`Σ op.pnl == finalCash - initialCapital`) rather than a hand-derived
  number.
- **Golden backtests** (`invariants/__golden__/*.json`, `backtest-golden.test.ts`) move only on
  `engineVersion`; none of the four fixtures' own corporate-action, option or non-option scenarios
  happen to exercise an epoch-less post-split option leg, so no other field in any of the four
  files changed. Updated deliberately via `vitest run src/invariants/backtest-golden.test.ts -u`,
  then diffed to confirm.

Under the change policy's `0.4.0` case this changes what settlement, mark and scoring compute for
an operation with an option leg across a corporate action — a correctness fix to a previously
disclosed known gap, not merely an additive field — so `ENGINE_VERSION` moves from `"0.7.0"` to
`"0.8.0"`.

## Addendum: leg selection and the IV index read the corporate-action-adjusted strike too; `ENGINE_VERSION` bumped to `0.9.0` (2026-10-01, #270)

The 0.8.0 addendum above left two callers on the stock-only-era rule as a disclosed follow-up
(issue #270): `resolveLegSelection` and `computeImpliedVolatilityIndex` both still read a
candidate's `series.strike` straight off the latest visible epoch, never through
`resolveOptionStrike`. On an ex-date session with no new epoch yet (`resolveOptionStrike`'s
`"derived"` case), a moneyness-, nearest-strike- or delta-based leg selection, and the ATM series a
30-day IV-index bracket solves against, could pick or weight a series at its pre-event strike —
the same session a priced leg's own valuation (`price-operation.ts`, `propose-settlement.ts`,
already routed through `resolveOptionStrike` since 0.8.0) would have used the adjusted one. The
impact was bounded to that one ex-date session, since ingestion writes a new strike epoch at the
session's own close (ADR-0056).

- **`internal/option-strike.ts` gains a shared, memoized resolver, `createOptionStrikeResolver(view,
underlying, atSession, at): StrikeResolver`.** A `StrikeResolver` is `(series: OptionSeries) =>
ResolveOptionStrikeResult`, the same shape `resolveOptionStrike` already returns, cached per
  ticker so a caller comparing many candidates of the same underlying at the same read instant
  resolves each one once rather than once per comparison.
- **`resolveLegSelection`'s three comparison helpers — `nearestSeriesByStrike`,
  `nearestSeriesByAbsDelta`, `seriesAtStrike` — take a `StrikeResolver` and compare each
  candidate's own resolved strike, never `series.strike` directly.** `nearestSeriesByAbsDelta` also
  passes the resolved strike to `priceOptionLeg`, so the delta a straddle or a delta-targeted leg is
  selected on matches the strike it will actually be priced at. Each helper's return type changes
  from a bare `OptionSeries | null` to a result that can carry `resolveOptionStrike`'s own error (an
  invalid, non-positive corporate-action factor), propagated up through `resolveLegSelection` the
  same way every other failure path already is. The returned `ResolvedStructureLeg.series` is
  unchanged — still the listed `OptionSeries` row, raw strike included; only the _comparison_ used
  to choose it reads the adjusted value, since the leg's own valuation re-resolves the strike anyway
  the next time `price-operation.ts` or `propose-settlement.ts` reads it.
- **`computeImpliedVolatilityIndex`'s `nearestByStrike` and `solveAtmVolatility` do the same**:
  the ATM call/put nearest the forward is chosen by resolved strike, and the implied-volatility
  solve itself uses the resolved strike as `k`, not the raw listed one. `ImpliedVolatilityIndex`
  already carries a `notes: Note[]` field (used today for `iv_index_not_bracketed`); no new field or
  interface is added. Instead, the existing `option_strike_derived_across_corporate_action` /
  `option_strike_unadjusted_across_corporate_action` notes are reused and deduped by code, the same
  dedup `score.ts` already applies (`anyDerived`/`anyUnconfirmed` booleans rolled up across both legs
  of both brackets into at most one note of each code on the point).
- **Issue #275 (recomputing stored IV index points) is untouched.** This addendum fixes how a point
  is computed when `computeImpliedVolatilityIndex` runs; it does not recompute or migrate any
  already-persisted `ImpliedVolatilityIndexPoint` row, and no ingestion code in `apps/web` changed.
- **The equidistance tie-break moved to the resolved strike too (review round 1 BLOCKING 1).**
  `resolve-series.ts`'s shared `isEarlierByStrikeThenTicker` took two `OptionSeries` and compared
  `.strike` directly; every one of its three call sites now resolves each candidate's own strike
  first and passes the two resolved `DecimalString`s alongside the two series, so a tie on distance
  breaks on the lower _resolved_ strike, then the lexicographically earlier ticker — not the lower
  raw one. Repro that failed round 1: a 0.5 factor ex-dated on the evaluation session, `PETR4CA`
  (raw 90, derived 45) and `PETR4CB` (raw 55, listed that same session already reflecting the
  split, so `"none"`, 55 as listed) both land exactly 5.00 from a 50.00 nearest-strike target; the
  raw-strike tie-break picked `PETR4CB` (the lower _raw_ number) in both array orders, when the
  lower _resolved_ strike, and therefore the correct pick, is `PETR4CA`.
- **`degenerate_strikes` is evaluated on the resolved strikes, by construction of the fix above —
  two legs can collapse onto one _effective_ strike even when their raw listed ones differ.** A
  1.01/1.02 penny pair, both halved by the same 0.5 factor, both round half-up to 0.51: before this
  addendum this would have resolved as two distinct strikes (1.01, 1.02) and priced as a spread with
  a one-cent edge that does not actually exist once the factor is read; after it, the same pair is
  refused as `degenerate_strikes`, matching how a true one-strike duplicate was always refused.
- **`seriesAtStrike`'s fallback path (the second leg of a shared-rank straddle, resolved after the
  first leg's own delta or nearest-strike pick) already compared each candidate's own resolved
  strike from this addendum's first pass; review round 1 (BLOCKING 2) added a straddle-shaped test
  pinning it** (`PETR4CALL`/`PETR4PUT`, same raw strike, same factor, the losing right resolved
  through the fallback against the winning right's own resolved target).
- **Golden backtests** move only on `engineVersion` (`vitest run
src/invariants/backtest-golden.test.ts -u`, diffed to confirm): none of the four fixtures'
  scenarios exercise leg selection or the IV index across an epoch-less post-split option, so no
  other field in any of the four files changed.

Under the change policy's `0.4.0` case this changes what a leg-selection rule or the IV index
computes for a series with no listed epoch yet reflecting a corporate action ex-dated on the read
session — a correctness fix to a previously disclosed known gap (`ENGINE_VERSION` `0.8.0`'s own
addendum, "Further follow-ups, not made here"), not merely an additive field — so `ENGINE_VERSION`
moves from `"0.8.0"` to `"0.9.0"`.

## Addendum: a stale mark rescales across the corporate action it predates; `ENGINE_VERSION` bumped to `0.10.0` (2026-10-01, #273)

The #69 part 2 addendum above flagged this as a known follow-up: `runBacktest`'s own mark
(`computeMarkValue`, the daily equity point) and its period-end sweep (`closePeriodEnd`) each read
a leg's `lastKnownLegPrice` — the stale-mark carry-forward ADR-0014 Q42 already allows for an
untraded series — without checking whether a corporate action ex-dated since that price's own
session had already moved the leg's effective quantity (`corporateActionFactorThrough`, Q51) off
the scale that stale price was quoted on. A stock leg illiquid across a split, or (since #69) an
option series illiquid across one, read its last trade at the pre-action scale while its quantity
was already rebased to the post-action one — the mark or period-end close came out off by the
factor, silently.

- **Fix: rescale, don't just flag.** `lastKnownLegPrice` now compares the resolved row's own
  `session` against the session being marked; a match (the common case, a series trading every
  day) is unchanged. A stale row — its own session strictly before the mark session — is rescaled
  by `corporateActionFactorThrough(operation.underlying, row.session, markSession, visibleAt)`,
  the same shared helper (`splitFactorProduct`) and the same `operation.underlying` keying every
  other leg rebase in this file already uses, just anchored at the stale price's own session
  instead of the operation's `openedAt`. This is the one new call site; no other caller of
  `lastKnownLegPrice` changes.
- **Reuse, not a new rebasing rule.** `price-operation.ts`'s `valueOneLeg` already detects this
  same situation for a _fresh_ proposal — a stale market price whose session predates a visible
  corporate-action ex-date — but only to suppress solving implied volatility from it
  (`suppressStaleImpliedVolatility`, note `stale_price_across_corporate_action`); it has no held
  quantity to rebase against and so never rescales the price itself. `runBacktest` has both a held
  quantity and the exact split-factor machinery (`corporateActionFactorThrough`) the #69 part 2
  addendum already built for the same underlying's other legs, so the fix calls that, rather than
  inventing a second way to measure "does a factor fall between these two sessions".
- **One run-wide note, the same roll-up as the two strike-adjustment notes.** `BacktestState`
  gains `stalePriceRescaledAcrossCorporateActionNoted`, set the first time
  `lastKnownLegPrice` actually rescales (a resolved factor product not equal to 1), and rolled up
  into one `STALE_MARK_RESCALED_ACROSS_CORPORATE_ACTION_NOTE` (`internal/notes.ts`) on
  `BacktestRun.notes` at the end of the run — reusing the existing `stale_price_across_corporate_action`
  code (shared with `option-pricing.ts`'s IV-suppression note; a different message, since there the
  consequence is "the solve was skipped" and here it is "the mark was rescaled"), never a new
  `NoteCode`.
- **No change to entry/exit fills or to `legPnlCentavos`'s own `effectiveEntryPrice` rebasing.**
  Both already compare prices read fresh at their own session (`legFillPrice`'s `rowOnSession`,
  never `lastKnownLegPrice`) or rebase a recorded `entryPrice`, not a live mark; neither carries
  the staleness this fix addresses.
- **Golden fixtures.** None of `backtest-golden.test.ts`'s four scenarios happen to combine an
  illiquid gap with a corporate action at the exact session a mark would read across it, so no
  `__golden__/*.json` fixture changed beyond its own `engineVersion` field (regenerated via
  `vitest run src/invariants/backtest-golden.test.ts -u`, then diffed to confirm).
- **Review round 1: three findings, all fixed in the same version.**
  - _Correctness/quant BLOCKING._ The rescaled price was rounded to `PRICE_SCALE` before the
    caller multiplied it by its own effective quantity (`toDecimalString`), manufacturing or
    dropping P&L the unrounded multiplication never would (a 10.05 stale close rescaled by 0.5
    read "5.03", not the exact 5.025). Fixed by keeping the rescaled value at full `decimal.js`
    precision (`toDecimalStringAtLeastScale`, the same helper `propose-settlement.ts` uses for the
    same reason) all the way through to the caller's own rounding at the end of its own
    computation. Pinned by two tests: an odd-centavo stale close under a clean 0.5 factor, and a
    repeating-decimal factor (`0.333333`) whose mark and `legPnlCentavos`'s own rebased entry price
    must land on the identical product of the identical stale price and the identical factor.
  - _Architecture BLOCKING._ ADR-0014 owns Q42/Q51; this ADR's own `runBacktest` section already
    pointed at them without restating the rule. ADR-0014 now carries the rule itself, under a new
    bullet amending Q51 (mirroring the #69 part 2 bullet's own shape) and a one-line cross-reference
    under Q42, and reconciles its own `score.ts` sentence (below).
  - _Quant/correctness/spec/architecture, in scope now: the pending-settlement residual._
    `pending.residualQuantity`/`residualAvgCostCentavos` are frozen at the expiry session's own
    scale (built once, when the exercise/assignment trade happens) and are a held position like
    any other this file rebases — but neither the residual's own fill
    (`resolvePendingSettlementResidualFills`), its daily mark (`computeMarkValue`) nor its
    period-end mark (`closePeriodEnd`) rebased them across a corporate action ex-dated since
    expiry. Fixed the same two ways every other leg in this file already is: quantity ÷ factor,
    average cost × factor, over `(pending.expirySession, markOrCloseSession]`
    (`corporateActionFactorThrough`, unchanged). The real fill floors the rebased quantity to a
    whole share, cash-settling the fractional residue immediately at that same fill's price
    (mirroring `resolvePendingExitFills`'s own stock-leg residue), with the pnl computed from the
    full unrounded rebased quantity, not the floored trade count — the identical pattern Q51
    already specifies for a stock-leg exit and an exercised option leg. A factor that blows the
    rebased residual past a safe integer is `invalid_input`, the same guard every other quantity
    rebase in this file already carries.
    `resolvePendingSettlementResidualFills` is now `Result<void>` (was `void`) to report it; its
    one call site checks the result. The daily/period-end mark additionally routes the residual's
    own price through the same stale-mark rescale above (`lastKnownRescaledPrice`, factored out of
    `lastKnownLegPrice` so both a leg and a bare underlying ticker can share it) — the in-code
    comment above `lastKnownLegPrice` previously claimed "a settlement's own residual valuation"
    already read the same instant through the same mechanism; before this round that was an
    overclaim (the residual mark went through plain `lastKnownClose`, no rescale), now it is true.
    Three tests: a residual closed the next session under a clean 0.5 factor ex-dated exactly that
    session (fill quantity, price and `op.pnl` all land on the rebased scale); a non-whole-reciprocal
    factor (`0.6666666667`) on the residual leaving a fractional share cash-settled instead of
    rounded away; and a factor that blows the rebased residual past a safe integer, `invalid_input`,
    never a thrown exception (surfaced during this round's own TDD pass: the first micro-factor
    tried, `1e-15`, was itself still a safe integer once inverted and produced an uncaught
    `toCentavos` invariant failure further downstream — the same `1e-16` magnitude the pre-existing
    exercised-leg analogue already uses was needed to actually trip the guard before that downstream
    arithmetic is ever reached).
  - _`score.ts` has the identical gap in its own horizon mark._ `markLegsToHorizon` and
    `settlementPnl`'s `"kept"` branch both already flag a stale mark (`staleMarkNote`) but never
    rescaled it, the same bug as `runBacktest`'s pre-fix `lastKnownLegPrice`, reached from the
    scoring path ADR-0014 Q54 describes. New helper `rescaleStaleMark` (score.ts), built on the
    file's own existing `legSplitFactor` (the same `splitFactorProduct` primitive, already shared
    with `runBacktest`'s `corporateActionFactorThrough` and `mark-to-market.ts`'s own rebasing),
    anchored at the stale session the same way. One test: an odd-centavo stale close under a 0.5
    factor, asserting the exact rescaled pnl.

Under the change policy's `0.4.0` case this changes what `runBacktest` marks or closes an open
position at for a leg whose stale price predates a visible corporate action — a correctness fix to
a previously disclosed known gap (#69 part 2's own addendum named it directly), not merely an
additive field — so `ENGINE_VERSION` moves from `"0.9.0"` (the #270 addendum above) to `"0.10.0"`.

## Addendum: an exit-rule base's own strike-adjustment note rolls up into the run's notes too; `ENGINE_VERSION` bumped to `0.11.0` (2026-10-01, #269)

The #69 part 2 addendum above ("`option_strike_unadjusted_across_corporate_action` is repurposed,
not legacy") named this gap directly and tracked it as issue #269: `priceOperation`/`markToMarket`
attach a leg's own strike-adjustment note to its `LegValuation`, `proposeSettlement` attaches it per
settlement proposal, `score` dedupes it onto its own scored result, and `runBacktest` already rolls
a settlement-side occurrence up into one run-wide note per code (`optionStrikeDerivedAcrossCorporateActionNoted`
/ `optionStrikeUnconfirmedAcrossCorporateActionNoted` on its checkpointed `BacktestState`, surfaced
as `OPTION_STRIKE_DERIVED_NOTE`/`OPTION_STRIKE_UNCONFIRMED_NOTE` on `BacktestRun.notes`) — but an
exit-rule base or an exit-rule current-side pricing (`evaluate-strategy.ts`'s
`computeExitRuleBases`/`evaluateNumericExitRule`, both already priced through `price-operation.ts`'s
`priceLegsAt`) priced the identical adjusted strike on every session an option-legged operation was
open and simply discarded its own `LegValuation.notes`. A run whose every operation exited by a
`profit_target`/`stop_loss` exit rule before expiry — never reaching settlement — could therefore
price every leg on a derived or unconfirmed strike and still report no note at all.

- **The least invasive route, not a frozen-interface change.** `createStrategyEvaluator`'s own
  return type, `StrategyEvaluator = (call) => Result<Pick<Evaluation, "signals" | "evaluations">>`,
  is declared in `internal/evaluate-strategy.ts` and never re-exported from `api.ts`: it is private
  to the engine, not part of the frozen interface this ADR fences. Widening its `Pick` to add
  `"notes"` — the same key `Evaluation` (a frozen type) already carries — costs nothing against
  ADR-0013 and needs no superseding ADR of its own; only the addendum the issue itself asked for.
  `computeExitRuleBases` and `evaluateNumericExitRule` each now return the `OPTION_STRIKE_DERIVED_NOTE`/
  `OPTION_STRIKE_UNCONFIRMED_NOTE` codes present on their own `priceLegsAt` call's leg valuations
  (`strikeAdjustmentNotesOf(legs: readonly Pick<LegValuation, "notes">[])`, a new shared helper in
  `internal/notes.ts` — moved there, not left private to `evaluate-strategy.ts`, so `run-backtest.ts`
  can call the identical dedup for its own entry-fill path below rather than re-implement it — deduped
  by code, mirroring `score.ts`'s own `anyDerived`/`anyUnconfirmed` pattern); the evaluator's closure
  collects every code it sees across every op and every instant a call visits into one `Set`, and
  returns at most one note per code, same as every other roll-up site this note pair already has.
- **An accepted entry proposal's own strike adjustment rolls up too, not only an exit-rule base's.**
  `priceOperation`'s own per-leg valuation already carried the note on an option entry's proposal
  (`Signal.proposal.pricing.legs[i].notes`, since the #69 part 2 addendum); nothing before this
  addendum ever read it back out. `createStrategyEvaluator`'s own closure deliberately does **not**
  fold an entry proposal's notes into its shared `Set` next to the exit-rule-base ones: its result is
  read by two callers with different rules for what counts — the public `evaluateStrategy` below,
  which has no concept of a caller still refusing the proposed signal, and `runBacktest`, which can
  (a limit breach, an exhausted retry count) and must never roll a code up for a proposal that was
  never actually accepted into a fill. Each caller therefore applies `strikeAdjustmentNotesOf` to the
  entry signal's own `proposal.pricing.legs` itself, at the point each one's own rule is satisfied.
- **The public `evaluateStrategy` gains real notes too, not by a type change.** `Evaluation.notes`
  already existed on the frozen type but `evaluateStrategy` hard-coded it to `[]`; this addendum
  replaces that with `createStrategyEvaluator`'s own exit-rule-base notes merged, unconditionally,
  with `strikeAdjustmentNotesOf` applied over every proposed `"entry"` signal's own
  `proposal.pricing.legs` (there is no accept/reject step inside this function to gate on). This is a
  behavior change — the same session evaluated before and after this fix can now return a non-empty
  `notes` where it used to return none — not a shape change, so it needs no second ADR entry of its
  own, but it is exactly the kind of change the `0.4.0` case above tracks.
- **`runBacktest` reuses its existing two flags, not a third pair.** `queueNextSignals`'s and the
  final-session catch-up `evaluate()` call's own exit-rule-base `notes` feed into a new
  `rollExitRuleStrikeNotes` helper, which sets the same `optionStrikeDerivedAcrossCorporateActionNoted`
  / `optionStrikeUnconfirmedAcrossCorporateActionNoted` checkpointed flags the settlement path
  already sets; the same helper is called a second time, on acceptance into a pending entry — right
  where the proposal is actually written into `state.pendingEntries`, over
  `strikeAdjustmentNotesOf(signal.proposal.pricing.legs)`, after the limit-breach refusal above it (a
  limit-breached proposal is never priced into anything the run goes on to hold, so it never reaches
  this line at all). This is acceptance into the queue, not a confirmed fill:
  `resolvePendingEntryFills` only resolves the actual fill a session later, and a queued proposal that
  is retried and finally abandoned (`finalizeMissedEntry("no_trades")`, once `retryCount` reaches 3)
  without ever filling still left its note rolled up on an earlier, accepted attempt — deliberately
  conservative (over-warning on an attempt that never filled, rather than risk a silent drop on one
  that did), not tightened to "only once filled" here. The run only needs to know a strike was ever
  derived or left unconfirmed somewhere in its life, not which caller first noticed it, so one pair of
  flags and one note per code on `BacktestRun.notes` (unchanged shape) serves every caller.
  `BacktestCheckpoint`'s own schema is
  unchanged: no new field, so a resumed chunk started on `"0.10.0"` is still refused by the existing
  `engineVersion` checkpoint guard, the same way every prior bump in this ADR already is.
- **`runBacktest`'s own daily mark and period-end sweep need no roll-up at all.** `computeMarkValue`
  and `closePeriodEnd` value every leg through `lastKnownLegPrice`/`lastKnownRescaledPrice` — the
  series' own last traded price, rescaled by the split factor (#273) — and never call
  `resolveOptionStrike` or read a strike anywhere in that path (an option's own market price needs no
  strike to look up by ticker); there is no `LegValuation` and no strike-adjustment note on that path
  to roll up, so neither function changed here.
- **`score.ts`/the public `evaluateStrategy`'s sibling checked for the same gap.** `score.ts` already
  dedupes `OPTION_STRIKE_DERIVED_NOTE`/`OPTION_STRIKE_UNCONFIRMED_NOTE` onto its own scored result
  (`STRIKE_ADJUSTMENT_CODES`, since the #69 part 2 addendum); it has no exit-rule-base pricing path of
  its own to leak the note from, so no further change was needed there.
- **Tests.** Three `run-backtest.test.ts` cases and three `evaluate-strategy.test.ts` cases pin the
  gap directly. Against `runBacktest`: an option-legged operation that exits by `profit_target`
  before its own expiry, with a split ex-dated exactly on the session an exit-rule base is priced at
  (the `"derived"` case) and, separately, a split ex-dated on an earlier session with no epoch ever
  confirming it while the operation is still held (the `"unconfirmed"` case); and an operation whose
  entry proposal alone is priced across a split ex-dated exactly on the entry session, with a second
  epoch listed moments later that makes every subsequent exit-rule base read `"none"` — proving the
  note survives on the run even once nothing still in flight would re-derive it. Against the public
  `evaluateStrategy` directly: the same `"derived"`/`"unconfirmed"` exit-rule-base shapes with an
  open operation passed in `openOperations` and no backtest loop at all, and an entry proposal alone
  (no open operation) priced across a split ex-dated on the entry session. All six assert `notes`
  contains the corresponding code; all six failed before this fix (an empty `notes` array either way)
  and pass after it.
- **Golden backtests** move only on `engineVersion` (`vitest run src/invariants/backtest-golden.test.ts
-u`, diffed to confirm): none of the four fixtures' own scenarios close an option-legged operation by
  exit rule, or open one, while a corporate-action-adjusted strike is in play, so no other field in
  any of the four files changed.

Under the change policy's `0.4.0` case this changes what `runBacktest` and the public
`evaluateStrategy` report in `notes` for an option-legged operation priced across a corporate action
while held — a correctness fix to a previously disclosed known gap (#69 part 2's own addendum named
it directly as issue #269), not merely an additive field — so `ENGINE_VERSION` moves from `"0.10.0"`
(the #273 addendum above) to `"0.11.0"`.

## Addendum: `LegSettlement.residualValue` (#271); `ENGINE_VERSION` bumped to `0.12.0`

`proposeSettlement`'s exercise/assignment fill previously moved the leg's nominal `quantity` — the
count the operation's ledger was opened with — rather than the effective, post-split count a real
B3 exercise or assignment actually delivers (ADR-0014 Q51 rebases everything else about a leg
across a corporate action; this one fill was the gap). Fixing that means a corporate-action factor
that does not evenly divide the nominal quantity leaves a fractional effective unit that can never
actually trade.

- **`residualValue: Centavos`**, added to all three `LegSettlement` variants (`kept`,
  `exercised`/`expired_worthless`, `assigned`/`expired_worthless`), carries that fractional unit's
  own cash value — signed, a sale positive, a purchase negative — cash-settled rather than rounded
  away, the same residue a stock-leg exit or a backtest exercise/assignment already cash-settles
  (ADR-0014 Q51). Zero for a leg whose factor divides evenly (including the ordinary factor-of-1
  case) and always zero for a `kept` stock leg, which never settles.
- **`less_than_one_effective_unit` is reused, not a new `NoteCode`.** When a factor leaves a leg
  with less than one effective unit to actually exercise or assign, `fills` comes back empty and
  the full value lands in `residualValue`; `proposeSettlement` flags this with the same note code
  `runBacktest`'s own expiry handling already uses for the identical situation, rather than
  inventing a second code for "a fill that never happened."
- **Shared truncation core.** `rebaseExerciseFillUnits` (this fill) and `runBacktest`'s
  pending-settlement residual (`resolvePendingSettlementResidualFills`, #273) both turn a
  corporate-action-rebased, not-necessarily-integer quantity into whole units plus a fractional
  remainder's cash value; both now call one `truncateToWholeUnits` (`propose-settlement.ts`) so
  neither can drift from the other. It truncates toward zero and takes the caller's own
  `onUnsafeInteger` error, since each caller names its own ticker and path.

Under the change policy, `SimulatedOperation.settlement` is a checkpointed and persisted artifact
(`BacktestRun.operations[].settlement`, stored `jsonb`) whose shape changed — the same case as
#23 (`"0.1.0"` to `"0.2.0"` for `residualSettledBy`), not merely an additive field on a type
nothing persists. `ENGINE_VERSION` moves from `"0.11.0"` (the #269 addendum above) to `"0.12.0"`.

Persisted reads: `packages/contracts`' `legSettlementSchema` mirror (ADR-0013 "persisted engine
artifacts" addendum) defaults `residualValue` to `0` rather than requiring a backfill migration —
a run persisted before this change never had a residual by construction, so a stored settlement
entry missing the key is semantically zero, not missing data. `backtest-run-type-pin.test.ts`'s
existing `operations` exclusion (an engine-side addition is not pinned bidirectionally) covers
this without any change to that test.

## Addendum: stale marks across a split, remaining paths (#279); `ENGINE_VERSION` bumped to `0.13.0`

#273 rescaled a carried-forward, pre-ex-date price in `runBacktest`'s mark and `score`'s horizon
mark. #279 closes the remaining paths:

- **`markToMarket`** rescales a leg's stale market price (`LegValuation.stale`, or a residue-only
  leg's own resolved price) by the factors over `(stale session, through]`, where `through` is
  the leg's own rebase window (the mark session, capped at the option's expiry). The rescale is
  shared with `score` through `rescaleStalePrice` (`split-factor.ts`). Only `unrealizedPnl`
  changes; `pricing.legs[].price` still reports the price as it traded. The operation's notes
  carry `stale_price_across_corporate_action` once when a rescale happened.
- **`score`** now emits `stale_price_across_corporate_action` (deduplicated) when it rescales a
  horizon mark, beside the per-leg `stale_price` note.
- **`runBacktest`'s mark** (open legs and a pending settlement's residual) refuses a factor that
  blows the effective unit count past a safe integer with `invalid_input`, the same refusal the
  fill path already returns, instead of throwing in `toCentavos` on a zero-volume session.
- **`ResidualSettledBy` gains `"cash"`**: a pending residual a later grouping dissolves below one
  share writes no fill and is wholly cash-settled; it was labelled `"trade"`. It still counts as
  a settled result in the metrics. Persisted runs keep opening: `packages/contracts` widens the
  enum, and stored `"trade"`, `"period_end"` and `null` values parse unchanged.

The marks and a persisted artifact's value set changed, so `ENGINE_VERSION` moves from `"0.12.0"`
to `"0.13.0"`.

## Addendum: `assetReading` (2026-10-13, #304, see ADR-0059)

An eleventh method, `assetReading(input: AssetReadingInput): Promise<Result<AssetReading>>`, reads
one ticker's trend, momentum, range, implied volatility and option liquidity at an instant, each as
a plain label from this project's own default thresholds (ADR-0059 has the full rationale and
every threshold's source). New types: `AssetReadingInput`, `AssetReading`,
`AssetReadingThresholds`, the `assetReadingThresholds` const, and five label vocabularies with
their `as const` arrays — `TrendLabel`/`trendLabels`, `MomentumLabel`/`momentumLabels`,
`RangeLabel`/`rangeLabels`, `ImpliedVolatilityLabel`/`impliedVolatilityLabels`,
`OptionLiquidityLabel`/`optionLiquidityLabels`. Nothing it returns is checkpointed or persisted, so
`ENGINE_VERSION` does not move.

## Addendum: index options carry a price factor; `ENGINE_VERSION` bumped to `0.14.0` (#307, see ADR-0063)

An index option (B3 quotes it in index points, not reais) is priced on the same model, but its
stored premium is already reais per contract while spot/strike stay in points. `OptionSeries`
gains two optional fields: `priceFactor` (absent = 1 for every equity option), converting only at
the seam where a premium or a model value meets spot/strike (unconverted spot/strike/delta/gamma,
divided money outputs otherwise); and `settlementStyle` (absent = `"physical"`), since B3
cash-settles every index option (there is no underlying to deliver). See ADR-0063 for the full
rule, the rejected alternative and the `settlementStyle`/`priceFactor` consistency rule `settleLeg`
enforces.

Both `OptionSeries` fields are themselves optional inputs that default to the pre-existing
behavior and need no bump on their own (the same reasoning the #273/#279 addenda above already
apply to an optional input). But `LegSettlement` gains `cashSettlementValue: Centavos | null` on
all three variants, and `SimulatedOperation.settlement`/`pendingSettlements[].settlement` are the
same checkpointed, persisted artifact (`BacktestRun.operations[].settlement`, stored `jsonb`) the
`residualValue` addendum (#271) already bumped for — a shape change to a persisted artifact, not
merely an additive field on a type nothing persists, the exact precedent that moved `"0.11.0"` to
`"0.12.0"` there. `ENGINE_VERSION` moves from `"0.13.0"` (the #279 addendum above) to `"0.14.0"`.

Persisted reads: `packages/contracts`' `legSettlementSchema` mirror defaults `cashSettlementValue`
to `null` (the `residualValue` default-`0` precedent, #271 addendum above) — a run persisted
before this change never had a cash-settled leg by construction. `backtest-run-type-pin.test.ts`'s
existing `operations` exclusion covers this without any change to that test.

## Addendum: the stale scale beyond unrealized P&L; `ENGINE_VERSION` bumped to `0.15.0` (2026-10-21, #285)

Follow-ups to the #279 addendum, which rescaled only `unrealizedPnl`:

- **The spot.** `priceLegsAt` (markToMarket, `priceOperation`'s concrete legs, evaluateStrategy)
  and `priceOperation`'s selection path read the underlying's spot with the session its candle
  came from (`resolveUnderlyingSpotReading`; a quote carries none) and rescale a spot carried
  forward from before an ex-date by the factors over `(spot session, session of at]`. Fair value,
  implied volatility, greeks and the payoff samples now read the same scale as the derived strike
  and the rebased quantity. `OperationPricing.spot` reports the rescaled spot, the one the model
  used.
- **The pricing aggregates.** `valueOneLeg` rescales a stale leg premium over the same window
  before `netPremium`, the payoff, `breakEvens`, `maxLoss`/`maxGain` and `limitBreaches`
  multiply it by the leg's quantity. `LegValuation.price` still reports the price as it traded.
  An option leg's implied-volatility solve is suppressed exactly when that rescale applies (a
  window whose factors multiply to 1 no longer suppresses it). The operation's notes carry
  `stale_price_across_corporate_action` once when either rescale applies; no new note code.
- **One window.** `runBacktest`'s stale mark delegates the multiply-and-flag to
  `rescaleStalePrice`, now the only place `(stale session, through]` is measured. A `through` of
  null (no session for the reading instant) rescales nothing.
- **A centavos bound.** A corrupt factor around 1e-12 leaves a safe unit count whose centavos at
  its price pass a safe integer, which `toCentavos` threw on. `isSafeGrossCentavos` and
  `isSafeCentavosAmount` (`fill-pricing.ts`) refuse it with `invalid_input` wherever a rebased
  amount is about to reach `toCentavos`:
  - `runBacktest`: the entry and exit fills, the mark and a pending residual's mark (which
    `closePeriodEnd` reads at the same prices on the same session), `truncateToWholeUnits` (a
    pending residual's fill, an exercise or assignment fill) and a cash-settled leg's rebased
    cash flow at expiry (`view.corporateActions`).
  - `proposeSettlement`: the same `truncateToWholeUnits` check and a cash-settled leg's rebased
    cash flow (`operation.legs[i]`).
  - `markToMarket` (and `priceOperation`): `valueLegs` bounds the sum over legs of
    `quantity x (premium + the largest underlying a payoff is sampled at / the leg's price
factor)`, an upper bound on the net premium, every payoff sample and `maxLoss`/`maxGain`
    (`operations[i].legs[j]`), and each operation's unrealized P&L is checked before conversion
    (`operations[i]`).

  Like the unit-count bound, each bounds one leg, fill or operation, not a sum across them.

- **Not yet covered (follow-ups).** `score` (the payoff grid centre), the implied-volatility
  index, delta-based strike selection and quotes (which carry no session) still read an
  unrescaled spot or premium (#343; the #343 addendum closes all but `score`, which needs no
  change). `score`'s `computeOperationMaxLoss` calls `computePayoffProfile` directly, so it has
  no centavos bound and a 1e-12 factor on a single stock leg still throws there (#344; fixed, see
  the #344 addendum below). `evaluateNumericExitRule` has a confirmed stale-scale double rescale
  (#342). Summed centavos (the mark value, cash) are not bounded yet (#344; fixed, see the #344
  addendum below).
- **Resuming across a version needs no change.** `runBacktest` already refuses a checkpoint whose
  `engineVersion` differs from `ENGINE_VERSION` with `checkpoint_mismatch`
  (`engineVersion:<expected>` / `engineVersion:<received>`) before it compares the config digest,
  so `configDigest` stays a digest of `BacktestConfig` alone.

Marks and pricing outputs change for a stale price or spot across a split, so `ENGINE_VERSION`
moves from `"0.14.0"` to `"0.15.0"`.

## Addendum: a stale premium in a numeric exit rule; `ENGINE_VERSION` bumped to `0.16.0` (2026-10-22, #342)

`evaluateNumericExitRule` divides a leg's current premium by the factor product over
`(openedAt, session]` to compare it with the entry price. `LegValuation.price` is the price as it
traded, so a premium carried from before an ex-date was already on the pre-split scale and that
division rescaled it a second time: a long call entered at 2.50, untraded on a 2:1 ex-date, read
5.00 and fired `profit_target` on a phantom +100%; a reverse split fired `stop_loss` on a phantom
loss. The premium now goes through `rescaleStalePrice` over `(stale session, session]` first, so a
stale print gives the same outcome as the same trade printed on the post-split scale. This closes
the #342 item of the #285 addendum's follow-ups.

Exit signals change for a stale premium across a split, so `ENGINE_VERSION` moves from `"0.15.0"`
to `"0.16.0"`.

## Addendum: the remaining readers on one scale; `ENGINE_VERSION` bumped to `0.17.0` (2026-10-22, #343)

The #285 addendum listed readers that still mixed a pre-split spot or premium with post-split
strikes. Each now reads one scale:

- **A quote's session.** A quote carries no session of its own; it is now the calendar session at
  or before its `asOf`. `resolveLegMarketPrice` flags a mid or last quote from an earlier session
  `stale`, as it already did for a close, and `resolveUnderlyingSpotReading` names that session, so
  a day-old quote carried past an ex-date is rescaled like a carried candle. A quote before the
  calendar's first session has no session and is not rescaled.
- **One candle for the spot and a stock leg.** The spot took the last of two daily candles sharing
  an `asOf` and a stock leg's close took the first, so one pricing call could read two closes for
  the same ticker. Both now read the spot's selector (`lastVisibleByAsOfString`). A stock leg is
  the underlying itself, so its stale window is the spot's and the spot's rescale refuses a
  non-positive factor first.
- **The implied-volatility index.** It reads the spot through
  `resolveUnderlyingSpotOnSessionScale` (moved from `price-operation.ts` to
  `resolve-market-price.ts`, now shared) and leaves out an ATM premium last traded before an
  ex-date, as `valueOneLeg` suppresses its implied-volatility solve. An index built from a
  rescaled spot or with a premium left out carries `stale_price_across_corporate_action`.
- **Delta-based strike selection.** It reads each candidate's premium with the session of `at` and
  suppresses the implied-volatility solve exactly when `rescaleStalePrice` finds a factor over
  `(stale session, session of at]`, so a series whose only print predates the ex-date is not
  selectable by delta, the same as a series with no print.
- **`score` is left as it is.** `computeOperationMaxLoss` still reads the unrescaled spot, which
  only places the payoff's coarse samples. `score` discards them, and `maxLoss` is the minimum
  over zero and the strikes plus the slope at infinity, so the spot cannot change any `score`
  output.

The IV index, delta selection and a quote-led stale flag change, so `ENGINE_VERSION` moves from
`"0.16.0"` to `"0.17.0"`.

## Addendum: summed centavos are bounded too (2026-10-22, #344)

The #285 addendum bounded each leg, fill and operation before `toCentavos`, not a sum across them,
and left `score`'s `computeOperationMaxLoss` without a bound. Both now return `invalid_input` where
they threw:

- **One payoff bound.** `firstLegPastCentavosBound` (`price-operation.ts`) is the bound
  `valueLegs` already applied, extracted. `score` checks its entry-priced legs with it before
  `computePayoffProfile` (`operation.legs[j]`).
- **`score` P&L.** The taken operation's P&L (realized fills priced at their own fill price, plus
  the marked or settled remainder) and the counterfactual's P&L (marked, settled, or realized at
  an exit fill) are checked before conversion (`view.corporateActions`); the max-loss bound does
  not cover a fill priced above the horizon spot.
- **`runBacktest` totals.** The mark of every open leg and pending residual is summed as a
  `Decimal`, and every total that reaches `toCentavos` (an operation's P&L at an exit, a settlement
  or the period end, a month's three tax bases, cash, and cash plus the mark) goes through one
  checked conversion. A total past a safe integer is recorded as 0 and flags the run; the session
  refuses it as `invalid_input` (`view.corporateActions`) right after its equity point, before
  anything is reported or checkpointed. `state.cash` stays a `number` (it is checkpointed), so a
  cash total that passes a safe integer and comes back within one session is not caught; it takes
  two offsetting amounts past 2^53 centavos in the same session.
- **`markToMarket` totals.** Each position's value and unrealized P&L (`positions[i]`) and the
  portfolio's equity and unrealized P&L totals (`positions`) are checked before conversion.

No successful output changes while every partial sum stays a safe integer (the `Decimal` mark sum
then equals the `number` sum, and the goldens are unchanged; a `number` sum that crossed 2^53 and
came back lost precision the `Decimal` sum keeps, which takes legs worth tens of trillions of
reais); only inputs that used to throw now return `invalid_input`. `ENGINE_VERSION` therefore stays where it is.

## Addendum: `dividendYields` stays empty for B3 options (2026-10-23, #81, ADR-0070)

B3 options are dividend-protected: their strikes fall by each cash distribution on its ex-date,
which the strike epochs of ADR-0056 already carry. Their fair value is the `q = 0` value, so
`apps/web` fills no `dividendYields`. `resolveDividendYield` and its `dividend_yield_defaulted`
note are unchanged, and the note now reads as the model's choice, not a missing input. The
collection stays in the interface for an unprotected option, should the app ever price one.

## Addendum: a T+0 payoff curve; `ENGINE_VERSION` bumped to `0.18.0` (2026-10-31, see ADR-0077)

`OperationPricing` gains `payoffNow?: PayoffPoint[] | null`: the operation's P&L at `at`,
mark-to-model, each option leg at the Black-Scholes value its own fair value used with the
underlying moved to the sample, a stock leg at the sample itself, each against the leg's premium
in that pricing (its given price, else its market price, else its fair value). It is sampled at
every underlying `payoff` samples plus a grid one percent of spot apart over 0.8x to 1.2x of spot,
extended to the farthest strike or break-even with a step that widens past that core so the grid
stays within 120 points. It is `null` for an operation with no option leg and when any option leg
has no model value (no volatility, a solve that did not converge, or an expiry already passed).
The field is optional because pricing stored before this change lacks it and because
`markToMarket` leaves it off (its legs' premiums are the current marks, not the user's entries, and
nothing reads it there); every other pricing the engine returns carries it.
Signals' proposals are persisted, so `ENGINE_VERSION` moves from `"0.17.0"` to `"0.18.0"`. The four
backtest goldens change only by that version and, in `catch-up-evaluation.json`, the new field on
each proposal (`null`: those proposals are stock-only).

## Addendum: `adjustment_not_applied`; `ENGINE_VERSION` bumped to `0.19.0` (2026-11-20, #377, part 1 of #376)

`unsupportedAdjustmentRuleKinds` (`roll`) and `capabilities().adjustmentRules = []` already say a
roll rule is not implemented, but `runBacktest` never read `StrategyDefinition.adjustments` at all:
a strategy that declared one backtested silently as if it had never been rolled, and the report
read as though the roll had been exercised. `createStrategyEvaluator`'s own coherence check (a
roll is meaningless for a stock-only structure) and `unsupportedAdjustmentRuleKinds` are both
unchanged — rolling itself still needs its own settlement-and-reopen semantics, tracked separately
— this addendum only makes the gap visible.

`NoteCode` gains `adjustment_not_applied` (`notes.ts`'s `ADJUSTMENT_NOT_APPLIED_NOTE`, mirrored by
`noteCodeSchema`). `runBacktest` pushes it onto `BacktestRun.notes` exactly once, after every other
note, when `config.strategy.definition.adjustments.length > 0` — regardless of how many rules the
strategy declares, the same one-note-per-run shape every other run-wide note in this file already
has. `evaluateStrategy` (daily/intraday evaluation, the signal inbox) is untouched: the note is a
property of a _run report_, not of a single evaluation instant, and the issue scoped it to
`runBacktest` alone.

- **`runBacktest` does not refuse with `unsupported` (`adjustmentRules`, `roll`), unlike
  `markToMarket`/`proposeSettlement` (the #21 addendum above).** `unsupported` is reserved for a
  call that cannot produce a result at all without the unimplemented kind, the same reading the
  #16 addendum above gives `timeframe !== "D1"` (a restriction this ticket imposes, not grounds
  for `unsupported`, "the wrong code here"). A roll rule is different again from both: it is a
  genuine, capabilities-reported gap (`capabilities().adjustmentRules = []`), but `runBacktest` can
  still produce a result without applying it — a valid run of the declared structure, held without
  rolling, same as before this issue, just no longer silent about it. Refusing outright would also
  stop every already-saved strategy that carries a roll rule from backtesting at all, for a gap
  the strategy's other rules (entry, exit, sizing) have nothing to do with. `markToMarket` and
  `proposeSettlement` have no such "held as is" fallback — a roll is the entire ask of those two
  calls — so `unsupported` is the right code there and stays unchanged; `runBacktest` instead
  degrades to a note, the shape this file's "Anything else that can go wrong is a `null` field with
  a `Note`" sentence (Error union, above) already describes for every other partial, non-fatal gap.

A run whose strategy declares no adjustment is bit-for-bit unchanged (none of the four backtest
goldens carries an `adjustments` rule, so none of their `notes` arrays gains the new code; they
still change by `ENGINE_VERSION` alone, `"0.18.0"` to `"0.19.0"`, same as every prior version-only
addendum above). A run whose strategy does declare one now carries one more note than it used to:
the only persisted-artifact shape change this addendum makes.

## Addendum: `runBacktest` executes `roll`; `ENGINE_VERSION` bumped to `0.20.0` (2026-11-21, #383, part 7 of #376)

The #377 addendum above made the gap visible; this one closes it. `runBacktest` now reads a roll
rule's own `when`/`expiry`/`strikes` fields (`AdjustmentRule`, already shipped by the contracts
schema — nothing here needed a new field on it) the same way it already reads an exit rule's:
evaluated per open operation, per session, against that session's own visible data. Firing closes
the operation (fills, costs, slippage, B3 fees, exactly the path an exit already takes) and opens a
new one at the series `resolveLegSelection` picks for the rule's `expiry`/`strikes` at that same
session, using the strategy's structure for role/side/ratio — the same function and the same
leg-selection rule the strategy's own entry already uses, just pointed at the roll rule's own
selection instead of the definition's. The closed operation's `closeReason` is
`{ kind: "rolled", toOperationId }`; the new operation's `rolledFrom` is the closed operation's id.
Both fields were already part of `Operation`/`CloseReason` (added, unused, by #377 part 1) —
reserved exactly for this.

- **`evaluateStrategy` itself now emits `adjust` signals, not just `runBacktest`'s own report.**
  A roll rule's `when` is evaluated by `evaluateStrategy` for every open operation passed to it,
  the same per-session, per-operation evaluation its exit rules already get; firing produces a
  `Signal` of kind `"adjust"` carrying the resolved successor's legs, the same shape an `"entry"`
  signal's own `proposal` already takes. `runBacktest` is simply the first caller that acts on it
  by actually filling the roll; the inbox-facing signal exists independently of that, the same way
  an `"exit"` signal already does.
- **Target resolution mirrors ADR-0080, not the real-portfolio roll it describes.** ADR-0080 rolls
  a real position leg by leg to the next monthly expiry, nearest strike, by hand. A backtested
  roll has no hand on it: it resolves the new legs by calling `resolveLegSelection` with the roll
  rule's own `expiry`/`strikes`, the same call `evaluateStrategy`'s entry path and its exit-rule
  bases already make for the strategy's own `strikes`/`expiry` fields. Same right, same side, same
  ratio per leg, because the structure is unchanged by a roll — only the series each option leg
  resolves to changes. A stock leg is never closed or reopened by a roll; it carries forward with
  its cost basis and quantity rebased by whatever corporate-action factor applies between the two
  sessions (the same rebasing convention every other stale-leg carry-forward in this engine already
  uses, ADR-0014 Q51), exactly as ADR-0080 already states for the manual case. If no series matches
  the rule's own selection at that session (an empty expiry window, or every candidate collapsing
  onto a degenerate strike), the operation is held without rolling and the run carries a new note,
  `roll_no_series_match` (`ROLL_NO_SERIES_MATCH_NOTE`) — never a silent skip, never a hard refusal;
  `runBacktest` still produces a valid run of the declared structure, same as the #377 addendum's
  own "held as is" reading of a roll gap.
- **A rolled-into operation's exit-rule bases are its own entry, not inherited from the operation
  it replaced (ADR-0014 Q50 extended).** The new operation is primed through the same entry-fill
  path as any other open; its `profit_target`/`stop_loss` bases are computed against its own entry
  price the first time an exit rule reads them, never against the closed operation's. A roll is a
  fresh position economically (a new series, usually a new strike), so a base carried over from the
  old one would compare today's premium against a price that was never paid for what is now held.
  The carried-forward stock leg is the one deliberate exception: its own cost basis moves into the
  successor's `entryCosts` unchanged, not reset to zero, because the
  covered call's stock leg never actually re-entered — a profit_target or stop_loss on the
  successor still measures against the whole position's own combined basis, stock and option leg
  together, the same single-position reading ADR-0080 already gives a hand-rolled covered call.
- **Roll beats settlement when both are live on the same session; otherwise settlement wins.** A
  roll's own `when` (typically `days_before_expiry`) fires before expiry by construction, so in the
  ordinary case there is nothing left to settle once it fires — the operation is already closed and
  reopened days before its series would ever reach expiry. The two can still coincide at the edges:
  a `when` that fires at `businessDays: 1` queues a roll on the session right before expiry, whose
  fill attempt (`resolvePendingRollFills`) then lands on the expiry session itself, immediately
  after pending exits and strictly before expiring operations are settled
  (`resolveExpiringOperations`) — the same ordering the loop already gives exits over settlement,
  so the roll wins the race and the operation never reaches settlement at all. A `when` of
  `businessDays: 0`, by contrast, never races anything: `queueNextSignals` (where a roll's own
  `when` is ever evaluated) runs after `resolveExpiringOperations` within the same session, so an
  operation whose series expires that same session is already gone from `openOperations` by the
  time a `businessDays: 0` rule would have fired for it — settlement wins by construction, not by
  resolving a tie. A rule that never fires before its own series actually expires settles the same
  way, for the unrelated reason that no pending roll was ever queued for it to fill.
- **`capabilities().adjustmentRules` now reports `roll`; `unsupportedAdjustmentRuleKinds` is empty.**
  `implementedAdjustmentRuleKinds`/`unsupportedAdjustmentRuleKinds` in `vocabularies.ts` follow the
  same split `implementedExitRuleKinds`/`unsupportedExitRuleKinds` already established, and the
  same conformance test (`capabilities.conformance.test.ts`) now asserts the adjustment pair
  together covers every `AdjustmentRule["kind"]` the contracts schema declares, exactly as it
  already does for exit rules.
- **`NoteCode` gains `roll_no_series_match` and `roll_refused_limit_breach`, and retires
  `adjustment_not_applied`.** The #377 note had no reason to keep firing once `runBacktest`
  actually executes a roll when one is possible; keeping it emitted would have meant two codes
  answering the same "was my roll rule honored" question, one of them now almost always
  misleading. It is retired, not dropped: `runBacktest` never emits it from `0.20.0` on, but the
  code stays in `NoteCode`/`noteCodes` (the frozen block's own comment on it) so a `backtest_runs`
  row persisted before this version still parses — the additive path the change policy already
  gives a shape nothing stops emitting outright but stops being the shape new rows take.
  `roll_no_series_match` is strictly narrower: it fires only for the two gaps rolling itself
  cannot paper over — an empty selection, or a corporate-action factor that groups a leg below
  one effective unit (the next bullet) — at the session the rule's `when` fired, the same shape
  every other partial, non-fatal gap in this file already degrades to a note for.
- **A grouping that leaves a leg under one effective unit holds the operation without rolling,
  never `invalid_input`.** Checked for every leg (stock or option) at both the signal
  (`evaluateStrategy`'s own `resolveRollTarget`) and the fill (`runBacktest`'s
  `resolvePendingRollFills`, before either loop that would otherwise start moving cash for the
  close or the open): a factor this aggressive is not a corrupt factor, only one too aggressive
  for this leg's own size to survive a roll, the same `roll_no_series_match` degrade an empty
  selection already gets, never a path naming `openOperations[?]`, which a backtest's own pending
  roll never actually has. `invalid_input` stays reserved for a genuinely corrupt factor — one
  that overflows a safe integer or a safe centavos amount outright, not merely one that rounds a
  leg to zero.
  `roll_refused_limit_breach` (`ROLL_REFUSED_LIMIT_BREACH_NOTE`) is new for this addendum too: under
  `limits: "enforce"`, a roll whose successor would breach the risk profile is refused the same way
  an entry already is, and the held operation carries this note rather than rolling into a breach
  (ADR-0014 Q39 extended, below). The breach itself is checkpointed on the pending roll, not only on
  the run-wide note: `PendingRoll.limitBreaches: LimitBreach[]` carries the successor's own breaches
  (same shape a pending entry's `limitBreaches` already does) from the signal that queued the roll
  through to the fill that actually rolls onto `BacktestRun.limitBreaches` with the fill's own
  session and ticker, the same two-step roll a pending entry's own breach already takes.
- **The enforce check runs at the signal that queues the roll, not at the fill that executes it**,
  matching a pending entry's own breach check. A risk profile is read off the
  session the roll's `when` fires, against that session's own equity; if the operation's own equity
  or the underlying's price has moved by the fill session, the successor's actual fill is never
  re-checked against the risk profile a second time — the same timing a pending entry's own
  `limit_breach` refusal already has (`queueNextSignals` above, not `resolvePendingEntryFills`).
- **A roll's own `expiry` window excludes the held operation's current expiry.**
  `resolveRollTarget` filters `view.optionSeries` to `series.expiry > heldExpiry` before ever
  calling `resolveLegSelection`, so a roll rule never rolls an operation into itself or into the
  past every session its `when` keeps firing: a roll rule whose own `expiry`
  window would otherwise admit the operation's own series, or an earlier one, is restricted to a
  strictly later one. A roll rule written to roll into the _same_ expiry at a different strike
  (a strike-only roll with no calendar move) is therefore never satisfiable — `no_series_match`
  every time it fires, by this filter alone, never by the strike selection itself finding nothing.
  The strategy author's own remedy is the same one two different-but-coincident expiries already
  need: declare the roll's `expiry` window to start strictly after the held structure's, even by
  one session.

A run whose strategy declares no adjustment, or whose roll rule's `when` never fires inside the
backtested period, is bit-for-bit unchanged by this addendum (the four pinned backtest goldens
carry no `adjustments` rule, so they change by `ENGINE_VERSION` alone, `"0.19.0"` to `"0.20.0"`,
same as every prior version-only addendum above). A run whose roll does fire now carries two closed
operations and one open one where it used to carry a single operation straight through to
settlement or period end — the shape change this addendum makes, exercised by a new golden fixture
(`runBacktest — roll adjustments executed (#383)`, `run-backtest.test.ts`) with hand-verified fills,
costs, slippage and taxes; by two property tests of its own (`roll-adjustment.property.test.ts`)
checking the roll obeys the engine's no-look-ahead invariant and that its cash flows scale linearly
with the strategy's sizing capital; and by roll-specific cases added to the three existing
invariant property suites (`i1-future-blind.property.test.ts`, `i2-chunk-invariance.property.test.ts`
and `i7-prefix-consistency.property.test.ts`, via a shared `rollBacktestFixtureArbitrary`) checking
the roll obeys no-look-ahead, chunk-invariance and prefix-consistency the same way every other
fixture in those suites already must.

## Addendum: a model-implied probability of profit; `ENGINE_VERSION` bumped to `0.21.0` (2026-11-21, ADR-0082)

`OperationPricing` gains `probabilityOfProfit?: ProbabilityOfProfit | null`: the model-implied
probability that the operation's expiry payoff is strictly positive, under a lognormal terminal
price for the underlying with the risk-neutral drift (`r` from the CDI, `q` the dividend yield,
both already on the artifact) and one `sigma` taken from the option leg(s) whose strike sits
nearest spot (an average when tied, the next-nearest leg with a model when the nearest one has
none). `ProbabilityOfProfit.probability` is reported at a new `PROBABILITY_SCALE = 4`, the
precision its break-even inputs (rounded to the cent) support — I5's scale list above is amended
to add it. `volatility` is the sigma used (`RATIO_SCALE`) and `volatilityFrom` the tickers it came
from, de-duplicated and sorted ascending.

The field is `null` with no option leg, when no option leg carries a model, when the option legs'
`timeToExpiryYears` differ, at `T = 0`, or when any leg's premium defaulted to zero for want of a
price or a fair value. It is computed and omitted exactly where `payoffNow` already is (the
ADR-0077 addendum above, `ENGINE_VERSION` 0.18.0): carried by every `priceOperation` result and
every entry/adjust signal's proposal, omitted from `markToMarket`'s pricing (marks, not entries)
and from `evaluateStrategy`'s own internal exit-rule and roll-target pricing. ADR-0082 is the full
account, including the model, the reference values it was tested against and the UI consequence.

`suggestions.pricing`, the research ideas' `pricing` and `signals.proposal` persist
`OperationPricing` as `jsonb`, so this is a shape change to a persisted artifact: `ENGINE_VERSION`
moves from `"0.20.0"` to `"0.21.0"`. The four backtest goldens change only by that version and, in
`catch-up-evaluation.json`, the new field on each stock-only proposal (`null`).

## Addendum: forex rules: `forexCalendar`, `priceForexOperation`, `markForexAccount` (2026-12-02, #413, see ADR-0088)

Three methods join `Engine`, so its eleven methods become fourteen:
`forexCalendar(input: ForexCalendarInput): Result<ForexCalendar>`, synchronous and in-process for
the reason `dataWindow` is, with no provenance because it reads no data;
`priceForexOperation(input: PriceForexOperationInput): Promise<Result<ForexOperationPricing>>`;
and `markForexAccount(input: MarkForexAccountInput): Promise<Result<ForexAccountValuation>>`.
ADR-0088 holds the rules, their references and the reasons behind them.

New types: `ForexCandleSlot`, `ForexCalendarInput`, `ForexCalendar`, `AccountMoney` (an integer
`MinorUnits` count of the account currency's minor unit, never `Centavos`), `ForexConversionStep`,
`ForexMargin`, `ForexSpread`, `PriceForexOperationInput`, `ForexOperationPricing`,
`ForexOperation`, `MarkForexAccountInput`, `ForexSwapAccrual`, `ForexOperationValuation` and
`ForexAccountValuation`, plus three closed vocabularies with their `as const` arrays:
`ForexMarginSource`/`forexMarginSources`, `ForexSpreadSource`/`forexSpreadSources` and
`ForexSizeLimit`/`forexSizeLimits`. The vocabulary a user or a provider configures (`ForexPair`,
`ForexAccountCurrency`, `ForexInstrument`, `ForexAccount`, `ForexSize` and the rest) is Zod in
`packages/contracts/src/forex.ts`, and `api.ts` imports its types only. Every forex default lives
once, in the `forexDefaults` const, the way `assetReadingThresholds` does. `NoteCode` gains
`spread_not_modeled` and `swap_not_modeled`, appended at the end of `noteCodes` and mirrored in
contracts' `noteCodeSchema` and the web's note strings; `stale_price` and `no_market_price` are
reused with their existing meaning. `Capabilities` is unchanged.

The two view-reading methods follow the frozen shape: one `MarketView`, an `at`, the
`row.asOf <= at` visibility rule (a swap booking at rollover `r` reads `row.asOf <= r`), `null`
plus a `Note` for a per-item gap, and `Provenance` on the artifact, whose `truncated` reports the
view's candles and quotes against the referenced instruments of ADR-0088 section 5. They never
read `view.calendar`: sessions, stale readings and rollovers come from the rule of ADR-0088
section 1, so a wrong or empty calendar cannot bend a forex figure. A repeated candle
`(ticker, timeframe, asOf)` or quote `(ticker, asOf)` is `invalid_input`, which keeps I3. I1, I3
and I4 are asserted for both methods in `forex-view-invariants.property.test.ts`.

`ENGINE_VERSION` stays `0.21.0`. Nothing checkpointed or persisted changes shape, which is the only
thing a bump tracks under the change policy above, and `assetReading` set the precedent for a new
method. No B3 path reads anything new, so the B3 goldens and any paused backtest are untouched.

I5 gains the forex scales of ADR-0088 section 3 (amended in the list above): every `MinorUnits` is
an integer; a forex price is reported at its instrument's pipette scale, or at its own scale when
finer, and is never rounded to `PRICE_SCALE`; pips at scale 1 and lots at scale 2, or their own
scale when finer; leverage at scale 2; every other forex ratio (margin rate, margin level,
reward-to-risk, fraction, stop-out level) at `RATIO_SCALE`. The forex half of I5 is asserted in
`forex-view-invariants.property.test.ts`.

## Addendum: forex indicators at the pair's scale: `IndicatorsInput.instrument` (2026-12-03, #414, see ADR-0089)

`IndicatorsInput` gains an optional `instrument?: ForexInstrument`. When present, its `pair` must
equal `ticker` (else `invalid_input` at `instrument.pair`), the pair's visible candles are held to
ADR-0088's candle rule through `forexViewError` at the input's `at`, `iv_rank` is `invalid_input`
(a pair has no implied-volatility index), and every price-unit output is rounded to the pair's
pipette scale instead of `PRICE_SCALE`; `rsi` and `adx` keep `RATIO_SCALE`. Without it nothing
changes, byte for byte. The method count and `ENGINE_VERSION` are unchanged, and the forex half of
I5 is asserted for `indicators` in `forex-view-invariants.property.test.ts`.

## Addendum: the forex backtest: `runForexBacktest` (2026-12-03, #414, see ADR-0089)

A fifteenth method joins `Engine`:
`runForexBacktest(input: RunForexBacktestInput): Promise<Result<ForexBacktestRun>>`, one call
over one `MarketView` that walks a pair's bars at a forex strategy's timeframe (section 5 of
ADR-0089) and returns the whole run. It has no checkpoint and no `seed`: a run is bounded by an
indicator work budget, a period bound and `MAX_FOREX_BACKTEST_BARS` (all engine-enforced, ADR-0089
section 5) instead of chunked, since chunking would add resume state to this interface for a run
the budget keeps under the route's `maxDuration`; and the loop draws no random number. ADR-0089 holds
the rules, their references and the reasons behind them.

New types, spelled as ADR-0089 section 4 gives them: `ForexStrategyVersion`,
`ForexBacktestConfig`, `RunForexBacktestInput`, `ForexMissedEntry`, `ForexSimulatedOperation`,
`ForexEquityPoint`, `ForexBacktestMetrics`, `ForexWalkForwardWindow`, `ForexSignalLevel`,
`ForexEntrySignal` and `ForexBacktestRun`, plus three closed vocabularies with their `as const`
arrays: `ForexCloseReason`/`forexCloseReasons`, `ForexMissedEntryReason`/`forexMissedEntryReasons`
and `ForexSignalLevelKind`/`forexSignalLevelKinds`. The strategy document itself (`ForexStrategyDefinition`)
is Zod in `packages/contracts/src/forex-strategy.ts`, and `api.ts` imports its type only; the
engine mirrors its coherence rules and the schema bounds it cannot trust, refusing them as
`invalid_input` at the path the schema reports. `NoteCode` gains `forex_costs_simplified`,
`intrabar_stop_assumed`, `swap_rounded_to_zero` and `missing_bars`, appended at the end of
`noteCodes` and mirrored in contracts' `noteCodeSchema` and the web's note strings.
`forexDefaults` gains `slippagePips: "0.5"` and `sessionsPerYear: 260`; the latter is public
because #415's report states the annualization basis beside the annualized return and Sharpe. `Capabilities` gains
nothing beyond the indicator kinds and `240m` ADR-0089 already added.

`MAX_FOREX_BACKTEST_BARS` (20,000) is the first numeric bound the frozen interface exports. Every
earlier bound stays internal because only the engine enforces it; this one the web also needs,
since it caps a request before fetching bars, and the one copy lives where it is enforced. A run
handed more bars than that is `invalid_input`. The bound caps the bars a call is handed, not its
cost; the work budget and the period bound (`READING_WORK_BUDGET` and the slot limit) stay
engine-internal, since only the engine knows each indicator's warm-up window. The budget counts
the bars a run walks, from the period's first bar to its end, times each reading's window weighted
by kind (`bollinger_*` 12); warm-up bars are read, not walked. Measured on one core of the
development machine, the slowest admitted run is `rsi(1..21)` over 20,000 walked `60m` bars, 85 s,
and the three reference strategies at 20,000 walked bars take 8.8 s, 7.9 s and 66.1 s (ADR-0089
section 5).

The method follows the frozen view-reading shape: the `row.asOf <= at` visibility rule with the
run's end instant as `at`, `Provenance` on the artifact whose `truncated` reports the view's
candles and quotes against the pair and its conversion candidates (ADR-0088 section 5), and no
read of `view.calendar`. I1 (with only `provenance.truncated` changing), I3, I4, I5 and I7 (prefix
consistency up to a session `D`) are asserted for it in
`forex-backtest-invariants.property.test.ts`.

`ENGINE_VERSION` stays `0.21.0` (ADR-0089 section 13): the run is not persisted by #414, nothing
checkpointed changes shape, and no B3 path reads anything new, so the B3 goldens are untouched.

## Addendum: `companyFundamentals` and `rankCompanies` (2026-12-03, #409, see ADR-0087)

Two more methods, so the fifteen become seventeen, read Greenblatt's Magic Formula off CVM
statements, B3's registry share counts and the view's daily candles (ADR-0087 has every definition,
threshold and precedence):

- `companyFundamentals(input: CompanyFundamentalsInput): Promise<Result<CompanyFundamentalsReading>>`
  reads one `CompanyFundamentals` per listed company at the newest calendar session whose close is
  at or before `at`: status, representative ticker, the statement used, trailing-twelve-month
  EBIT, market cap, enterprise value, capital employed and average daily traded value in centavos,
  earnings yield, return on capital and EV/EBIT as decimal strings (half-even, six places), and
  flags. It does the point-in-time selection (each period's newest version among the statements
  visible at `at`) and the trailing twelve months that `apps/web`'s `fundamentalsAsOf` and
  `trailingTwelveMonths` did (ADR-0083); statements, share counts, candles and corporate actions
  all follow the `asOf <= at` rule.
- `rankCompanies(input: RankCompaniesInput): Promise<Result<CompanyRanking>>`, pure over the
  first method's output, ranks the eligible companies by earnings yield, return on capital and
  their rank sum, and gives every other company exactly one exclusion reason.

New types: `CompanyFundamentalsInput`, `CompanyListing`, `CompanyStatement`, `StatementIncome`,
`StatementBalance`, `FiledShareCapital`, `ListedShareCount`, `CompanyFundamentals`,
`CompanyFundamentalsReading`, `CompanyFundamentalsThresholds` with the
`companyFundamentalsThresholds` const, `RankCompaniesInput`, `CompanyRankingSpec`,
`RankedCompany` and `CompanyRanking`. New vocabularies with their `as const` arrays:
`CompanySector`/`companySectors`, `ShareClass`/`shareClasses`, `StatementForm`/`statementForms`,
`StatementBasis`/`statementBases`, `StatementChart`/`statementCharts`,
`CompanyFundamentalsStatus`/`companyFundamentalsStatuses`,
`CompanyFundamentalsFlag`/`companyFundamentalsFlags` and
`CompanyRankingExclusion`/`companyRankingExclusions`. Nothing is thrown past a safe integer of
centavos (the #344 addendum), and one company's bad source data never costs the others their
reading: an EBIT, capital employed or enterprise value out of range reads that company
`incomplete_statement`, a market cap out of range reads it `no_share_count`, each unless an earlier
status applies. Only an average daily traded value out of range, read from the shared candles, is
`invalid_input` (`companies[i]`) for the whole reading.

`apps/web` persists each `CompanyFundamentals` as `jsonb` behind `companyFundamentalsSchema`, a
contracts-side mirror under the "persisted engine artifacts" addendum above; the sector, form,
basis, status and flag vocabularies are mirrored by value and
`company-fundamentals.contracts.test.ts` pins the two shapes both ways at compile time. The
artifact is new and nothing checkpointed reads it, so no stored shape changes and
`ENGINE_VERSION` does not move.

## Addendum: `proposeRebalance` (2026-12-03, #407, see ADR-0086)

One more method, `proposeRebalance(input: ProposeRebalanceInput): Promise<Result<RebalanceProposal>>`,
turns a portfolio's holdings, cash and target allocation into the trades that bring it back to
target under a policy (tolerance band, minimum trade, `sell_and_buy` or `buy_only`, round lots
with or without the fractional market) and a `CostModel`, costed per trade exactly as
`runBacktest` costs a stock fill (`fillCosts`, ADR-0040). Unlike every other method that
returns a `Promise<Result<...>>`, it takes no `MarketView`: the edge hands it one price per
ticker (the session close it marks the portfolio at), so there is no visibility rule to apply
and its provenance carries `dataVersion: null`, no dataset notes and no truncation. New types:
`ProposeRebalanceInput`, `RebalanceAsset`, `RebalancePolicy`, `RebalanceProposal`,
`RebalanceTrade`, `RebalanceLine`, `AllocationDrift`, and three vocabularies with their
`as const` arrays — `RebalanceMode`/`rebalanceModes`, `LotRule`/`lotRules`,
`TradeMarket`/`tradeMarkets`. A proposal's `trades` are trades Fetha proposes, never orders it
sends (ADR-0003). Every input is validated whole and refused as `invalid_input` (weights or a
band finer than six places or not summing to exactly 1, a price finer than a centavo, negative
cash, a duplicated ticker, an unsafe total, ...); nothing is defaulted, so the artifact carries
no `notes`. ADR-0086 has the algorithm, its invariants and a worked example.

This is a new method and a new artifact, not a change to the shape of any artifact already
checkpointed or persisted, so under the change policy above `ENGINE_VERSION` does not move (the
`assetReading` addendum is the precedent for a new method). A stored proposal records the
version that computed it in `provenance.engineVersion`; a later change to `RebalanceProposal`'s
shape is what would bump it.

## Addendum: `fillAt` (2026-12-02, #405, see ADR-0085)

A nineteenth method, `fillAt(input: FillAtInput): FillAt`, synchronous, returns where a fill at a
reference price lands and what it costs under a cost model: `price`, the reference itself, or for
an option with `slippage: true` the reference moved against the side by the cost model's
`optionSlippageRate` (the same adjustment, rounded to the price scale, that `runBacktest` applies
to its option fills); and `costs`, the model's per-fill charge at that price (ADR-0040: the B3 fee
by instrument class on the gross traded value, rounded half-up to centavos, plus the order's
brokerage) that `runBacktest` and `score` already apply internally. A paper fill's default price
and costs come from it (ADR-0085 "Paper fills"), so `apps/web` never re-derives a fee or a
slippage. New types:
`FillAtInput` (`costModel`, `assetClass`, `side`, `reference`, `quantity`, `slippage`) and `FillAt`
(`price`, `costs`). Nothing it returns is checkpointed or persisted by the engine, so
`ENGINE_VERSION` does not move.

## Addendum: `chartReadings` and `chartReadingOutcomes` (2026-12-22, #452, see ADR-0094)

Two more methods, so the nineteen become twenty-one:

- `chartReadings(input: ChartReadingsInput): Promise<Result<ChartReadings>>` reads one ticker's
  adjusted daily candles at an instant by written rules: swings, support and resistance levels, a
  20-session breakout with its volume, the retracement of the last swing, and confirmed reversal
  figures, with the kinds that hold at that session and the ones that started there.
- `chartReadingOutcomes(input: ChartReadingOutcomesInput): Promise<Result<ChartReadingOutcomes>>`
  lists every past occurrence of each kind on the tickers given, with its return over 5, 10 and 20
  sessions, and compares them with ordinary sessions of the same tickers: rate, edge, interval and
  verdict, or `insufficient_sample` with no figure.

New types: `ChartReadingsInput`, `ChartReadings`, `ChartPoint`, `ChartSwing`, `ChartLevel`,
`ChartBreakout`, `ChartRetracement`, `ChartFigure`, `ChartPriceJump`, `ChartReadingOutcomesInput`,
`ChartReadingOutcomes`, `ChartOutcome`, `ChartOutcomeStatistics`, `ChartOccurrence`,
`ChartOutcomeHorizon`; the consts `chartReadingThresholds` (`ChartReadingThresholds`),
`chartOutcomeThresholds` (`ChartOutcomeThresholds`) and `chartReadingDirections`; and the
vocabularies `ChartReadingKind`/`chartReadingKinds`, `ChartDirection`/`chartDirections`,
`ChartFigureKind`/`chartFigureKinds`, `ChartSwingKind`/`chartSwingKinds` and
`ChartOutcomeVerdict`/`chartOutcomeVerdicts`. Rates and their errors carry four decimal places, as
probabilities do (ADR-0082); returns and ratios six. Nothing checkpointed or persisted changes
shape, so `ENGINE_VERSION` does not move.

## Addendum: `exchangeRateReading` (2026-12-23, #472, see ADR-0101)

One more method, so the twenty-one become twenty-two:

- `exchangeRateReading(input: ExchangeRateReadingInput): Promise<Result<ExchangeRateReading>>` reads
  a series of published reference rates at an instant: simple averages over the last 20, 50 and 200
  rates, the trend on the last two, and the support and resistance levels of the last 120 rates with
  their tests. It takes no `MarketView`, so its provenance carries no `dataVersion` or
  `datasetNotes`, and `truncated` is empty: a rate published after `at` is not read, and
  `TruncationReport` names market view collections only.

New types: `ExchangeRateObservation`, `ExchangeRateReadingInput`, `ExchangeRateReading`,
`ExchangeRateLevel`, and the const `exchangeRateReadingThresholds`
(`ExchangeRateReadingThresholds`). Rates, averages and zones carry four decimal places, the
precision PTAX is published with. Nothing checkpointed or persisted changes shape, so
`ENGINE_VERSION` does not move.

## Addendum: the IV index skips expiries it cannot solve; `ENGINE_VERSION` bumped to `0.22.0` (2026-12-23, #484, see ADR-0054)

`impliedVolatilityIndex` (`atm_30d_variance_interpolated`) no longer brackets 30 calendar days
with the two nearest listed expiries. On each side it walks outward from 30 days and uses the
first expiry whose at-the-money volatility can be solved. The call and put are still the ones
with strike nearest the forward `F`, and either counts only when its resolved strike satisfies
`|strike / F - 1| <= 0.2`, on every expiry including the nearest and an exact 30-day one; outside
that bound it is skipped like a series with no price. An exact 30-day expiry that solves is used
alone; one that does not falls through to the bracket. There is no bound on how far in days an
expiry may be. `impliedVolatility` is `null` with `iv_index_not_bracketed` when one side has no
solvable expiry. No type changes.

## Addendum: `expectedRange` (2026-12-23, #481, see ADR-0102)

One more method, so the twenty-two become twenty-three:

- `expectedRange(input: ExpectedRangeInput): Promise<Result<ExpectedRange>>` reads how far a daily
  price usually goes in the next 5, 10 and 20 sessions, never which way, from one asset of a market
  view or from the PTAX rates of a pair: the annualized recent volatility, the range at 1 and 2
  deviations, how often each range held on the same series, and, for an asset with a recent enough
  implied-volatility index point, the range the options imply beside it. Too little history is an
  empty reading, not an error.

New types: `ExpectedRangeInput`, `ExpectedRange`, `ExpectedRangeBand`,
`ExpectedRangeRecord`, `ExpectedRangeImplied`, `ExpectedRangeHorizon`, `ExpectedRangeDeviations`;
the const `expectedRangeThresholds` (`ExpectedRangeThresholds`); and the vocabulary
`ImpliedComparison`/`impliedComparisons`. Prices carry the price scale for an asset and four
decimal places for a rate; volatilities and ratios six; shares four, as probabilities do
(ADR-0082). A rate row published after the instant is left out and, having no
`MarketViewCollection`, is not reported in `provenance.truncated`. Nothing checkpointed or
persisted changes shape, so `ENGINE_VERSION` does not move.

## Addendum: `relativeStrength` (2026-12-23, #491, see ADR-0103)

One more method, so the twenty-three become twenty-four:

- `relativeStrength(input: RelativeStrengthInput): Promise<Result<RelativeStrength>>` ranks the
  tickers it is given among themselves by twelve-month momentum at the newest session closed at the
  instant, the latest month left out, with the thirds they fall in, the median of the ranked, and why
  each of the others is not ranked. A ticker listed twice is `invalid_input`; a calendar with fewer
  than 253 closed sessions leaves every ticker `short_history`.

New types: `RelativeStrengthInput`, `RelativeStrength`, `RankedStrength`; the const
`relativeStrengthThresholds` (`RelativeStrengthThresholds`); and the vocabularies
`RelativeStrengthGroup`/`relativeStrengthGroups` and
`RelativeStrengthExclusion`/`relativeStrengthExclusions`. Momentums and the median carry six decimal
places. Nothing checkpointed or persisted changes shape, so `ENGINE_VERSION` does not move.

## Addendum: `exchangeRateValuation` (2026-12-23, #498, see ADR-0104)

One more method, so the twenty-four become twenty-five:

- `exchangeRateValuation(input: ExchangeRateValuationInput): Promise<Result<ExchangeRateValuation>>`
  reads where a dollar rate stands against Bacen's real exchange rate since January 1999 and over the
  last 120 months of it, both in the money of the index's newest month, and the change that would make
  12 months of dollars, invested at the US overnight rate or idle, pay what the CDI pays. It takes no
  `MarketView`, so its provenance carries no `dataVersion` or `datasetNotes` and `truncated` is empty.
  A series too short is a reading with `missing` saying why, not an error. The index has no publication
  instant, so a reader looking at the past cuts it itself. A figure more than `maximumRateAgeDays`
  (15) calendar days older than the date of `at` is not used: a latest PTAX that old gives
  `real: null`, `missing: "rate_too_old"` and `interest: null`, and either interest rate that old
  gives `interest: null`.

New types: `ExchangeRateValuationInput`, `ExchangeRateValuation`, `ExchangeRateStanding`,
`ExchangeRateBreakEven`, `MonthlyValue`, `DatedRate`; the const `exchangeRateValuationThresholds`
(`ExchangeRateValuationThresholds`); and the vocabularies
`ExchangeRateVerdict`/`exchangeRateVerdicts` and
`ExchangeRateValuationGap`/`exchangeRateValuationGaps`. Rates and values in reais carry four decimal
places, shares and distances four, changes and annual rates six. Nothing checkpointed or persisted
changes shape, so `ENGINE_VERSION` does not move.

## Addendum: a gap of 5 times or more always interrupts; `ENGINE_VERSION` bumped to `0.23.0` (2026-12-24, #502, see ADR-0094)

`chartReadingThresholds` gains `priceJumpInterruptRatio` (`"0.2"`): a price jump whose open is at or
below that share of the previous close, or at or above its inverse, has `interrupts: true` whatever
the session's range. No method and no type is added or removed. The values of `chartReadings`,
`chartReadingOutcomes`, `relativeStrength` and `expectedRange` change for a series with such a gap
that the range rule had read as a move, and all but `expectedRange` are persisted by `apps/web` with
their `engineVersion`, so, as in the #484 addendum, the version moves from `"0.22.0"` to `"0.23.0"`:
a stored reading made under the old rule can be told from one made under the new.
In B3's COTAHIST from 1998 to 2026 the range rule read 78 gaps of 5 times or more as moves, all on a
new distribution number, and none without one (ADR-0094). The bump policy covers a change of value in
any persisted engine artifact that carries `engineVersion`, not only a change of shape, and a backtest
paused across the deploy restarts.

## Addendum: `maxPremiumBought` counts option legs only; `ENGINE_VERSION` bumped to `0.24.0` (2026-12-29, #513)

The limit is the maximum option premium bought, but its ratio read the net premium of every leg, so
buying 100 shares breached it. The ratio is now the net premium paid over the option legs only (role
other than `stock`), over the declared capital, when that net is a debit, with the same per-leg
premium in reais that `netPremium` sums (a quoted index premium is already in reais per unit;
stale rescale included). Option legs still net
against each other: a debit spread counts its net debit, a covered call's short call is a credit and
never breaches, a protective put counts the put alone. `maxLossPerOperation` and
`maxExposurePerOperation` still cover the stock, and `OperationPricing.netPremium` does not change.
No method and no type is added or removed. What changes is the values: `limitBreaches` and the
`limit_breach_warned` note of any pricing with a stock leg, in a portfolio mark, a signal proposal
or a backtest, and, in a backtest, `limitBreaches` under `warn` and, under `enforce`, an entry or a
roll that only this limit refused is now taken, so the fills, operations and metrics that follow
change too. These are persisted by `apps/web` with their `engineVersion`, so the version moves from
`"0.23.0"` to `"0.24.0"`; a stored value made under the old rule keeps it, and a backtest paused
across the deploy restarts.

## Addendum: a rebased quantity within the factor's rounding is whole; `ENGINE_VERSION` bumped to `0.25.0` (2026-12-30, #505)

A factor is stored with 8 decimals, so 100 shares under a 10% bonus (`0.90909091`) rebased to
109.9999999 and floored to 109. Each stored factor is at most 5e-9 off, so a product of factors has
a relative error of at most `r = sum(5e-9 / f_i)`. A rebased quantity `q'` whose nearest whole
number `n != 0` satisfies `|q' - n| <= min(|q'| × r, 0.005)` is `n`; anything else is unchanged and
still floors and is cash-settled. A snap therefore moves the count by at most
`min(|q'| × r, 0.005)`, always to one some ratio inside the stored rounding gives. With one factor
of a small denominator (100 or less) a true fraction never snaps. Compounded factors or
long-decimal ratios can leave a fraction that small, which is then read as whole: 10,199 shares
across two 1% bonuses are 10,403.9999 and read 10,404. The cap also refuses whole results once the
error passes 0.005, from about 1e6 × F units: S1TX34 at 1:55 from 910 units held, SNEL11 at 1:15
from 6,667. When a quantity snaps, a price on that leg or residual is `price × q / n`, multiplied
before dividing, so price × quantity is exactly the recorded cost. Pure price rescales (stale
marks, exit rules, strikes, indicators) stay on `F`, and exact factors give the same values as
before. No method and no type is added or removed. The values of marks, settlement proposals,
scores, roll proposals and backtests change, so the version moves from `"0.24.0"` to `"0.25.0"`.
