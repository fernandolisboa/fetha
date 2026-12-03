import { z } from "zod";
import {
  decimalStringSchema,
  forexAccountSchema,
  forexInstrumentSchema,
  instantSchema,
  minorUnitsSchema,
  sessionDateSchema,
} from "@fetha/contracts";

// docs/adr/0090 section 12, `forex_ideas.settings`: the study account snapshot an idea was priced
// and will be scored with (account, capital, risk fraction, slippage, the resolved instrument),
// validated on write and on read like the engine's own persisted envelopes (forex-persisted.ts).
export const forexIdeaSettingsSnapshotSchema = z.object({
  account: forexAccountSchema,
  instrument: forexInstrumentSchema,
  capitalMinor: minorUnitsSchema,
  fraction: decimalStringSchema,
  slippagePips: decimalStringSchema,
});
export type ForexIdeaSettingsSnapshot = z.infer<typeof forexIdeaSettingsSnapshotSchema>;

// The signal bar's OHLC as issued (section 12: "a record: scoring reads the cache").
export const forexIdeaSignalBarSchema = z.object({
  open: decimalStringSchema,
  high: decimalStringSchema,
  low: decimalStringSchema,
  close: decimalStringSchema,
});
export type ForexIdeaSignalBarStored = z.infer<typeof forexIdeaSignalBarSchema>;

export const forexIdeaTimeLimitSchema = z.object({
  bars: z.int().positive(),
  endSession: sessionDateSchema,
  endAt: instantSchema,
});
export type ForexIdeaTimeLimitStored = z.infer<typeof forexIdeaTimeLimitSchema>;

const brlAccountMoneySchema = z.object({
  currency: z.literal("BRL"),
  minorUnits: minorUnitsSchema,
});

// The card's `ForexBrlRisk` (brl-equivalent.ts), stored with the idea (section 12's
// `pricing_brl`): a second `priceForexOperation` call in a BRL account, so no PTAX row needs its
// own column (the rate, date and staleness it carried already sit on the "ok" branch).
export const forexBrlRiskSnapshotSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("not_needed") }),
  z.object({ status: z.literal("missing") }),
  z.object({
    status: z.literal("ok"),
    risk: brlAccountMoneySchema,
    rate: decimalStringSchema.optional(),
    asOf: sessionDateSchema.optional(),
    stale: z.boolean(),
  }),
]);
export type ForexBrlRiskSnapshot = z.infer<typeof forexBrlRiskSnapshotSchema>;
