import {
  decimalStringSchema,
  indicatorSpecSchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";
import { z } from "zod";

// What the radar stores for a recipe that found an entry (docs/adr/0066): the close and every
// entry indicator the engine read at the scanned session, and the legs one unit of the recipe's
// structure resolved to. Validated on write and on read, since `radar_matches` is jsonb.
export const radarFactsSchema = z.strictObject({
  close: decimalStringSchema,
  indicators: z.array(
    z.strictObject({ indicator: indicatorSpecSchema, value: decimalStringSchema.nullable() }),
  ),
});
export type RadarFacts = z.infer<typeof radarFactsSchema>;

// What one reading could check (docs/adr/0107): how many recipes' entry conditions the engine
// could answer, which it could not, and which held without a lot that could be priced.
export const radarChecksSchema = z.strictObject({
  checked: z.number().int().nonnegative(),
  notEvaluable: z.array(z.string()),
  unpriced: z.array(z.string()),
});
export type RadarChecks = z.infer<typeof radarChecksSchema>;

export const radarLegSchema = z.strictObject({
  role: z.enum(["stock", "call", "put"]),
  side: z.enum(["buy", "sell"]),
  ticker: tickerSchema,
  strike: decimalStringSchema.nullable(),
  expiry: sessionDateSchema.nullable(),
});
export type RadarLeg = z.infer<typeof radarLegSchema>;

export const radarLegsSchema = z.array(radarLegSchema).min(1);
