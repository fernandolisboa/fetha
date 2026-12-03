import { Decimal } from "decimal.js";
import { z } from "zod";
import { decimalStringSchema, forexAccountCurrencySchema } from "@fetha/contracts";

import { forexPairSchema, type ForexPair } from "./forex-types";
import { forexStrategyById } from "./strategy-catalog";

function decimalWithin(min: string, max: string, { minExclusive = false } = {}) {
  return decimalStringSchema.refine(
    (value) => {
      const decimal = new Decimal(value);
      const aboveMin = minExclusive ? decimal.greaterThan(min) : decimal.greaterThanOrEqualTo(min);
      return aboveMin && decimal.lessThanOrEqualTo(max);
    },
    { message: `must be within ${minExclusive ? "(" : "["}${min}, ${max}]` },
  );
}

const riskFractionSchema = decimalWithin("0.001", "0.05");
const leverageSchema = decimalWithin("1", "50");
const slippagePipsSchema = decimalWithin("0", "10");
const spreadPipsSchema = decimalWithin("0", "100", { minExclusive: true });

export const forexStrategyIdSchema = z
  .string()
  .refine((id) => forexStrategyById(id) !== null, { message: "not a catalog strategy" });

export const forexPairOverrideSchema = z.strictObject({
  spreadPips: spreadPipsSchema.optional(),
  swapPipsPerNight: z
    .strictObject({ long: decimalStringSchema, short: decimalStringSchema })
    .optional(),
});
export type ForexPairOverride = z.infer<typeof forexPairOverrideSchema>;

const pairOverridesSchema = z.record(forexPairSchema, forexPairOverrideSchema);

const enabledStrategiesSchema = z
  .array(forexStrategyIdSchema)
  .refine((ids) => new Set(ids).size === ids.length, { message: "repeated strategy" })
  .nullable();

// docs/adr/0090 section 3. A null means the default the table there names: no capital (no run),
// the strategy's own risk fraction, OANDA's margin rate or ESMA's, the engine's slippage, no
// spread for a pair without its own (no run for it), all three catalog strategies.
export const forexStudySettingsSchema = z.strictObject({
  accountCurrency: forexAccountCurrencySchema,
  capitalMinor: z.int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
  riskFraction: riskFractionSchema.nullable(),
  leverage: leverageSchema.nullable(),
  slippagePips: slippagePipsSchema.nullable(),
  spreadPips: spreadPipsSchema.nullable(),
  pairOverrides: pairOverridesSchema,
  enabledStrategies: enabledStrategiesSchema,
});
export type ForexStudySettings = z.infer<typeof forexStudySettingsSchema>;

export const forexStudySettingsPatchSchema = forexStudySettingsSchema.partial();
export type ForexStudySettingsPatch = z.infer<typeof forexStudySettingsPatchSchema>;
export type ForexStudySettingsPatchInput = z.input<typeof forexStudySettingsPatchSchema>;

export const DEFAULT_STUDY_SETTINGS: ForexStudySettings = {
  accountCurrency: "USD",
  capitalMinor: null,
  riskFraction: null,
  leverage: null,
  slippagePips: null,
  spreadPips: null,
  pairOverrides: {},
  enabledStrategies: null,
};

// Minor units of one currency mean nothing in another: a new currency clears the capital unless
// the same write states one.
export function applyStudySettingsPatch(
  current: ForexStudySettings,
  patch: ForexStudySettingsPatch,
): ForexStudySettings {
  const currencyChanged =
    patch.accountCurrency !== undefined && patch.accountCurrency !== current.accountCurrency;
  const next = { ...current };
  for (const key of Object.keys(patch) as (keyof ForexStudySettingsPatch)[]) {
    if (patch[key] !== undefined) Object.assign(next, { [key]: patch[key] });
  }
  if (currencyChanged && patch.capitalMinor === undefined) next.capitalMinor = null;
  return next;
}

export interface StudySettingsRow {
  accountCurrency: string;
  capitalMinor: number | null;
  riskFraction: string | null;
  leverage: string | null;
  slippagePips: string | null;
  spreadPips: string | null;
  pairOverrides: unknown;
  enabledStrategies: unknown;
}

function fieldOr<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : fallback;
}

// Validated on read as on write: a stored value that no longer parses (a catalog id retired, a
// bound narrowed) reads as its default rather than reaching a run.
export function readStudySettings(row: StudySettingsRow | undefined): ForexStudySettings {
  if (row === undefined) return DEFAULT_STUDY_SETTINGS;
  const shape = forexStudySettingsSchema.shape;
  const fallback = DEFAULT_STUDY_SETTINGS;
  return {
    accountCurrency: fieldOr(shape.accountCurrency, row.accountCurrency, fallback.accountCurrency),
    capitalMinor: fieldOr(shape.capitalMinor, row.capitalMinor, fallback.capitalMinor),
    riskFraction: fieldOr(shape.riskFraction, row.riskFraction, fallback.riskFraction),
    leverage: fieldOr(shape.leverage, row.leverage, fallback.leverage),
    slippagePips: fieldOr(shape.slippagePips, row.slippagePips, fallback.slippagePips),
    spreadPips: fieldOr(shape.spreadPips, row.spreadPips, fallback.spreadPips),
    pairOverrides: fieldOr(shape.pairOverrides, row.pairOverrides, fallback.pairOverrides),
    enabledStrategies: fieldOr(
      shape.enabledStrategies,
      row.enabledStrategies,
      fallback.enabledStrategies,
    ),
  };
}

export function overridesForPairs(
  overrides: ForexStudySettings["pairOverrides"],
  pairs: readonly ForexPair[],
): ForexStudySettings["pairOverrides"] {
  return Object.fromEntries(Object.entries(overrides).filter(([pair]) => pairs.includes(pair)));
}
