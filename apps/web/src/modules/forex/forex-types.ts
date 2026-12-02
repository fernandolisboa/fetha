import { z } from "zod";
import { instantSchema, positiveDecimalSchema, sessionDateSchema } from "@fetha/contracts";

// Provider and storage shapes. The engine's own forex vocabulary (currency, pair, timeframe,
// instrument) lands in `@fetha/contracts` with #413; these follow it ("EURUSD", "60m"/"240m"/"D1")
// so the swap is an import change.
export const forexPairSchema = z
  .string()
  .regex(/^[A-Z]{6}$/)
  .refine((pair) => pair.slice(0, 3) !== pair.slice(3), { message: "base and quote must differ" });
export type ForexPair = z.infer<typeof forexPairSchema>;

export function forexPairLabel(pair: ForexPair): string {
  return `${pair.slice(0, 3)}/${pair.slice(3)}`;
}

export const forexTimeframes = ["60m", "240m", "D1"] as const;
export const forexTimeframeSchema = z.enum(forexTimeframes);
export type ForexTimeframe = z.infer<typeof forexTimeframeSchema>;

export const forexSources = ["twelve_data", "oanda"] as const;
export const forexSourceSchema = z.enum(forexSources);
export type ForexSource = z.infer<typeof forexSourceSchema>;

export const oandaEnvironments = ["practice", "live"] as const;
export const oandaEnvironmentSchema = z.enum(oandaEnvironments);
export type OandaEnvironment = z.infer<typeof oandaEnvironmentSchema>;

export const forexOhlcSchema = z.strictObject({
  open: positiveDecimalSchema,
  high: positiveDecimalSchema,
  low: positiveDecimalSchema,
  close: positiveDecimalSchema,
});
export type ForexOhlc = z.infer<typeof forexOhlcSchema>;

// One closed hourly bar as a provider gives it: `time` is its open. `bid`/`ask` only from a
// source that quotes both sides (OANDA).
export const forexHourlyBarSchema = z.strictObject({
  time: instantSchema,
  mid: forexOhlcSchema,
  bid: forexOhlcSchema.nullable(),
  ask: forexOhlcSchema.nullable(),
  volume: z.int().nonnegative().nullable(),
});
export type ForexHourlyBar = z.infer<typeof forexHourlyBarSchema>;

// A bar as the app reads it, at any timeframe: `session` is the forex session date (the date of
// the 17:00 New York close that ends it) and `asOf` its close, the fields the engine's `Candle`
// takes.
export const forexBarSchema = forexHourlyBarSchema.extend({
  session: sessionDateSchema,
  asOf: instantSchema,
});
export type ForexBar = z.infer<typeof forexBarSchema>;

export const forexWeekdays = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
] as const;

// OANDA's own terms: rates are signed annual fractions (0.05 = 5% a year; negative = the
// position pays), `marginRate` a fraction of notional (0.0333 ≈ 1:30).
export const forexInstrumentSpecSchema = z.strictObject({
  pair: forexPairSchema,
  pipSize: positiveDecimalSchema,
  displayPrecision: z.int().min(0).max(10),
  minimumTradeSize: positiveDecimalSchema,
  marginRate: positiveDecimalSchema,
  financing: z
    .strictObject({
      longRate: z.string().regex(/^-?(0|[1-9]\d*)(\.\d+)?$/),
      shortRate: z.string().regex(/^-?(0|[1-9]\d*)(\.\d+)?$/),
      daysOfWeek: z.array(
        z.strictObject({ day: z.enum(forexWeekdays), daysCharged: z.int().nonnegative() }),
      ),
    })
    .nullable(),
});
export type ForexInstrumentSpec = z.infer<typeof forexInstrumentSpecSchema>;

export const DEFAULT_FOREX_PAIRS: readonly ForexPair[] = [
  "EURUSD",
  "GBPUSD",
  "USDJPY",
  "AUDUSD",
  "USDCAD",
  "USDCHF",
  "EURJPY",
  "USDBRL",
];

export const MAX_FOREX_PAIRS = 20;
