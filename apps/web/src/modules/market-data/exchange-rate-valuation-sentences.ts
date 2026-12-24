import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";
import type {
  ExchangeRateStanding,
  ExchangeRateValuation,
  ExchangeRateValuationGap,
} from "@fetha/engine";

import { formatPriceBRL } from "@/lib/format/brl";
import { formatMonth, formatSessionDate } from "@/lib/format/date-time";
import { formatPercent } from "@/lib/format/percent";

import { dollarRecord } from "./dollar-record";
import { t } from "./strings";

const labels = t.exchangeRate.valuation;

export type RealReading = NonNullable<ExchangeRateValuation["real"]>;
export type InterestReading = NonNullable<ExchangeRateValuation["interest"]>;

const asRate = (value: Decimal): DecimalString => value.toFixed() as DecimalString;
const monthsPerYear = 12;

export function verdictSentence({ all }: RealReading): string {
  return labels.verdict[all.verdict];
}

// Whole percents: the index lag alone is worth about 1%. A share that rounds to all or nothing
// without being it stays at 99% or 1%.
function monthsAbove(shareBelow: DecimalString): string {
  const share = new Decimal(shareBelow);
  if (share.eq(1)) return labels.months.higherThanAll;
  if (share.isZero()) return labels.months.lowerThanAll;
  const whole = Decimal.min(Decimal.max(share.toDecimalPlaces(2), "0.01"), "0.99");
  return labels.months.higherThan(formatPercent(asRate(whole)));
}

function fromAverage(distance: DecimalString): string {
  const value = new Decimal(distance);
  if (value.isZero()) return labels.distance.equal;
  const whole = value.abs().toDecimalPlaces(2);
  const percent = whole.isZero()
    ? labels.distance.lessThan(formatPercent("0.01" as DecimalString))
    : formatPercent(asRate(whole));
  return value.isPositive() ? labels.distance.above(percent) : labels.distance.below(percent);
}

function sinceStartStands({ from, shareBelow, distance }: ExchangeRateStanding): string {
  return labels.stands(
    labels.months.since(monthsAbove(shareBelow), formatMonth(from)),
    fromAverage(distance),
  );
}

export function sinceStartSentence({ all, indexMonth }: RealReading): string {
  return labels.sinceStart(
    labels.basis,
    sinceStartStands(all),
    formatMonth(indexMonth),
    formatPriceBRL(all.average),
  );
}

export function sinceStartStandsSentence({ all }: RealReading): string {
  return labels.sinceStartAlone(sinceStartStands(all));
}

export function averageSentence(standing: ExchangeRateStanding, indexMonth: string): string {
  return labels.average(
    formatMonth(standing.from),
    formatMonth(standing.to),
    formatMonth(indexMonth),
    formatPriceBRL(standing.average),
  );
}

// The screen says "the last 10 years"; the chat names the months, since its facts are replayed to
// later questions.
export function recentSentence(
  { all, recent }: RealReading,
  period: "relative" | "named",
): string | null {
  if (!recent) return null;
  const months = monthsAbove(recent.shareBelow);
  const distance = fromAverage(recent.distance);
  const years = recent.months / monthsPerYear;
  const [from, to] = [formatMonth(recent.from), formatMonth(recent.to)];
  if (recent.verdict === all.verdict) {
    const named = period === "relative" ? labels.lastYears(years) : labels.namedPeriod(from, to);
    return labels.recentSame(named, months, distance);
  }
  const only =
    period === "relative" ? labels.onlyLastYears(years) : labels.onlyNamedPeriod(from, to);
  return labels.recentDifferent(only, labels.wouldBe[recent.verdict], months, distance);
}

export function highestSentence({ highest }: RealReading): string {
  return labels.chart.highest(formatPriceBRL(highest.value), formatMonth(highest.month));
}

export function lowestSentence({ lowest }: RealReading): string {
  return labels.chart.lowest(formatPriceBRL(lowest.value), formatMonth(lowest.month));
}

