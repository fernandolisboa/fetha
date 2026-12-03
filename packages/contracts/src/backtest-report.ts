import { z } from "zod";

import { exitRuleSchema } from "./exit-rule";
import {
  centavosSchema,
  decimalStringSchema,
  instantSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
  type Centavos,
} from "./scalars";
import { riskLimits, riskProfileSchema } from "./risk-profile";
import { costModelSchema } from "./cost-model";
import { sizingRuleSchema } from "./sizing-rule";
import { structureSchema } from "./structure";
import { strategyDefinitionSchema } from "./strategy-definition";

export const limitModeSchema = z.enum(["enforce", "warn"]);
export type LimitMode = z.infer<typeof limitModeSchema>;

// Mirrors packages/engine/src/api.ts BacktestCheckpoint. `state` is the
// engine's own opaque checkpoint payload (documented `unknown` in the
// engine's public type): only the engine may interpret it, so this schema
// validates the envelope the repository round-trips and leaves `state`
// unparsed rather than duplicating engine internals contracts must not
// depend on (ADR-0013).
export const backtestCheckpointSchema = z.strictObject({
  schema: z.literal(1),
  engineVersion: z.string().min(1),
  configDigest: z.string().min(1),
  cursor: sessionDateSchema,
  state: z.unknown(),
});
export type BacktestCheckpoint = z.infer<typeof backtestCheckpointSchema>;

// Mirror the engine's own NoteCode, PricingModel, MarketViewCollection and
// TruncationReason by value (contracts cannot import the engine);
// apps/web/src/modules/market-data/enum-drift.test.ts fails when they drift.
export const noteCodeSchema = z.enum([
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
  // Retired by #383: kept so a `backtest_runs` row persisted before engine 0.20.0 still parses;
  // never emitted by the engine from that version on.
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

export const pricingModelSchema = z.enum(["bsm_continuous_yield"]);

export const marketViewCollectionSchema = z.enum([
  "candles",
  "corporateActions",
  "optionSeries",
  "optionPrices",
  "quotes",
  "macro",
  "dividendYields",
  "impliedVolatilityIndex",
]);

export const truncationReasonSchema = z.enum(["after_at", "unreferenced_instrument"]);

const noteSchema = z.strictObject({
  code: noteCodeSchema,
  message: z.string(),
});

const provenanceSchema = z.strictObject({
  engineVersion: z.string().min(1),
  pricingModel: pricingModelSchema,
  truncated: z.array(
    z.strictObject({
      collection: marketViewCollectionSchema,
      ticker: tickerSchema.nullable(),
      dropped: z.int().min(0),
      reason: truncationReasonSchema,
    }),
  ),
  dataVersion: z.string().nullable(),
  datasetNotes: z.array(z.string()),
});

const operationLegSchema = z.strictObject({
  role: z.enum(["stock", "call", "put"]),
  side: z.enum(["buy", "sell"]),
  ticker: tickerSchema,
  quantity: quantitySchema,
  entryPrice: decimalStringSchema,
});

const operationSchema = z.strictObject({
  id: z.string().min(1),
  underlying: tickerSchema,
  legs: z.array(operationLegSchema).min(1),
  expiry: sessionDateSchema.nullable(),
  openedAt: sessionDateSchema,
  strategyVersionId: z.string().nullable(),
  rolledFrom: z.string().nullable(),
});

const fillSchema = z.strictObject({
  ticker: tickerSchema,
  side: z.enum(["buy", "sell"]),
  quantity: quantitySchema,
  price: decimalStringSchema,
  session: sessionDateSchema,
  at: instantSchema,
  costs: centavosSchema,
});

const simulatedFillSchema = fillSchema.extend({
  operationId: z.string().min(1),
  source: z.enum([
    "next_session_open",
    "next_session_average",
    "next_candle_open",
    "fair_value",
    "settlement",
  ]),
});

const missedEntrySchema = z.strictObject({
  ticker: tickerSchema,
  signalAt: instantSchema,
  sessionsTried: z.int().min(0),
  reason: z.enum([
    "no_trades",
    "limit_breach",
    "no_series_match",
    "degenerate_strikes",
    "unsizeable",
  ]),
});

const closeReasonSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("exit_rule"), rule: exitRuleSchema }),
  z.strictObject({ kind: z.literal("rolled"), toOperationId: z.string().min(1) }),
  z.strictObject({ kind: z.literal("period_end") }),
]);

