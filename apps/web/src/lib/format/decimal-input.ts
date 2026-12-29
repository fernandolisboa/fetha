// A strategy's decimal fields, typed the pt-BR way (see parse-decimal.ts) but
// with a sign and any number of decimals, and kept as typed: "0,0" is on the
// way to "0,05", so nothing is normalized through Decimal.
const MAX_LENGTH = 32;
const PT_BR = /^([-−])?([1-9]\d{0,2}(?:\.\d{3})+|\d+)(?:,(\d+))?$/;
const DOTTED = /^[-−]?\d+\.\d+$/;

export function parseDecimalInput(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.length <= MAX_LENGTH ? PT_BR.exec(trimmed) : null;
  if (!match) return null;
  const [, sign, integer = "", decimals] = match;
  const value = `${sign ? "-" : ""}${integer.replaceAll(".", "")}`;
  return decimals === undefined ? value : `${value}.${decimals}`;
}

export function formatDecimalInput(value: string): string {
  return value.replace(".", ",");
}

export function usesDotAsDecimal(raw: string): boolean {
  const trimmed = raw.trim();
  return DOTTED.test(trimmed) && parseDecimalInput(trimmed) === null;
}
