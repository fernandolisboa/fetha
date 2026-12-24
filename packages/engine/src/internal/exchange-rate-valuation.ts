import Decimal from "decimal.js";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import {
  exchangeRateValuationThresholds,
  type DatedRate,
  type ExchangeRateStanding,
  type ExchangeRateValuation,
  type ExchangeRateValuationGap,
  type ExchangeRateValuationInput,
  type ExchangeRateVerdict,
  type MonthlyValue,
  type Result,
} from "../api";
import { PROBABILITY_SCALE, RATIO_SCALE, toDecimalString } from "./decimal";
import { err, invalidInput } from "./errors";
import { RATE_SCALE, visiblePoints, type RatePoint } from "./exchange-rate-reading";
import { assertDefined } from "./invariant";
import { codeUnitCompare } from "./order";
import type { ProvenanceBase } from "./provenance";

const {
  since,
  recentMonths,
  minimumMonths,
  verdictThirds,
  maximumMonthsBehind,
  minimumRatesInMonth,
  maximumRateAgeDays,
} = exchangeRateValuationThresholds;

const DAY_MS = 86_400_000;

// Calendar days: a figure this old says nothing about today.
const isTooOld = (date: string, at: string): boolean =>
  (Date.parse(at.slice(0, 10)) - Date.parse(date)) / DAY_MS > maximumRateAgeDays;

const rateOf = (value: Decimal): DecimalString => toDecimalString(value, RATE_SCALE);
const monthOf = (date: string): string => date.slice(0, 7);
const monthNumber = (date: string): number =>
  Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

type IndexMonth = { month: SessionDate; index: Decimal };

function indexMonths({ realIndex, at }: ExchangeRateValuationInput): Result<IndexMonth[]> {
  const read: (IndexMonth & { row: number })[] = [];
  for (const [row, { month, value }] of realIndex.entries()) {
    const refuse = (field: "month" | "value", message: string) =>
      err<IndexMonth[]>(invalidInput(`realIndex[${String(row)}].${field}`, message));
    if (!month.endsWith("-01")) return refuse("month", "a month is dated on its first day");
    if (monthOf(month) > monthOf(at))
      return refuse("month", "the index cannot reach past the month of `at`");
    const index = /^\d+(\.\d+)?$/.test(value) ? new Decimal(value) : null;
    if (index === null || index.isZero())
      return refuse("value", "an index value must be a strictly positive decimal");
    read.push({ month, index, row });
  }
  read.sort((a, b) => codeUnitCompare(a.month, b.month));
  for (const [i, { month, row }] of read.entries()) {
    const previous = read[i - 1];
    if (previous && monthNumber(month) !== monthNumber(previous.month) + 1) {
      return err(
        invalidInput(
          `realIndex[${String(row)}].month`,
          "the months must follow one another, once each",
        ),
      );
    }
  }
  return { ok: true, value: read };
}

// The PTAX of the newest index month, which puts every month of the index in that month's money:
// a month is worth index x sum / (count x its index). Kept as a fraction so that comparing today
// with a month is exact.
type Money = { sum: Decimal; count: number; index: Decimal };

const inMoney = (index: Decimal, money: Money): Decimal =>
  index.mul(money.sum).div(money.index.mul(money.count));

function verdictOf(below: number, months: number): ExchangeRateVerdict {
  if (3 * below >= verdictThirds.expensive * months) return "expensive";
  return 3 * below <= verdictThirds.cheap * months ? "cheap" : "middle";
}

function standingOf(
  months: readonly IndexMonth[],
  money: Money,
  rate: Decimal,
): ExchangeRateStanding {
  const count = months.length;
  const todayScaled = rate.mul(money.index).mul(money.count);
  const below = months.filter((m) => todayScaled.gt(m.index.mul(money.sum))).length;
  const total = months.reduce((sum, m) => sum.add(m.index), new Decimal(0));
  const average = inMoney(total, money).div(count);
  return {
    from: assertDefined(months[0], "exchange-rate-valuation: first month").month,
    to: assertDefined(months.at(-1), "exchange-rate-valuation: last month").month,
    months: count,
    shareBelow: toDecimalString(new Decimal(below).div(count), PROBABILITY_SCALE),
    average: rateOf(average),
    distance: toDecimalString(rate.div(average).sub(1), PROBABILITY_SCALE),
    verdict: verdictOf(below, count),
  };
}

type Real = NonNullable<ExchangeRateValuation["real"]>;

