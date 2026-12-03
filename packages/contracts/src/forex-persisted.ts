import { z } from "zod";
import { legSides } from "./structure";
import { indicatorSpecSchema } from "./indicator-spec";
import {
  forexAccountCurrencySchema,
  forexPairSchema,
  forexUnitsSchema,
  minorUnitsSchema,
} from "./forex";
import { decimalStringSchema, instantSchema, sessionDateSchema } from "./scalars";

// Mirrors the engine's own `Side` (packages/engine/src/api.ts, `LegTemplate["side"]`) by value:
// contracts cannot import the engine (ADR-0013), and this one value set is shared with the
// structure DSL's own leg sides, already exported from `./structure`.
export const forexSideSchema = z.enum(legSides);

// docs/adr/0090 section 12, "Validated twice": these three schemas are the persisted envelopes
// for `ForexEntrySignal`, the card's `ForexOperationPricing` and `ForexSimulatedOperation`
// (packages/engine/src/api.ts), parsed on write and on read. `z.object`, not `z.strictObject`
// (ADR-0013 addendum "persisted engine artifacts"): an additive engine change must not make an
// already-stored row unparseable; an unrecognised key is silently dropped rather than rejecting
// the whole row.

const accountMoneySchema = z.object({
  currency: forexAccountCurrencySchema,
  minorUnits: minorUnitsSchema,
});

// Mirrors the engine's own `ForexMarginSource`, `ForexSpreadSource`, `ForexSizeLimit`,
// `ForexCloseReason`, `ForexMissedEntryReason` and `PriceSource` by value.
const forexMarginSourceSchema = z.enum(["leverage", "rate", "esma_default"]);
const forexSpreadSourceSchema = z.enum(["quote", "settings"]);
const forexSizeLimitSchema = z.enum(["risk", "margin"]);
const priceSourceSchema = z.enum(["given", "mid", "last", "close", "average"]);
export const forexCloseReasonSchema = z.enum([
  "stop",
  "target",
  "condition",
  "opposite_signal",
  "time",
  "stop_out",
  "period_end",
]);
export const forexMissedEntryReasonSchema = z.enum([
  "conflicting_sides",
  "levels_crossed",
  "unsizeable",
]);

const forexConversionStepSchema = z.object({
  pair: forexPairSchema,
  price: decimalStringSchema,
  inverted: z.boolean(),
  stale: z.object({ session: sessionDateSchema }).nullable(),
});

const forexMarginSchema = z.object({
  required: accountMoneySchema,
  leverage: decimalStringSchema,
  rate: decimalStringSchema,
  source: forexMarginSourceSchema,
});

const forexSpreadSchema = z.object({
  pips: decimalStringSchema,
  source: forexSpreadSourceSchema,
  cost: accountMoneySchema,
});

const forexSwapAccrualSchema = z.object({
  nights: z.int(),
  amount: accountMoneySchema.nullable(),
});

const forexSignalLevelSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("distance"), distance: decimalStringSchema }),
  z.object({ kind: z.literal("level"), price: decimalStringSchema }),
]);

const forexNoteSchema = z.object({ code: z.string(), message: z.string() });

const forexProvenanceSchema = z.object({
  engineVersion: z.string().min(1),
  pricingModel: z.string(),
  truncated: z.array(z.unknown()),
  dataVersion: z.string().nullable(),
  datasetNotes: z.array(z.string()),
});

export const forexEntrySignalSchema = z.object({
  side: forexSideSchema,
  at: instantSchema,
  session: sessionDateSchema,
  stop: forexSignalLevelSchema,
  target: forexSignalLevelSchema.nullable(),
  indicators: z.array(
    z.object({ indicator: indicatorSpecSchema, value: decimalStringSchema.nullable() }),
  ),
});
export type ForexEntrySignal = z.infer<typeof forexEntrySignalSchema>;

