import { z } from "zod";
import {
  decimalStringSchema,
  leftOpenUnitIntervalSchema,
  nonNegativeDecimalSchema,
  positiveDecimalSchema,
} from "./scalars";

export const currencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);
export type CurrencyCode = z.infer<typeof currencyCodeSchema>;

// Base currency (the first three letters) then quote currency (the last three); ADR-0083
// section 1. A pair of six uppercase letters already satisfies `tickerSchema`
// (`^[A-Z0-9]{4,12}$`), so a `ForexPair` is a valid `Ticker` without a separate brand.
export const forexPairSchema = z
  .string()
  .regex(/^[A-Z]{6}$/)
  .refine((pair) => pair.slice(0, 3) !== pair.slice(3), {
    message: "base and quote currency must differ",
  });
export type ForexPair = z.infer<typeof forexPairSchema>;

export const forexAccountCurrencies = [
  "USD",
  "EUR",
  "GBP",
  "CHF",
  "CAD",
  "AUD",
  "NZD",
  "JPY",
  "BRL",
] as const;
export const forexAccountCurrencySchema = z.enum(forexAccountCurrencies);
export type ForexAccountCurrency = z.infer<typeof forexAccountCurrencySchema>;

export const forexTimeframes = ["60m", "240m", "D1"] as const;
export const forexTimeframeSchema = z.enum(forexTimeframes);
export type ForexTimeframe = z.infer<typeof forexTimeframeSchema>;

export const forexUnitsSchema = z.int().min(1).max(100_000_000).brand<"ForexUnits">();
export type ForexUnits = z.infer<typeof forexUnitsSchema>;

export const minorUnitsSchema = z.int().brand<"MinorUnits">();
export type MinorUnits = z.infer<typeof minorUnitsSchema>;

export const forexMarginRuleSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("leverage"), ratio: positiveDecimalSchema }),
  z.strictObject({ kind: z.literal("rate"), rate: leftOpenUnitIntervalSchema }),
]);
export type ForexMarginRule = z.infer<typeof forexMarginRuleSchema>;

export const forexSwapRatesSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("annual_rate"),
    long: decimalStringSchema,
    short: decimalStringSchema,
  }),
  z.strictObject({
    kind: z.literal("pips_per_night"),
    long: decimalStringSchema,
    short: decimalStringSchema,
  }),
]);
export type ForexSwapRates = z.infer<typeof forexSwapRatesSchema>;

const rolloverNightCountSchema = z.int().min(0).max(7);

export const forexRolloverNightsSchema = z.strictObject({
  monday: rolloverNightCountSchema,
  tuesday: rolloverNightCountSchema,
  wednesday: rolloverNightCountSchema,
  thursday: rolloverNightCountSchema,
  friday: rolloverNightCountSchema,
});
export type ForexRolloverNights = z.infer<typeof forexRolloverNightsSchema>;

export const forexInstrumentSchema = z.strictObject({
  pair: forexPairSchema,
  pipSize: positiveDecimalSchema.optional(),
  minimumTradeSize: forexUnitsSchema.optional(),
  margin: forexMarginRuleSchema.optional(),
  spreadPips: nonNegativeDecimalSchema.optional(),
  swap: forexSwapRatesSchema.optional(),
  rolloverNights: forexRolloverNightsSchema.optional(),
});
export type ForexInstrument = z.infer<typeof forexInstrumentSchema>;

export const forexAccountSchema = z.strictObject({
  currency: forexAccountCurrencySchema,
  stopOutLevel: leftOpenUnitIntervalSchema.optional(),
});
export type ForexAccount = z.infer<typeof forexAccountSchema>;

export const forexSizeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("units"), units: forexUnitsSchema }),
  z.strictObject({
    kind: z.literal("fixed_risk"),
    fraction: leftOpenUnitIntervalSchema,
    capital: minorUnitsSchema.positive(),
  }),
]);
export type ForexSize = z.infer<typeof forexSizeSchema>;
