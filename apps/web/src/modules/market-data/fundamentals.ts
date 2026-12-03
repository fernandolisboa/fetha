import { Decimal } from "decimal.js";

import type { StatementBasis, StatementChart, StatementForm } from "./schema";
import type { CompanyStatement } from "./adapters/cvm/schema";
import { daysBetween, MAX_QUARTER_DAYS } from "./adapters/cvm/statements-parser";

export interface TrailingTwelveMonths {
  cnpj: string;
  form: StatementForm;
  periodEnd: string;
  version: number;
  deliveredOn: string;
  chart: StatementChart;
  basis: StatementBasis;
  documentUrl: string | null;
  // `null` when any of the four quarters lacks the line, or the chain of
  // quarters ending at `periodEnd` is incomplete.
  revenue: Decimal | null;
  ebit: Decimal | null;
  netIncome: Decimal | null;
  totalAssets: Decimal | null;
  currentAssets: Decimal | null;
  cash: Decimal | null;
  shortTermInvestments: Decimal | null;
  propertyPlantEquipment: Decimal | null;
  currentLiabilities: Decimal | null;
  shortTermDebt: Decimal | null;
  longTermDebt: Decimal | null;
  equity: Decimal | null;
  sharesOn: Decimal | null;
  sharesPn: Decimal | null;
}

interface Income {
  revenue: Decimal | null;
  ebit: Decimal | null;
  netIncome: Decimal | null;
}

interface Quarter extends Income {
  start: string;
  from: readonly CompanyStatement[];
}

const UNKNOWN_INCOME: Income = { revenue: null, ebit: null, netIncome: null };

// Shorter than this, an annual statement is a stub (a fiscal-year change),
// not a year.
const MIN_YEAR_DAYS = 360;

function decimalOf(value: string | null): Decimal | null {
  return value === null ? null : new Decimal(value);
}

function minus(left: Decimal | null, right: Decimal | null): Decimal | null {
  return left === null || right === null ? null : left.minus(right);
}

function dayAfter(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function dayBefore(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 1);
  return date.toISOString().slice(0, 10);
}

function periodKey(statement: CompanyStatement): string {
  return `${statement.form}|${statement.periodEnd}`;
}

// What a reader on `date` could have known (docs/adr/0083): each period's
// newest version among those delivered on or before `date`. A restatement
// delivered later stays invisible until its own delivery date, and the
// version it replaces stays visible until then. A statement delivered on
// `date` itself is usually filed after that day's close, so a reader
// pairing it with prices must use the next session's close, or pass the
// day before.
export function fundamentalsAsOf(
  statements: readonly CompanyStatement[],
  cnpj: string,
  date: string,
): CompanyStatement[] {
  const byPeriod = new Map<string, CompanyStatement>();
  for (const statement of statements) {
    if (statement.cnpj !== cnpj || statement.deliveredOn > date) {
      continue;
    }
    const existing = byPeriod.get(periodKey(statement));
    if (!existing || statement.version > existing.version) {
      byPeriod.set(periodKey(statement), statement);
    }
  }
  return [...byPeriod.values()].sort(
    (left, right) =>
      left.periodEnd.localeCompare(right.periodEnd) || right.form.localeCompare(left.form),
  );
}

function yearToDate(statement: CompanyStatement): Income {
  return {
    revenue: decimalOf(statement.revenueYearToDate),
    ebit: decimalOf(statement.ebitYearToDate),
    netIncome: decimalOf(statement.netIncomeYearToDate),
  };
}

