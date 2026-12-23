import Decimal from "decimal.js";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import {
  exchangeRateReadingThresholds,
  type ExchangeRateLevel,
  type ExchangeRateReading,
  type ExchangeRateReadingInput,
  type Result,
  type TrendLabel,
} from "../api";
import { classifyTrend } from "./asset-reading";
import { findLevels, levelTest, type Level } from "./chart/levels";
import { findSwings, swingsWithin, type Swing } from "./chart/swings";
import { toDecimalString } from "./decimal";
import { err, invalidInput } from "./errors";
import { sma } from "./indicators/sma";
import { isAtOrBefore } from "./instant";
import { assertDefined } from "./invariant";
import { codeUnitCompare } from "./order";
import type { ProvenanceBase } from "./provenance";

const { averageLengths, trendLengths, lookbackRates, levelTolerance } =
  exchangeRateReadingThresholds;

// Bacen publishes PTAX to four places.
export const RATE_SCALE = 4;
const rateOf = (value: Decimal): DecimalString => toDecimalString(value, RATE_SCALE);

// A rate is the whole day: it stands for the high, the low and the last price of a bar, so the
// candle rules apply to it as they are (ADR-0101).
export type RatePoint = { date: SessionDate; high: Decimal; low: Decimal; close: Decimal };

export function ratePoint(date: SessionDate, rate: Decimal): RatePoint {
  return { date, high: rate, low: rate, close: rate };
}

// The trend as the figures shown say it: read off the rounded rate and averages.
export function rateTrend(
  rate: Decimal,
  short: Decimal | null,
  long: Decimal | null,
): TrendLabel | null {
  return classifyTrend(rateOf(rate), short && rateOf(short), long && rateOf(long));
}

export type TestedLevel = Level & { test: ExchangeRateLevel["test"] };

// The levels of the lookback ending at `position`, reading no rate after it.
export function rateLevelsAt(
  points: readonly RatePoint[],
  swings: readonly Swing[],
  position: number,
): TestedLevel[] {
  const from = position - lookbackRates + 1;
  if (from < 0) return [];
  const bar = assertDefined(points[position], "exchange-rate-reading: rate at a position");
  return findLevels(swingsWithin(swings, from, position), levelTolerance).map((level) => ({
    ...level,
    test: levelTest(level, points[position - 1], bar),
  }));
}

// ADR-0101. Too short a series is a reading with nulls, not an error.
export function computeExchangeRateReading(
  { rates, at }: ExchangeRateReadingInput,
  provenanceBase: ProvenanceBase,
): Result<ExchangeRateReading> {
  const read = visiblePoints(rates, at);
  if (!read.ok) return read;
  const points = read.value;

  const closes = points.map((p) => p.close);
  const series = new Map<number, (Decimal | null)[]>(
    averageLengths.map((length) => [length, sma(closes, length)]),
  );
  const last = points.length - 1;
  const latest = points[last];
  const latestAverage = (length: number): Decimal | null => series.get(length)?.[last] ?? null;
  const [short, long] = trendLengths;
  const dateOf = (position: number): SessionDate =>
    assertDefined(points[position], "exchange-rate-reading: date of a turn").date;

  return {
    ok: true,
    value: {
      date: latest?.date ?? null,
      rate: latest ? rateOf(latest.close) : null,
      averages: averageLengths.map((length) => {
        const value = latestAverage(length);
        return {
          length,
          latest: value && rateOf(value),
          points: (series.get(length) ?? []).flatMap((average, i) =>
            average ? [{ date: dateOf(i), value: rateOf(average) }] : [],
          ),
        };
      }),
      trend: latest ? rateTrend(latest.close, latestAverage(short), latestAverage(long)) : null,
      lookback:
        points.length < lookbackRates
          ? null
          : { from: dateOf(points.length - lookbackRates), rates: lookbackRates },
      levels: latest
        ? rateLevelsAt(points, findSwings(points), last).map((level) =>
            levelOf(level, latest.close, dateOf),
          )
        : [],
      thresholds: exchangeRateReadingThresholds,
      notes: [],
      // `TruncationReport` names market view collections only, and these rates are not one.
      provenance: { ...provenanceBase, truncated: [] },
    },
  };
}

export function visiblePoints(
  rates: ExchangeRateReadingInput["rates"],
  at: ExchangeRateReadingInput["at"],
): Result<RatePoint[]> {
  const byDate = new Map<SessionDate, RatePoint>();
  for (const [index, row] of rates.entries()) {
    if (!isAtOrBefore(row.asOf, at)) continue;
    const rate = /^\d+(\.\d+)?$/.test(row.rate) ? new Decimal(row.rate) : null;
    if (rate === null || rate.isZero())
      return err(
        invalidInput(`rates[${String(index)}].rate`, "a rate must be a strictly positive decimal"),
      );
    if (byDate.has(row.date))
      return err(invalidInput(`rates[${String(index)}].date`, "a date must have one rate"));
    byDate.set(row.date, ratePoint(row.date, rate));
  }
  return {
    ok: true,
    value: [...byDate.values()].sort((a, b) => codeUnitCompare(a.date, b.date)),
  };
}

function levelOf(
  level: TestedLevel,
  latest: Decimal,
  dateOf: (position: number) => SessionDate,
): ExchangeRateLevel {
  const { turns } = level;
  return {
    role: latest.gte(level.price) ? "support" : "resistance",
    rate: rateOf(level.price),
    low: rateOf(level.low),
    high: rateOf(level.high),
    turns: turns.length,
    firstTurn: dateOf(assertDefined(turns[0], "exchange-rate-reading: first turn")),
    lastTurn: dateOf(assertDefined(turns.at(-1), "exchange-rate-reading: last turn")),
    test: level.test,
  };
}
