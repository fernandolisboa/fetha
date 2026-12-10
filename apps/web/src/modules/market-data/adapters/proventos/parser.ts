import { positiveDecimalSchema } from "@fetha/contracts";

import type { CashDistributionKind } from "../../schema";

import { cashDividendLabelToKind, listedSupplementCompanyResponseSchema } from "./schema";

export interface ParsedCashDistribution {
  ticker: string;
  isin: string;
  kind: CashDistributionKind;
  amountPerShare: string;
  lastComSession: string;
  paymentDate: string | null;
  approvedOn: string;
}

export interface ParseCashDividendsResult {
  rows: ParsedCashDistribution[];
  malformed: number;
  skipped: number;
}

// B3's own Brazilian number format, the same strictness as b3-indexes'
// (ADR-0062, #289): never a locale guess, and a provider string that fails
// this never reaches `Decimal`'s own constructor, which would quote it
// verbatim in a thrown message.
const BRAZILIAN_NUMBER_PATTERN = /^\d{1,3}(\.\d{3})*(,\d+)?$/;
const BR_DATE_PATTERN = /^(\d{2})\/(\d{2})\/(\d{4})$/;

// Returns the dot-decimal string exactly as B3 published it (docs/adr/0091
// "amounts stored exactly"), never a `Decimal`-normalized one: `Decimal`
// drops insignificant trailing zeros (`0,50` would become `"0.5"`), which is
// not what the provider published. `positiveDecimalSchema` only validates
// that the normalized text is a real, non-negative decimal.
function parseBrazilianRate(value: string): string | null {
  const trimmed = value.trim();
  if (!BRAZILIAN_NUMBER_PATTERN.test(trimmed)) {
    return null;
  }
  const normalized = trimmed.replaceAll(".", "").replace(",", ".");
  return positiveDecimalSchema.safeParse(normalized).success ? normalized : null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

// dd/mm/yyyy -> yyyy-mm-dd, `null` for the empty string an undated
// announcement publishes as `paymentDate` (docs/adr/0091).
function parseBrDate(value: string): string | null | undefined {
  if (value.trim() === "") {
    return null;
  }
  const match = BR_DATE_PATTERN.exec(value.trim());
  if (!match) {
    return undefined;
  }
  const [, day = "", month = "", year = ""] = match;
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!isValidCalendarDate(y, m, d)) {
    return undefined;
  }
  return `${year}-${month}-${day}`;
}

// AC + NOR/NPR/NPA/NPB/NPC/NPD -> 3..8, CD (units) and CT (fund quotas) -> 11
// (docs/adr/0091, B3's own ISIN layout). Anything else (rights, receipts,
// unrecognized classes) is not a ticker this table decodes.
const ACTION_CLASS_SUFFIX: Record<string, string> = {
  NOR: "3",
  NPR: "4",
  NPA: "5",
  NPB: "6",
  NPC: "7",
  NPD: "8",
};

function decodeTicker(isin: string, issuer: string): string | null {
  if (isin.length !== 12 || !isin.startsWith(`BR${issuer}`)) {
    return null;
  }
  const securityType = isin.slice(6, 8);
  const classCode = isin.slice(8, 11);
  if (securityType === "CD" || securityType === "CT") {
    return `${issuer}11`;
  }
  if (securityType === "AC") {
    const suffix = ACTION_CLASS_SUFFIX[classCode];
    return suffix ? `${issuer}${suffix}` : null;
  }
  return null;
}

// `GetListedSupplementCompany/<issuer>` -> this issuer's own kept rows, plus
// how many the response carried but could not be kept (docs/adr/0091): a
// row whose fields fail Zod or whose rate/dates fail to parse is "malformed"
// (a provider or parsing problem worth seeing in the nightly report); a row
// that parses fine but whose ISIN does not decode to a ticker (a right, a
// subscription receipt, an unrecognized class) is "skipped" (expected, not
// a provider problem). An unknown issuer code answers one company with an
// empty `cashDividends`, which parses to zero rows of either kind.
export function parseCashDividends(issuer: string, body: unknown): ParseCashDividendsResult {
  const parsed = listedSupplementCompanyResponseSchema.parse(body);
  const company = parsed[0];
  if (!company) {
    return { rows: [], malformed: 0, skipped: 0 };
  }

  const rows: ParsedCashDistribution[] = [];
  let malformed = 0;
  let skipped = 0;
  for (const dividend of company.cashDividends) {
    const kind = cashDividendLabelToKind[dividend.label];
    const amount = parseBrazilianRate(dividend.rate);
    const lastComSession = parseBrDate(dividend.lastDatePrior);
    const paymentDate = parseBrDate(dividend.paymentDate);
    const approvedOn = parseBrDate(dividend.approvedOn);
    if (
      kind === undefined ||
      amount === null ||
      lastComSession === undefined ||
      lastComSession === null ||
      paymentDate === undefined ||
      approvedOn === undefined ||
      approvedOn === null
    ) {
      malformed += 1;
      continue;
    }
    const ticker = decodeTicker(dividend.isinCode, issuer);
    if (ticker === null) {
      skipped += 1;
      continue;
    }
    rows.push({
      ticker,
      isin: dividend.isinCode,
      kind,
      amountPerShare: amount,
      lastComSession,
      paymentDate,
      approvedOn,
    });
  }
  return { rows, malformed, skipped };
}
