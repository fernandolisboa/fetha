import { decimalStringSchema, type DecimalString, type Instant } from "@fetha/contracts";
import type {
  CompanyListing,
  CompanyStatement as EngineStatement,
  ListedShareCount,
  StatementIncome,
} from "@fetha/engine";

import type {
  CompanySectorEntry,
  CompanyStatement as StoredStatement,
  CompanyTickerRow,
  ListedShare,
} from "@/modules/market-data";

// A ticker the registry stopped listing leaves its company within days, while one partial file
// does not drop the tickers it omits (docs/adr/0087).
const FRESH_LISTING_DAYS = 10;

const DAY_MS = 86_400_000;
const ROOT_LENGTH = 4;

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

// São Paulo has been on a fixed UTC-3 since Brazil dropped DST in 2019, so its days start at
// 03:00 UTC.
function startOfDayInSaoPaulo(date: string): Instant {
  return `${date}T03:00:00.000Z`;
}

function decimalOrNull(value: string | null): DecimalString | null {
  return value === null ? null : decimalStringSchema.parse(value);
}

function income(ebit: string | null, equityMethodIncome: string | null): StatementIncome {
  return { ebit: decimalOrNull(ebit), equityMethodIncome: decimalOrNull(equityMethodIncome) };
}

function filedCount(value: string | null): number | null {
  if (value === null) return null;
  const count = Number(value);
  return Number.isSafeInteger(count) ? count : null;
}

function filedCapitalOf(statement: StoredStatement): EngineStatement["filedCapital"] {
  const onCapital = filedCount(statement.filedOnCapital);
  const onTreasury = filedCount(statement.filedOnTreasury);
  const pnCapital = filedCount(statement.filedPnCapital);
  const pnTreasury = filedCount(statement.filedPnTreasury);
  if (onCapital === null || onTreasury === null || pnCapital === null || pnTreasury === null) {
    return null;
  }
  return {
    on: { capital: onCapital, treasury: onTreasury },
    pn: { capital: pnCapital, treasury: pnTreasury },
  };
}

// A statement delivered on a session's day is usually filed after that day's close, so it becomes
// visible only when the day ends (docs/adr/0087, "No look-ahead").
export function engineStatement(statement: StoredStatement): EngineStatement {
  const quarterly = statement.form === "itr";
  return {
    company: statement.cnpj,
    form: quarterly ? "quarterly" : "annual",
    periodEnd: statement.periodEnd,
    version: statement.version,
    asOf: startOfDayInSaoPaulo(addDays(statement.deliveredOn, 1)),
    basis: statement.basis,
    chart: statement.chart,
    // A statement without an income statement has no fiscal year start: its period end stands in,
    // so it still counts as the newest statement and reads as incomplete rather than vanishing.
    fiscalYearStart: statement.fiscalYearStart ?? statement.periodEnd,
    quarterStart: statement.quarterStart,
    quarter: quarterly ? income(statement.ebitQuarter, statement.equityMethodIncomeQuarter) : null,
    yearToDate: income(statement.ebitYearToDate, statement.equityMethodIncomeYearToDate),
    balance: {
      totalAssets: decimalOrNull(statement.totalAssets),
      currentAssets: decimalOrNull(statement.currentAssets),
      cash: decimalOrNull(statement.cash),
      shortTermInvestments: decimalOrNull(statement.shortTermInvestments),
      longTermReceivables: decimalOrNull(statement.longTermReceivables),
      longTermInventories: decimalOrNull(statement.longTermInventories),
      longTermBiologicalAssets: decimalOrNull(statement.longTermBiologicalAssets),
      investmentProperty: decimalOrNull(statement.investmentProperty),
      propertyPlantEquipment: decimalOrNull(statement.propertyPlantEquipment),
      intangibles: decimalOrNull(statement.intangibles),
      goodwill: decimalOrNull(statement.goodwill),
      currentLiabilities: decimalOrNull(statement.currentLiabilities),
      shortTermDebt: decimalOrNull(statement.shortTermDebt),
      longTermDebt: decimalOrNull(statement.longTermDebt),
      nonControllingInterest: decimalOrNull(statement.nonControllingInterest),
    },
    filedCapital: filedCapitalOf(statement),
  };
}

export interface CompanyUniverse {
  companies: CompanyListing[];
  shareCounts: ListedShareCount[];
}

export interface CompanyUniverseInput {
  companyTickers: readonly CompanyTickerRow[];
  sectors: readonly CompanySectorEntry[];
  listedShares: readonly ListedShare[];
}

function freshListedShares(listedShares: readonly ListedShare[]): ListedShare[] {
  const newest = listedShares.reduce<string | null>(
    (max, share) => (max === null || share.session > max ? share.session : max),
    null,
  );
  if (newest === null) return [];
  return listedShares.filter((share) => daysBetween(share.session, newest) <= FRESH_LISTING_DAYS);
}

function rootOwners(companyTickers: readonly CompanyTickerRow[]): Map<string, string> {
  const claims = new Map<string, Set<string>>();
  for (const { ticker, cnpj } of companyTickers) {
    const root = ticker.slice(0, ROOT_LENGTH);
    claims.set(root, (claims.get(root) ?? new Set()).add(cnpj));
  }
  const owners = new Map<string, string>();
  for (const [root, cnpjs] of claims) {
    const [only] = cnpjs;
    if (cnpjs.size === 1 && only !== undefined) owners.set(root, only);
  }
  return owners;
}

// Every company with an FCA ticker, listed with the registry's fresh shares whose root one of its
// FCA tickers shares and no other company claims (docs/adr/0087, "Data additions").
export function companyUniverse(input: CompanyUniverseInput): CompanyUniverse {
  const owners = rootOwners(input.companyTickers);
  const sectorOf = new Map(input.sectors.map((entry) => [entry.cnpj, entry.sector]));
  const sharesOf = new Map<string, ListedShare[]>();
  for (const share of freshListedShares(input.listedShares)) {
    const owner = owners.get(share.ticker.slice(0, ROOT_LENGTH));
    if (owner === undefined) continue;
    sharesOf.set(owner, [...(sharesOf.get(owner) ?? []), share]);
  }

  const cnpjs = [...new Set(input.companyTickers.map((row) => row.cnpj))].sort();
  const companies: CompanyListing[] = cnpjs.map((cnpj) => ({
    company: cnpj,
    sector: sectorOf.get(cnpj) ?? "other",
    tickers: (sharesOf.get(cnpj) ?? [])
      .map((share) => ({ ticker: share.ticker, shareClass: share.shareClass }))
      .sort((a, b) => a.ticker.localeCompare(b.ticker)),
  }));
  const shareCounts: ListedShareCount[] = [...sharesOf.values()]
    .flat()
    .filter((share) => Number.isSafeInteger(Number(share.shares)))
    .map((share) => ({
      ticker: share.ticker,
      shares: Number(share.shares),
      session: share.session,
      asOf: startOfDayInSaoPaulo(share.session),
    }))
    .sort((a, b) => a.ticker.localeCompare(b.ticker));
  return { companies, shareCounts };
}