// The card's subset of `priceForexOperation`'s output (docs/adr/0090 section 6): every field the
// card and its "Detalhes" panel read.
export const forexOperationPricingSchema = z.object({
  at: instantSchema,
  pair: forexPairSchema,
  side: forexSideSchema,
  units: forexUnitsSchema,
  lots: decimalStringSchema,
  entry: decimalStringSchema,
  entrySource: priceSourceSchema,
  stale: z.object({ session: sessionDateSchema }).nullable(),
  stop: decimalStringSchema.nullable(),
  target: decimalStringSchema.nullable(),
  pipSize: decimalStringSchema,
  stopPips: decimalStringSchema.nullable(),
  targetPips: decimalStringSchema.nullable(),
  pipValue: accountMoneySchema,
  notional: accountMoneySchema,
  margin: forexMarginSchema,
  spread: forexSpreadSchema.nullable(),
  swapPerNight: accountMoneySchema.nullable(),
  risk: accountMoneySchema.nullable(),
  reward: accountMoneySchema.nullable(),
  rewardToRisk: decimalStringSchema.nullable(),
  sizing: z
    .object({
      fraction: decimalStringSchema,
      capital: accountMoneySchema,
      limitedBy: forexSizeLimitSchema,
    })
    .nullable(),
  conversion: z.array(forexConversionStepSchema),
  notes: z.array(forexNoteSchema),
  provenance: forexProvenanceSchema,
});
export type ForexOperationPricing = z.infer<typeof forexOperationPricingSchema>;

// docs/adr/0090 section 10, the persisted envelope for a backtest summary's
// `ForexBacktestMetrics`, reused for the run's own totals and for each walk-forward window.
const forexBacktestMetricsSchema = z.object({
  sessions: z.int().nonnegative(),
  operations: z.int().nonnegative(),
  totalReturn: decimalStringSchema,
  cagr: decimalStringSchema.nullable(),
  maxDrawdown: decimalStringSchema,
  sharpe: decimalStringSchema.nullable(),
  winRate: decimalStringSchema.nullable(),
  profitFactor: decimalStringSchema.nullable(),
  exposure: decimalStringSchema,
  stopOuts: z.int().nonnegative(),
  spread: accountMoneySchema,
  slippage: accountMoneySchema,
  swap: accountMoneySchema,
});

const forexWalkForwardWindowSchema = z.object({
  from: sessionDateSchema,
  to: sessionDateSchema,
  metrics: forexBacktestMetricsSchema,
});

// docs/adr/0090 section 10, "what is stored": a full-cache run's result reduced to the figures
// the strategy page shows. Never the operations or the equity curve, and never a note's
// `message` (only its `code`): a note mapped by `engine-error-copy.ts`-style fixed copy, not the
// engine's own text, reaches a page.
export const forexBacktestSummarySchema = z.object({
  period: z.object({ from: sessionDateSchema, to: sessionDateSchema }),
  dataThrough: instantSchema,
  config: z.object({
    capitalMinor: minorUnitsSchema,
    currency: forexAccountCurrencySchema,
    fraction: decimalStringSchema,
    spreadPips: decimalStringSchema,
    slippagePips: decimalStringSchema,
    swapRatesGiven: z.boolean(),
  }),
  metrics: forexBacktestMetricsSchema,
  walkForward: z.array(forexWalkForwardWindowSchema),
  operations: z.int().nonnegative(),
  missedEntries: z.int().nonnegative(),
  notes: z.array(z.string()),
});
export type ForexBacktestSummary = z.infer<typeof forexBacktestSummarySchema>;

export const forexSimulatedOperationSchema = z.object({
  id: z.string().min(1),
  side: forexSideSchema,
  units: forexUnitsSchema,
  lots: decimalStringSchema,
  signalAt: instantSchema,
  openedAt: instantSchema,
  entryReference: decimalStringSchema,
  entry: decimalStringSchema,
  stop: decimalStringSchema,
  target: decimalStringSchema.nullable(),
  risk: accountMoneySchema,
  limitedBy: forexSizeLimitSchema,
  closedAt: instantSchema,
  exitReference: decimalStringSchema,
  exit: decimalStringSchema,
  closeReason: forexCloseReasonSchema,
  pricePnl: accountMoneySchema,
  swap: forexSwapAccrualSchema.nullable(),
  spread: accountMoneySchema,
  slippage: accountMoneySchema,
  pnl: accountMoneySchema,
});
export type ForexSimulatedOperation = z.infer<typeof forexSimulatedOperationSchema>;
