import { Decimal } from "decimal.js";
import { z } from "zod";
import {
  lotRuleSchema,
  MAX_TARGET_ASSETS,
  rebalanceCalendarSchema,
  rebalanceModeSchema,
  rebalanceTargetSchema,
  WEIGHT_SCALE,
  weightMillionths,
  type RebalanceTarget,
} from "@fetha/contracts";

import { parseCentavosInput } from "@/lib/format/parse-money";
import { parsePtBrDecimal } from "@/lib/format/parse-decimal";

const PERCENT_DECIMALS = WEIGHT_SCALE - 2;
const text = z.string().max(32);

// The Carteira-alvo editor's fields as typed (pt-BR percent and money strings); the server turns
// them into the contract's `RebalanceTarget`, which is the one validator (docs/adr/0093).
export const targetFormSchema = z.strictObject({
  assets: z
    .array(z.strictObject({ ticker: z.string().trim().toUpperCase().max(12), percent: text }))
    .max(MAX_TARGET_ASSETS),
  cashPercent: text,
  calendar: z.union([rebalanceCalendarSchema, z.literal("none")]),
  bandPercent: text,
  minimumTrade: text,
  mode: rebalanceModeSchema,
  lots: lotRuleSchema,
});
export type TargetForm = z.infer<typeof targetFormSchema>;

// "30" or "12,5" percent → "0.300000" / "0.125000"; null beyond four decimals of a percent (six
// of a weight) or above 100%.
export function percentToWeight(raw: string): string | null {
  const percent = parsePtBrDecimal(raw.trim() === "" ? "0" : raw, PERCENT_DECIMALS);
  if (!percent || percent.gt(100)) return null;
  return percent.dividedBy(100).toFixed(WEIGHT_SCALE);
}

// The sum the editor shows, in millionths of 1, or null while a field does not parse.
export function formWeightMillionths(
  form: Pick<TargetForm, "assets" | "cashPercent">,
): number | null {
  let sum = 0;
  for (const raw of [...form.assets.map((asset) => asset.percent), form.cashPercent]) {
    const weight = percentToWeight(raw);
    if (weight === null) return null;
    sum += weightMillionths(weight);
  }
  return sum;
}

export function targetFromForm(form: TargetForm): RebalanceTarget | null {
  const assets = form.assets
    .map((asset) => ({ ...asset, ticker: asset.ticker.trim().toUpperCase() }))
    .filter((asset) => asset.ticker !== "");
  const weights = assets.map((asset) => percentToWeight(asset.percent));
  const cashWeight = percentToWeight(form.cashPercent);
  const band = form.bandPercent.trim() === "" ? null : percentToWeight(form.bandPercent);
  const minimumTrade = form.minimumTrade.trim() === "" ? 0 : parseCentavosInput(form.minimumTrade);
  if (weights.includes(null) || cashWeight === null || minimumTrade === null) return null;
  if (form.bandPercent.trim() !== "" && band === null) return null;
  const parsed = rebalanceTargetSchema.safeParse({
    assets: assets.map((asset, index) => ({ ticker: asset.ticker, weight: weights[index] })),
    cashWeight,
    policy: {
      calendar: form.calendar === "none" ? null : form.calendar,
      band,
      minimumTrade,
      mode: form.mode,
      lots: form.lots,
    },
  });
  return parsed.success ? parsed.data : null;
}

export function formFromTarget(target: RebalanceTarget): TargetForm {
  const percent = (weight: string) => {
    const value = new Decimal(weight).times(100);
    return value
      .toFixed(PERCENT_DECIMALS)
      .replace(/\.?0+$/, "")
      .replace(".", ",");
  };
  return {
    assets: target.assets.map((asset) => ({
      ticker: asset.ticker,
      percent: percent(asset.weight),
    })),
    cashPercent: percent(target.cashWeight),
    calendar: target.policy.calendar ?? "none",
    bandPercent: target.policy.band === null ? "" : percent(target.policy.band),
    minimumTrade:
      target.policy.minimumTrade === 0
        ? ""
        : new Decimal(target.policy.minimumTrade).dividedBy(100).toFixed(2).replace(".", ","),
    mode: target.policy.mode,
    lots: target.policy.lots,
  };
}
