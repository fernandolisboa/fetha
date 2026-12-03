import Decimal from "decimal.js";
import type { ForexAccountCurrency, MinorUnits } from "@fetha/contracts";
import type { AccountMoney, Result } from "../../api";
import { err, invalidInput } from "../errors";
import { minorUnitExponent } from "./currency";

// ADR-0088 section 3: every money figure is rounded once, half away from zero, with the same
// `Decimal.round()` every centavos figure uses (decimal.js's default ROUND_HALF_UP).
export function roundToMinorUnits(amount: Decimal, currency: ForexAccountCurrency): Decimal {
  return amount.times(new Decimal(10).pow(minorUnitExponent(currency))).round();
}

export function toMajorUnits(
  minorUnits: number | Decimal,
  currency: ForexAccountCurrency,
): Decimal {
  return new Decimal(minorUnits).div(new Decimal(10).pow(minorUnitExponent(currency)));
}

export function accountMoneyOf(
  minorUnits: Decimal,
  currency: ForexAccountCurrency,
  path: string,
  figure: string,
): Result<AccountMoney> {
  const value = minorUnits.toNumber();
  if (!Number.isSafeInteger(value)) {
    return err(invalidInput(path, `${figure} exceeds a safe integer of minor units`));
  }
  // A negative amount that rounds to zero yields -0, which `toEqual` and JSON tell apart from 0.
  return { ok: true, value: { currency, minorUnits: (value === 0 ? 0 : value) as MinorUnits } };
}

type MoneyOf<T> = { [K in keyof T]: T[K] extends Decimal ? AccountMoney : AccountMoney | null };

// Rounds each amount once and checks it, returning the first figure past a safe integer as
// `invalid_input` at `path`, named by its key, instead of throwing.
export function accountMoneyAll<T extends Record<string, Decimal | null>>(
  amounts: T,
  currency: ForexAccountCurrency,
  path: string,
): Result<MoneyOf<T>> {
  const money: Record<string, AccountMoney | null> = {};
  for (const [key, amount] of Object.entries(amounts)) {
    if (amount === null) {
      money[key] = null;
      continue;
    }
    const checked = accountMoneyOf(roundToMinorUnits(amount, currency), currency, path, key);
    if (!checked.ok) return checked;
    money[key] = checked.value;
  }
  return { ok: true, value: money as MoneyOf<T> };
}
