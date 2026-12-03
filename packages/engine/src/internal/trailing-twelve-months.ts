import Decimal from "decimal.js";
import type { Instant, SessionDate } from "@fetha/contracts";
import type { CompanyStatement, StatementIncome } from "../api";
import { addDays, daysBetween } from "./calendar-days";
import { isAtOrBefore } from "./instant";
import { codeUnitCompare } from "./order";

// ADR-0083: shorter than this, an annual statement is a stub (a fiscal-year change), not a year;
// longer than MAX_QUARTER_DAYS between two period ends, they are not consecutive quarters.
const MIN_YEAR_DAYS = 360;
const MAX_QUARTER_DAYS = 100;

type Quarter = { start: SessionDate; from: readonly CompanyStatement[]; ebit: Decimal | null };

const formOrder = (statement: CompanyStatement): number => (statement.form === "annual" ? 1 : 0);

export function compareStatementPeriods(a: CompanyStatement, b: CompanyStatement): number {
  return codeUnitCompare(a.periodEnd, b.periodEnd) || formOrder(a) - formOrder(b);
}

// ADR-0083's point-in-time read: each period's newest version among those visible at `at`, oldest
// period first, an annual statement after a quarterly one ending the same day.
export function statementsVisibleAt(
  statements: readonly CompanyStatement[],
  company: string,
  at: Instant,
): CompanyStatement[] {
  const byPeriod = new Map<string, CompanyStatement>();
  for (const statement of statements) {
    if (statement.company !== company || !isAtOrBefore(statement.asOf, at)) continue;
    const key = `${statement.form}|${statement.periodEnd}`;
    const existing = byPeriod.get(key);
    if (!existing || statement.version > existing.version) byPeriod.set(key, statement);
  }
  return [...byPeriod.values()].sort(compareStatementPeriods);
}

function operatingIncome(income: StatementIncome): Decimal | null {
  if (income.ebit === null || income.equityMethodIncome === null) return null;
  return new Decimal(income.ebit).minus(new Decimal(income.equityMethodIncome));
}

function minus(left: Decimal | null, right: Decimal | null): Decimal | null {
  return left === null || right === null ? null : left.minus(right);
}

// There is no fourth-quarter ITR: the fourth quarter is the annual statement minus the nine months
// of the same fiscal year's third quarterly one.
function quartersOf(statements: readonly CompanyStatement[]): Map<SessionDate, Quarter> {
  const quarters = new Map<SessionDate, Quarter>();
  for (const statement of statements) {
    if (statement.form !== "quarterly" || statement.quarterStart === null) continue;
    if (statement.quarter === null) continue;
    quarters.set(statement.periodEnd, {
      start: statement.quarterStart,
      from: [statement],
      ebit: operatingIncome(statement.quarter),
    });
  }
  for (const year of statements) {
    if (year.form !== "annual") continue;
    const nineMonths = statements
      .filter(
        (candidate) =>
          candidate.form === "quarterly" &&
          candidate.fiscalYearStart === year.fiscalYearStart &&
          candidate.periodEnd < year.periodEnd &&
          daysBetween(candidate.periodEnd, year.periodEnd) <= MAX_QUARTER_DAYS,
      )
      .at(-1);
    if (!nineMonths) continue;
    quarters.set(year.periodEnd, {
      start: addDays(nineMonths.periodEnd, 1),
      from: [year, nineMonths],
      ebit: minus(operatingIncome(year.yearToDate), operatingIncome(nineMonths.yearToDate)),
    });
  }
  return quarters;
}

// Trailing-twelve-month EBIT without the equity-method result (ADR-0087: `3.05` - `3.04.06`) ending
// at the newest of `statements`, which `statementsVisibleAt` returned; null when the chain of
// quarters is broken, mixes bases or charts, or lacks a line.
export function trailingEbit(statements: readonly CompanyStatement[]): Decimal | null {
  const newest = statements.at(-1);
  if (!newest) return null;
  if (newest.form === "annual") {
    const spansYear = daysBetween(newest.fiscalYearStart, newest.periodEnd) >= MIN_YEAR_DAYS;
    return spansYear ? operatingIncome(newest.yearToDate) : null;
  }
  const quarters = quartersOf(statements);
  const chain: Quarter[] = [];
  let end = newest.periodEnd;
  for (let count = 0; count < 4; count += 1) {
    const quarter = quarters.get(end);
    if (!quarter) return null;
    chain.push(quarter);
    end = addDays(quarter.start, -1);
  }
  const comparable = chain
    .flatMap((quarter) => quarter.from)
    .every((statement) => statement.basis === newest.basis && statement.chart === newest.chart);
  if (!comparable) return null;
  return chain.reduce<Decimal | null>(
    (total, quarter) => (total === null || quarter.ebit === null ? null : total.plus(quarter.ebit)),
    new Decimal(0),
  );
}
