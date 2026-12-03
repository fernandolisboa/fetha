import type { DecimalString, ForexAccountCurrency } from "@fetha/contracts";

import { fractionToPercentInputValue } from "@/lib/format/percent";

import {
  currencyMinorDigits,
  minorUnitsToInput,
  parseForexMoneyInput,
  parsePercentInput,
  parsePipsInput,
} from "./format";
import type { ForexPair } from "./forex-types";
import { t } from "./strings";
import {
  forexStudySettingsSchema,
  type ForexStudySettings,
  type ForexStudySettingsPatch,
} from "./study-settings";

export interface StudyAccountFormValues {
  currency: ForexAccountCurrency;
  capital: string;
  risk: string;
  leverage: string;
  slippage: string;
  spread: string;
  pairSpreads: Partial<Record<ForexPair, string>>;
}

type FieldName = "capital" | "risk" | "leverage" | "slippage" | "spread" | `pair:${ForexPair}`;
export type StudyAccountFormErrors = Partial<Record<FieldName, string>>;

export type StudyAccountFormResult =
  { ok: true; patch: ForexStudySettingsPatch } | { ok: false; errors: StudyAccountFormErrors };

const errors = t.study.dialog.errors;
const shape = forexStudySettingsSchema.shape;

function decimalInput(value: DecimalString | null): string {
  return value === null ? "" : value.replace(".", ",");
}

export function studyAccountFormValues(
  settings: ForexStudySettings,
  pairs: readonly ForexPair[],
): StudyAccountFormValues {
  return {
    currency: settings.accountCurrency,
    capital:
      settings.capitalMinor === null
        ? ""
        : minorUnitsToInput(settings.capitalMinor, settings.accountCurrency),
    risk: settings.riskFraction === null ? "" : fractionToPercentInputValue(settings.riskFraction),
    leverage: decimalInput(settings.leverage),
    slippage: decimalInput(settings.slippagePips),
    spread: decimalInput(settings.spreadPips),
    pairSpreads: Object.fromEntries(
      pairs.map((pair) => [pair, decimalInput(settings.pairOverrides[pair]?.spreadPips ?? null)]),
    ),
  };
}

// An empty field is the setting's default (null); a filled one must pass the same schema the
// action parses with, so the bounds live in one place (docs/adr/0090 section 3).
function field<T>(
  raw: string,
  parse: (raw: string) => unknown,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): { ok: true; value: T | null } | { ok: false } {
  if (raw.trim() === "") return { ok: true, value: null };
  const parsed = parse(raw);
  if (parsed === null) return { ok: false };
  const checked = schema.safeParse(parsed);
  return checked.success ? { ok: true, value: checked.data } : { ok: false };
}

export function readStudyAccountForm(
  values: StudyAccountFormValues,
  pairs: readonly ForexPair[],
  currentOverrides: ForexStudySettings["pairOverrides"],
): StudyAccountFormResult {
  const found: StudyAccountFormErrors = {};
  const capital = field(
    values.capital,
    (raw) => parseForexMoneyInput(raw, values.currency),
    shape.capitalMinor,
  );
  if (!capital.ok) found.capital = errors.capital(currencyMinorDigits(values.currency));
  const risk = field(values.risk, parsePercentInput, shape.riskFraction);
  if (!risk.ok) found.risk = errors.risk;
  const leverage = field(values.leverage, parsePipsInput, shape.leverage);
  if (!leverage.ok) found.leverage = errors.leverage;
  const slippage = field(values.slippage, parsePipsInput, shape.slippagePips);
  if (!slippage.ok) found.slippage = errors.slippage;
  const spread = field(values.spread, parsePipsInput, shape.spreadPips);
  if (!spread.ok) found.spread = errors.spread;

  // Every pair of the list is named: its override with the spread set or cleared, or null when
  // nothing of its own is left (the patch merges per pair, docs/adr/0090 section 3).
  const pairOverrides: NonNullable<ForexStudySettingsPatch["pairOverrides"]> = {};
  for (const pair of pairs) {
    const pairSpread = field(values.pairSpreads[pair] ?? "", parsePipsInput, shape.spreadPips);
    if (!pairSpread.ok) {
      found[`pair:${pair}`] = errors.spread;
      continue;
    }
    const { swapPipsPerNight } = currentOverrides[pair] ?? {};
    const override = {
      ...(pairSpread.value === null ? {} : { spreadPips: pairSpread.value }),
      ...(swapPipsPerNight === undefined ? {} : { swapPipsPerNight }),
    };
    pairOverrides[pair] = Object.keys(override).length > 0 ? override : null;
  }

  if (
    !capital.ok ||
    !risk.ok ||
    !leverage.ok ||
    !slippage.ok ||
    !spread.ok ||
    Object.keys(found).length > 0
  ) {
    return { ok: false, errors: found };
  }
  return {
    ok: true,
    patch: {
      accountCurrency: values.currency,
      capitalMinor: capital.value,
      riskFraction: risk.value,
      leverage: leverage.value,
      slippagePips: slippage.value,
      spreadPips: spread.value,
      pairOverrides,
    },
  };
}
