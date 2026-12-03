import { z } from "zod";
import { positiveDecimalSchema } from "./scalars";

export const indicatorKinds = [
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
] as const;

// docs/adr/0049: a recursive reading walks 6 × length sessions at every
// evaluated candle (ADR-0048), so these bounds cap the cost of one reading.
// They apply where a definition is written, not where a stored one is read.
export const MAX_INDICATOR_LENGTH = 500;
export const MAX_IV_RANK_LOOKBACK_SESSIONS = 1260;
export const MAX_BOLLINGER_DEVIATIONS = 5;

const lengthIndicatorSchema = z.strictObject({
  kind: z.enum(["sma", "ema", "rsi", "atr", "donchian_high", "donchian_low", "adx"]),
  length: z.int().min(1),
});

const bollingerSchema = z.strictObject({
  kind: z.enum(["bollinger_upper", "bollinger_lower"]),
  length: z.int().min(2),
  deviations: positiveDecimalSchema,
});

const ivRankSchema = z.strictObject({
  kind: z.literal("iv_rank"),
  lookbackSessions: z.int().min(2),
});

export const indicatorSpecSchema = z.union([lengthIndicatorSchema, bollingerSchema, ivRankSchema]);
export type IndicatorSpec = z.infer<typeof indicatorSpecSchema>;

export function isWithinIndicatorBounds(spec: IndicatorSpec): boolean {
  switch (spec.kind) {
    case "iv_rank":
      return spec.lookbackSessions <= MAX_IV_RANK_LOOKBACK_SESSIONS;
    case "bollinger_upper":
    case "bollinger_lower":
      return (
        spec.length <= MAX_INDICATOR_LENGTH && Number(spec.deviations) <= MAX_BOLLINGER_DEVIATIONS
      );
    case "sma":
    case "ema":
    case "rsi":
    case "atr":
    case "donchian_high":
    case "donchian_low":
    case "adx":
      return spec.length <= MAX_INDICATOR_LENGTH;
  }
}
