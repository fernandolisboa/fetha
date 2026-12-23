import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";
import type { ExchangeRateLevel, ExchangeRateReading } from "@fetha/engine";

import { formatExchangeRateBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatPercent } from "@/lib/format/percent";

import type { ExchangeRatePair } from "./adapters/bacen-sgs/schema";
import { t } from "./strings";

const labels = t.exchangeRate.reading;
const SMALLEST_DISTANCE = "0.0001" as DecimalString;

export function trendSentences(
  reading: Pick<ExchangeRateReading, "trend" | "thresholds">,
): { label: string; reason: string } | null {
  const { trend, thresholds } = reading;
  if (trend === null) return null;
  const [short, long] = thresholds.trendLengths;
  return { label: labels.trend.label[trend], reason: labels.trend.sentence[trend](short, long) };
}

export function missingTrendSentence({ thresholds }: Pick<ExchangeRateReading, "thresholds">) {
  return labels.trend.missing(thresholds.trendLengths[1]);
}

// Where the rate stands against an average, read off the figures shown.
export function distanceFrom(average: DecimalString, rate: DecimalString): string {
  const change = new Decimal(rate).minus(average).dividedBy(average);
  if (change.isZero()) return labels.averages.equal;
  const percent = change.abs().lt(SMALLEST_DISTANCE)
    ? labels.averages.lessThan(formatPercent(SMALLEST_DISTANCE))
    : formatPercent(change.abs().toFixed() as DecimalString);
  return change.isPositive() ? labels.averages.above(percent) : labels.averages.below(percent);
}

export function levelsNearestFirst(
  { levels, rate }: Pick<ExchangeRateReading, "levels" | "rate">,
  role: ExchangeRateLevel["role"],
): ExchangeRateLevel[] {
  if (rate === null) return [];
  const distance = (level: ExchangeRateLevel) => new Decimal(level.rate).minus(rate).abs();
  return levels
    .filter((level) => level.role === role)
    .sort((a, b) => distance(a).comparedTo(distance(b)));
}

export function zoneSentence({ low, high }: ExchangeRateLevel): string {
  return new Decimal(low).eq(high)
    ? labels.levels.point(formatExchangeRateBRL(low))
    : labels.levels.zone(formatExchangeRateBRL(low), formatExchangeRateBRL(high));
}

export function turnsSentence({ turns, lastTurn }: ExchangeRateLevel): string {
  return labels.levels.turns(turns, formatSessionDate(lastTurn));
}

// Null when the rate is clear of the zone, where the role already says on which side it is.
export function zonePositionSentence(
  { low, high, test }: ExchangeRateLevel,
  rate: DecimalString,
): string | null {
  if (test !== null) return labels.levels.entered;
  const latest = new Decimal(rate);
  return latest.gte(low) && latest.lte(high) ? labels.levels.inside : null;
}

export function recordSentences(pair: ExchangeRatePair): string[] {
  const { tested, ordinary, use } = labels.record;
  return [tested, ordinary, labels.record.pair[pair], use];
}

export function howSentences({ thresholds }: Pick<ExchangeRateReading, "thresholds">): string[] {
  const { averageLengths, levelTurns, lookbackRates, turnRates } = thresholds;
  const lengths = averageLengths.map(String);
  const listed = labels.how.lastLength(lengths.slice(0, -1).join(", "), lengths.at(-1) ?? "");
  return [
    labels.how.averages(listed),
    labels.how.levels(levelTurns, lookbackRates, turnRates),
    labels.how.oneFigure,
  ];
}