export function chartNote({ indexMonth }: RealReading): string {
  return labels.chart.note(formatMonth(indexMonth));
}

export function chartDescription(reading: RealReading): string {
  return [
    `${labels.chart.title}.`,
    chartNote(reading),
    `${verdictSentence(reading)}.`,
    sinceStartSentence(reading),
    highestSentence(reading),
    lowestSentence(reading),
  ].join(" ");
}

export function lagSentence({ indexMonth }: RealReading): string {
  const { low, high } = dollarRecord.indexLagAverage;
  return labels.how.lag(formatMonth(indexMonth), low, high);
}

export function missingValuationSentence(
  gap: ExchangeRateValuationGap | null,
  date: string | null,
): string {
  if (gap === null) return labels.unavailable;
  if (gap !== "rate_too_old") return labels.missing[gap];
  return date ? labels.rateTooOld(formatSessionDate(date)) : labels.unavailable;
}

function breakEvenSentence(
  { change, rate }: InterestReading["breakEven"]["idle"],
  words: typeof labels.interest.idle,
): string {
  const needed = new Decimal(change).toDecimalPlaces(4);
  if (needed.isZero()) return words.stay;
  const percent = formatPercent(asRate(needed.abs()));
  return needed.isPositive()
    ? words.rise(percent, formatPriceBRL(rate))
    : words.fall(percent, formatPriceBRL(rate));
}

export function interestSentences(
  { domestic, foreign, foreignEffective, breakEven }: InterestReading,
  months: number,
): { rates: string; invested: string; idle: string; basis: string; excluded: string } {
  const words = labels.interest;
  return {
    rates: words.rates(months, formatPercent(domestic.annualRate), formatPercent(foreignEffective)),
    invested: breakEvenSentence(breakEven.invested, words.invested),
    idle: breakEvenSentence(breakEven.idle, words.idle),
    basis:
      domestic.date === foreign.date
        ? words.ratesOf(formatSessionDate(domestic.date))
        : words.ratesOfEach(formatSessionDate(domestic.date), formatSessionDate(foreign.date)),
    excluded: words.excluded,
  };
}

// The record of ADR-0104 in fixed words, one sentence per finding.
export function dollarRecordSentences(): {
  notAboutToFall: string;
  followed: string;
  chance: string;
  lasting: string;
  againstCdi: string;
  use: string;
} {
  const { followed, lasting, againstCdi } = dollarRecord;
  const words = labels.record;
  const { expensive, middle, cheap } = followed.higherAfter;
  return {
    notAboutToFall: words.notAboutToFall,
    followed: words.followed(
      followed.fromYear,
      followed.toYear,
      followed.months,
      expensive,
      middle,
      cheap,
    ),
    chance: words.chance,
    lasting: words.lasting(
      formatMonth(lasting.from),
      formatMonth(lasting.to),
      lasting.expensiveMonths,
      lasting.months,
    ),
    againstCdi: words.againstCdi(
      againstCdi.fromYear,
      againstCdi.toYear,
      againstCdi.dollarWonShare,
      againstCdi.months,
      againstCdi.cluster.fromYear,
      againstCdi.cluster.toYear,
    ),
    use: words.use,
  };
}

// The `followed` sentence as the screen sets it: one row per verdict.
export function followedRows(): { lead: string; rows: { label: string; value: string }[] } {
  const { fromYear, toYear, months, higherAfter } = dollarRecord.followed;
  const words = labels.record;
  return {
    lead: words.followedLead(months, fromYear, toYear),
    rows: (["expensive", "middle", "cheap"] as const).map((verdict) => ({
      label: words.after[verdict],
      value: higherAfter[verdict],
    })),
  };
}

export function valuationHowSentences({
  real,
  thresholds,
}: Pick<ExchangeRateValuation, "real" | "thresholds">): string[] {
  const words = labels.how;
  return [
    words.index,
    ...(real ? [lagSentence(real)] : []),
    words.thirds,
    words.since(formatMonth(thresholds.since)),
    words.foreignRate,
  ];
}