// residualValue defaults to 0 (ADR-0013 "persisted engine artifacts" addendum): a run persisted
// before #271 never had a residual by construction, so a stored settlement entry missing the key
// reads as zero rather than failing `backtestRunSchema.parse` outright.
// cashSettlementValue defaults to null by the same addendum: a run persisted before #307's
// cash-settlement support never had one, and every leg it ever settled was physical.
const legSettlementSchema = z.strictObject({
  leg: operationLegSchema,
  outcome: z.enum(["kept", "exercised", "assigned", "expired_worthless"]),
  intrinsicValue: decimalStringSchema.nullable(),
  fills: z.array(fillSchema),
  residualValue: centavosSchema.default(0 as Centavos),
  cashSettlementValue: centavosSchema.nullable().default(null),
});

const simulatedOperationSchema = z
  .intersection(
    operationSchema,
    z.strictObject({
      pnl: centavosSchema,
      maxLoss: z.union([centavosSchema, z.literal("unbounded")]),
      status: z.literal("closed"),
      closedAt: sessionDateSchema,
      closeReason: closeReasonSchema,
    }),
  )
  .or(
    z.intersection(
      operationSchema,
      z.strictObject({
        pnl: centavosSchema,
        maxLoss: z.union([centavosSchema, z.literal("unbounded")]),
        status: z.literal("expired"),
        closedAt: sessionDateSchema,
        settlement: z.array(legSettlementSchema),
        residualSettledBy: z.enum(["trade", "cash", "period_end"]).nullable(),
      }),
    ),
  );

const equityPointSchema = z.strictObject({
  session: sessionDateSchema,
  equity: centavosSchema,
  cash: centavosSchema,
  drawdown: decimalStringSchema,
});

// `z.object`, not `z.strictObject` (ADR-0013 addendum "persisted engine
// artifacts"): this schema — and `walkForwardWindowSchema`
// which embeds it, and `backtestRunSchema` at the bottom of this file — are
// the read-path parse of an immutable, already-persisted `jsonb` column, not
// a fresh input the engine controls the shape of at write time. An engine
// change that adds a field here (#30's walk-forward window is the concrete
// near-term case) must not throw a raw `ZodError` out of every read of a
// row written by an older engine version; an unrecognised key is silently
// dropped instead of rejecting the whole row.
const backtestMetricsSchema = z.object({
  sessions: z.int().min(0),
  operations: z.int().min(0),
  totalReturn: decimalStringSchema,
  cagr: decimalStringSchema.nullable(),
  maxDrawdown: decimalStringSchema,
  sharpe: decimalStringSchema.nullable(),
  winRate: decimalStringSchema.nullable(),
  profitFactor: decimalStringSchema.nullable(),
  exposure: decimalStringSchema,
  fees: centavosSchema,
  taxes: centavosSchema,
  slippage: centavosSchema,
});

const walkForwardWindowSchema = z.object({
  from: sessionDateSchema,
  to: sessionDateSchema,
  metrics: backtestMetricsSchema,
});

const monthlyTaxSchema = z.strictObject({
  month: z.string().min(1),
  stockSales: centavosSchema,
  stockGain: centavosSchema,
  optionGain: centavosSchema,
  exemptGain: centavosSchema,
  netGain: centavosSchema,
  tax: centavosSchema,
});

const riskLimitSchema = z.enum(riskLimits);

const sessionLimitBreachSchema = z.strictObject({
  limit: riskLimitSchema,
  value: decimalStringSchema,
  allowed: decimalStringSchema,
  session: sessionDateSchema,
  ticker: tickerSchema,
});

export const backtestConfigSchema = z.strictObject({
  strategy: z.strictObject({
    id: z.string().min(1),
    definition: strategyDefinitionSchema,
    structure: structureSchema,
  }),
  universe: z.array(tickerSchema).min(1),
  period: z.strictObject({ from: sessionDateSchema, to: sessionDateSchema }),
  initialCapital: centavosSchema,
  costModel: costModelSchema,
  riskProfile: riskProfileSchema,
  limits: limitModeSchema,
  sizing: sizingRuleSchema.nullable(),
  walkForward: z.strictObject({ windowSessions: z.int().positive() }).nullable(),
  seed: z.int(),
});
export type BacktestConfig = z.infer<typeof backtestConfigSchema>;

export const backtestRunSchema = z.object({
  config: backtestConfigSchema,
  configDigest: z.string().min(1),
  operations: z.array(simulatedOperationSchema),
  fills: z.array(simulatedFillSchema),
  missedEntries: z.array(missedEntrySchema),
  limitBreaches: z.array(sessionLimitBreachSchema),
  equityCurve: z.array(equityPointSchema),
  metrics: backtestMetricsSchema,
  walkForward: z.array(walkForwardWindowSchema).nullable(),
  taxes: z.array(monthlyTaxSchema),
  notes: z.array(noteSchema),
  provenance: provenanceSchema,
});
export type BacktestRun = z.infer<typeof backtestRunSchema>;