// Quarters keyed by their end. ITRs carry their own quarter; there is no
// fourth-quarter ITR, so the fourth quarter is the DFP's year minus the
// nine months of the same fiscal year's third ITR.
function quartersOf(statements: readonly CompanyStatement[]): Map<string, Quarter> {
  const quarters = new Map<string, Quarter>();
  for (const statement of statements) {
    if (statement.form === "itr" && statement.quarterStart !== null) {
      quarters.set(statement.periodEnd, {
        start: statement.quarterStart,
        from: [statement],
        revenue: decimalOf(statement.revenueQuarter),
        ebit: decimalOf(statement.ebitQuarter),
        netIncome: decimalOf(statement.netIncomeQuarter),
      });
    }
  }
  for (const annual of statements) {
    if (annual.form !== "dfp" || annual.fiscalYearStart === null) {
      continue;
    }
    const nineMonths = statements
      .filter(
        (candidate) =>
          candidate.form === "itr" &&
          candidate.fiscalYearStart === annual.fiscalYearStart &&
          candidate.periodEnd < annual.periodEnd &&
          daysBetween(candidate.periodEnd, annual.periodEnd) <= MAX_QUARTER_DAYS,
      )
      .at(-1);
    if (!nineMonths) {
      continue;
    }
    const year = yearToDate(annual);
    const sofar = yearToDate(nineMonths);
    quarters.set(annual.periodEnd, {
      start: dayAfter(nineMonths.periodEnd),
      from: [annual, nineMonths],
      revenue: minus(year.revenue, sofar.revenue),
      ebit: minus(year.ebit, sofar.ebit),
      netIncome: minus(year.netIncome, sofar.netIncome),
    });
  }
  return quarters;
}

function sum(values: readonly (Decimal | null)[]): Decimal | null {
  return values.reduce<Decimal | null>(
    (total, value) => (total === null || value === null ? null : total.plus(value)),
    new Decimal(0),
  );
}

function trailingIncome(statements: readonly CompanyStatement[], newest: CompanyStatement): Income {
  if (newest.form === "dfp") {
    const spansYear =
      newest.fiscalYearStart !== null &&
      daysBetween(newest.fiscalYearStart, newest.periodEnd) >= MIN_YEAR_DAYS;
    return spansYear ? yearToDate(newest) : UNKNOWN_INCOME;
  }
  const quarters = quartersOf(statements);
  const chain: Quarter[] = [];
  let end = newest.periodEnd;
  for (let count = 0; count < 4; count += 1) {
    const quarter = quarters.get(end);
    if (!quarter) {
      return UNKNOWN_INCOME;
    }
    chain.push(quarter);
    end = dayBefore(quarter.start);
  }
  // Consolidated and individual figures, or two charts, do not add up.
  const comparable = chain
    .flatMap((quarter) => quarter.from)
    .every((statement) => statement.basis === newest.basis && statement.chart === newest.chart);
  if (!comparable) {
    return UNKNOWN_INCOME;
  }
  return {
    revenue: sum(chain.map((quarter) => quarter.revenue)),
    ebit: sum(chain.map((quarter) => quarter.ebit)),
    netIncome: sum(chain.map((quarter) => quarter.netIncome)),
  };
}

// Trailing-twelve-month income and the newest balance sheet of one
// company, from the statements `fundamentalsAsOf` returned (docs/adr/0083).
// Amounts are reais, exact.
export function trailingTwelveMonths(
  statements: readonly CompanyStatement[],
): TrailingTwelveMonths | null {
  const newest = statements.at(-1);
  if (!newest) {
    return null;
  }
  return {
    cnpj: newest.cnpj,
    form: newest.form,
    periodEnd: newest.periodEnd,
    version: newest.version,
    deliveredOn: newest.deliveredOn,
    chart: newest.chart,
    basis: newest.basis,
    documentUrl: newest.documentUrl,
    ...trailingIncome(statements, newest),
    totalAssets: decimalOf(newest.totalAssets),
    currentAssets: decimalOf(newest.currentAssets),
    cash: decimalOf(newest.cash),
    shortTermInvestments: decimalOf(newest.shortTermInvestments),
    propertyPlantEquipment: decimalOf(newest.propertyPlantEquipment),
    currentLiabilities: decimalOf(newest.currentLiabilities),
    shortTermDebt: decimalOf(newest.shortTermDebt),
    longTermDebt: decimalOf(newest.longTermDebt),
    equity: decimalOf(newest.equity),
    sharesOn: decimalOf(newest.sharesOn),
    sharesPn: decimalOf(newest.sharesPn),
  };
}
