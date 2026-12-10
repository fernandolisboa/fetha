import { z } from "zod";
import { legSides } from "./structure";
import { centavosSchema, decimalStringSchema, quantitySchema, tickerSchema } from "./scalars";

// Mirrors the engine's `rebalanceModes`, `lotRules` and `tradeMarkets` (packages/engine/src/api.ts)
// by value: contracts cannot import the engine (ADR-0013). apps/web's enum drift test pins them.
export const rebalanceModeSchema = z.enum(["sell_and_buy", "buy_only"]);
export type RebalanceMode = z.infer<typeof rebalanceModeSchema>;

export const lotRuleSchema = z.enum(["round_lot_and_fractional", "round_lot_only"]);
export type LotRule = z.infer<typeof lotRuleSchema>;

export const tradeMarketSchema = z.enum(["round_lot", "fractional"]);
export type TradeMarket = z.infer<typeof tradeMarketSchema>;

export const rebalanceCalendarSchema = z.enum(["monthly", "quarterly", "semiannual", "annual"]);
export type RebalanceCalendar = z.infer<typeof rebalanceCalendarSchema>;

export const MAX_TARGET_ASSETS = 50;
export const WEIGHT_SCALE = 6;
const WEIGHT_UNIT = 10 ** WEIGHT_SCALE;

// A weight (or a band) in [0, 1] with at most six decimal places: the scale the engine reports
// weights at, and the one at which "the weights sum to exactly 1" is checked (ADR-0086).
export const rebalanceWeightSchema = z
  .string()
  .regex(/^(0(\.\d{1,6})?|1(\.0{1,6})?)$/)
  .pipe(decimalStringSchema);
export type RebalanceWeight = z.infer<typeof rebalanceWeightSchema>;

// Exact: at most six places, so millionths are integers well inside Number.MAX_SAFE_INTEGER.
export function weightMillionths(weight: string): number {
  const [whole = "0", fraction = ""] = weight.split(".");
  return Number(whole) * WEIGHT_UNIT + Number(fraction.padEnd(WEIGHT_SCALE, "0"));
}

export function weightFromMillionths(millionths: number): RebalanceWeight {
  const whole = Math.floor(millionths / WEIGHT_UNIT);
  const fraction = String(millionths % WEIGHT_UNIT).padStart(WEIGHT_SCALE, "0");
  return rebalanceWeightSchema.parse(`${String(whole)}.${fraction}`);
}

export const rebalanceTargetPolicySchema = z
  .strictObject({
    calendar: rebalanceCalendarSchema.nullable(),
    band: rebalanceWeightSchema.nullable(),
    minimumTrade: centavosSchema.min(0).max(100_000_000_00),
    mode: rebalanceModeSchema,
    lots: lotRuleSchema,
  })
  .refine((policy) => policy.calendar !== null || policy.band !== null, {
    message: "a policy needs a calendar, a band or both",
    path: ["calendar"],
  })
  .refine((policy) => policy.band === null || weightMillionths(policy.band) > 0, {
    message: "a band is above zero",
    path: ["band"],
  });
export type RebalanceTargetPolicy = z.infer<typeof rebalanceTargetPolicySchema>;

export const rebalanceTargetAssetSchema = z.strictObject({
  ticker: tickerSchema,
  weight: rebalanceWeightSchema,
});

export const rebalanceTargetSchema = z
  .strictObject({
    assets: z.array(rebalanceTargetAssetSchema).min(1).max(MAX_TARGET_ASSETS),
    cashWeight: rebalanceWeightSchema,
    policy: rebalanceTargetPolicySchema,
  })
  .refine(
    (target) => new Set(target.assets.map((asset) => asset.ticker)).size === target.assets.length,
    { message: "each ticker appears once", path: ["assets"] },
  )
  .refine(
    (target) =>
      target.assets.reduce((sum, asset) => sum + weightMillionths(asset.weight), 0) +
        weightMillionths(target.cashWeight) ===
      WEIGHT_UNIT,
    { message: "the weights sum to exactly 1", path: ["cashWeight"] },
  );
export type RebalanceTarget = z.infer<typeof rebalanceTargetSchema>;

// The persisted envelope of the engine's `RebalanceProposal`, parsed on read. `z.object`, not
// `z.strictObject` (ADR-0013 addendum "persisted engine artifacts"): an additive engine change
// must not make a stored row unparseable.
const allocationDriftShape = {
  targetWeight: decimalStringSchema,
  weightBefore: decimalStringSchema,
  weightAfter: decimalStringSchema,
  driftBefore: decimalStringSchema,
  driftAfter: decimalStringSchema,
  outsideBand: z.boolean(),
};

export const storedRebalanceProposalSchema = z.object({
  outsideBand: z.boolean(),
  trades: z.array(
    z.object({
      ticker: tickerSchema,
      side: z.enum(legSides),
      market: tradeMarketSchema,
      quantity: quantitySchema,
      price: decimalStringSchema,
      value: centavosSchema,
      costs: centavosSchema,
    }),
  ),
  assets: z.array(
    z.object({
      ...allocationDriftShape,
      ticker: tickerSchema,
      heldBefore: z.int().min(0),
      heldAfter: z.int().min(0),
    }),
  ),
  cash: z.object({ ...allocationDriftShape, before: centavosSchema, after: centavosSchema }),
  valueBefore: centavosSchema,
  valueAfter: centavosSchema,
  costs: centavosSchema,
  provenance: z.object({ engineVersion: z.string().min(1) }),
});
export type StoredRebalanceProposal = z.infer<typeof storedRebalanceProposalSchema>;
