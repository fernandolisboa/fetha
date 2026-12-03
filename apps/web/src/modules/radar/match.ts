import {
  decimalStringSchema,
  indicatorSpecSchema,
  sessionDateSchema,
  tickerSchema,
  type IndicatorSpec,
} from "@fetha/contracts";
import { Decimal } from "decimal.js";
import { z } from "zod";

// The identity an indicator spec is deduplicated and matched by (its kind plus the parameters that
// distinguish two specs of the same kind, a Bollinger band's deviations in canonical decimal form):
// shared by the radar's own read of an underlying and anything that later matches a condition's
// indicator against today's facts. Mirrors `indicatorSpecKey` in packages/engine's
// collect-indicator-specs.ts, which names the series the engine returns: whoever edits one edits
// the other.
export function indicatorSpecKey(spec: IndicatorSpec): string {
  switch (spec.kind) {
    case "iv_rank":
      return `iv_rank:${String(spec.lookbackSessions)}`;
    case "bollinger_upper":
    case "bollinger_lower":
      return `${spec.kind}:${String(spec.length)}:${new Decimal(spec.deviations).toFixed()}`;
    case "sma":
    case "ema":
    case "rsi":
    case "atr":
    case "donchian_high":
    case "donchian_low":
    case "adx":
      return `${spec.kind}:${String(spec.length)}`;
  }
}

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

export const radarLegSchema = z.strictObject({
  role: z.enum(["stock", "call", "put"]),
  side: z.enum(["buy", "sell"]),
  ticker: tickerSchema,
  strike: decimalStringSchema.nullable(),
  expiry: sessionDateSchema.nullable(),
});
export type RadarLeg = z.infer<typeof radarLegSchema>;

export const radarLegsSchema = z.array(radarLegSchema).min(1);