function realReading(
  months: readonly IndexMonth[],
  points: readonly RatePoint[],
): Real | ExchangeRateValuationGap {
  const latest = points.at(-1);
  if (!latest) return "no_rate";
  const newest = months.at(-1);
  if (!newest) return "no_index";
  const monthsBehind = monthNumber(latest.date) - monthNumber(newest.month);
  if (monthsBehind > maximumMonthsBehind) return "index_too_old";
  const inMonth = points.filter((p) => monthOf(p.date) === monthOf(newest.month));
  if (inMonth.length < minimumRatesInMonth) return "index_month_without_rates";
  const floating = months.filter((m) => m.month >= since);
  if (floating.length < minimumMonths) return "too_few_months";

  const money: Money = {
    sum: inMonth.reduce((sum, p) => sum.add(p.close), new Decimal(0)),
    count: inMonth.length,
    index: newest.index,
  };
  const valueOf = (m: IndexMonth): MonthlyValue => ({
    month: m.month,
    value: rateOf(inMoney(m.index, money)),
  });
  const first = assertDefined(floating[0], "exchange-rate-valuation: first floating month");
  return {
    indexMonth: newest.month,
    monthsBehind,
    points: floating.map(valueOf),
    highest: valueOf(floating.reduce((best, m) => (m.index.gt(best.index) ? m : best), first)),
    lowest: valueOf(floating.reduce((best, m) => (m.index.lt(best.index) ? m : best), first)),
    all: standingOf(floating, money, latest.close),
    recent:
      floating.length < recentMonths
        ? null
        : standingOf(floating.slice(-recentMonths), money, latest.close),
  };
}

type Rates = { domestic: Decimal; foreign: Decimal };

function interestRates({ interest, at }: ExchangeRateValuationInput): Result<Rates | null> {
  if (interest === null) return { ok: true, value: null };
  const read: Rates = { domestic: new Decimal(0), foreign: new Decimal(0) };
  for (const side of ["domestic", "foreign"] as const) {
    const { date, annualRate } = interest[side];
    const refuse = (field: keyof DatedRate, message: string) =>
      err<Rates>(invalidInput(`interest.${side}.${field}`, message));
    if (date > at.slice(0, 10)) return refuse("date", "a rate cannot be dated after `at`");
    const rate = /^-?\d+(\.\d+)?$/.test(annualRate) ? new Decimal(annualRate) : null;
    if (rate === null || rate.lte(-1))
      return refuse("annualRate", "an annual rate must be a decimal greater than -1");
    read[side] = rate;
  }
  return { ok: true, value: read };
}

function breakEvenOf(
  given: NonNullable<ExchangeRateValuationInput["interest"]>,
  { domestic, foreign }: Rates,
  latest: Decimal,
): NonNullable<ExchangeRateValuation["interest"]> {
  // The EFFR is a simple rate over 360 days, compounded here over a calendar year.
  const foreignEffective = foreign.div(360).add(1).pow(365).sub(1);
  const at = (change: Decimal) => ({
    change: toDecimalString(change, RATIO_SCALE),
    rate: rateOf(latest.mul(change.add(1))),
  });
  return {
    domestic: given.domestic,
    foreign: given.foreign,
    foreignEffective: toDecimalString(foreignEffective, RATIO_SCALE),
    breakEven: {
      invested: at(domestic.add(1).div(foreignEffective.add(1)).sub(1)),
      idle: at(domestic),
    },
  };
}

// ADR-0104. Too short a series is a reading with nulls, not an error.
export function computeExchangeRateValuation(
  input: ExchangeRateValuationInput,
  provenanceBase: ProvenanceBase,
): Result<ExchangeRateValuation> {
  const rates = visiblePoints(input.rates, input.at);
  if (!rates.ok) return rates;
  const months = indexMonths(input);
  if (!months.ok) return months;
  const interest = interestRates(input);
  if (!interest.ok) return interest;
  const latest = rates.value.at(-1);
  const stale = latest !== undefined && isTooOld(latest.date, input.at);
  const real = stale ? "rate_too_old" : realReading(months.value, rates.value);
  const given =
    !stale &&
    input.interest &&
    !isTooOld(input.interest.domestic.date, input.at) &&
    !isTooOld(input.interest.foreign.date, input.at)
      ? input.interest
      : null;

  return {
    ok: true,
    value: {
      date: latest?.date ?? null,
      rate: latest ? rateOf(latest.close) : null,
      real: typeof real === "string" ? null : real,
      missing: typeof real === "string" ? real : null,
      interest:
        latest && given && interest.value ? breakEvenOf(given, interest.value, latest.close) : null,
      thresholds: exchangeRateValuationThresholds,
      notes: [],
      // `TruncationReport` names market view collections only, and these series are not one.
      provenance: { ...provenanceBase, truncated: [] },
    },
  };
}
