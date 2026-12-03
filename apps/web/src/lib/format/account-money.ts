import type { AccountMoney } from "@fetha/engine";

const MINUS_SIGN = "−";

// A forex account's own money (ADR-0088): an integer count of the account currency's minor
// unit, never BRL centavos — `formatBRL`'s own money rule, just for a currency that is not the
// real. Only USD is formatted here: every illustrative forex lesson uses a USD account
// (ADR-0088 defers BRL equivalents), so a non-USD `AccountMoney` has no caller yet and throws
// rather than silently mislabeling its currency.
export function formatAccountMoneyUSD(money: AccountMoney): string {
  if (money.currency !== "USD") {
    throw new Error(`formatAccountMoneyUSD: no USD amount, got ${money.currency}`);
  }
  const isNegative = money.minorUnits < 0;
  const absoluteMinorUnits = Math.abs(money.minorUnits);
  const dollars = Math.floor(absoluteMinorUnits / 100);
  const cents = absoluteMinorUnits % 100;
  const dollarsWithSeparators = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const centsPadded = cents.toString().padStart(2, "0");
  const sign = isNegative ? MINUS_SIGN : "";
  return `${sign}US$ ${dollarsWithSeparators},${centsPadded}`;
}
