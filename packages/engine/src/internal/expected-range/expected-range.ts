import Decimal from "decimal.js";
import type { DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";
import {
  expectedRangeThresholds,
  type ExchangeRateObservation,
  type ExpectedRange,
  type ExpectedRangeBand,
  type ExpectedRangeImplied,
  type ExpectedRangeInput,
  type ExpectedRangeRecord,
  type ImpliedVolatilityIndexPoint,
  type MarketView,
  type Result,
  type TruncationReport,
} from "../../api";
import { isPositiveDecimal } from "../candle-series";
import { buildChartSeries, calendarPositions } from "../chart/chart-series";
import { tradingCalendar } from "../data-window";
import {
  PRICE_SCALE,
  PROBABILITY_SCALE,
  RATIO_SCALE,
  parseDecimal,
  toDecimalString,
} from "../decimal";
import { err, invalidInput } from "../errors";
import { isAfter } from "../instant";
import { assertDefined } from "../invariant";
import { buildIvIndexSeries } from "../iv-index-series";
import { codeUnitCompare } from "../order";
import type { ProvenanceBase } from "../provenance";
import { validateViewIntegrity } from "../validate-view-integrity";
import {
  bandsAround,
  comparisonOf,
  rangeTests,
  recentVolatilities,
  recordOf,
  type PriceSegment,
} from "./range-series";

const RATE_SCALE = 4;

const { horizons, sessionsPerYear, impliedHorizon, impliedMaximumAge } = expectedRangeThresholds;

// What either source of daily prices comes down to: prices by position, the last one, and how to
// name a position and write a price of this source.
type DailyPrices = {
  segments: PriceSegment[];
  last: { position: number; price: Decimal } | null;
  dateAt: (position: number) => SessionDate;
  scale: number;
  implied: { points: ImpliedVolatilityIndexPoint[]; positions: ReadonlyMap<string, number> } | null;
  truncated: TruncationReport[];
};

export function computeExpectedRange(
  input: ExpectedRangeInput,
  provenanceBase: ProvenanceBase,
): Result<ExpectedRange> {
  const prices =
    input.source === "asset"
      ? assetPrices(input.view, input.ticker, input.at)
      : ratePrices(input.rates, input.at);
  if (!prices.ok) return prices;
  return { ok: true, value: readingOf(prices.value, provenanceBase) };
}

function assetPrices(view: MarketView, ticker: Ticker, at: Instant): Result<DailyPrices> {
  const integrityError = validateViewIntegrity(view);
  if (integrityError) return err(integrityError);

  const index = buildIvIndexSeries({
    points: view.impliedVolatilityIndex,
    underlying: ticker,
    at,
  });
  if (!index.ok) return err(invalidInput(index.error.path, index.error.message));
  if (index.value.points.some((point) => !isPositiveDecimal(point.impliedVolatility))) {
    return err(
      invalidInput(
        "view.impliedVolatilityIndex",
        "an implied volatility must be strictly positive",
      ),
    );
  }

  const { sessions } = tradingCalendar(view.calendar);
  const positions = calendarPositions(sessions);
  const series = buildChartSeries({
    candles: view.candles,
    corporateActions: view.corporateActions,
    positions,
    ticker,
    at,
  });
  if (!series.ok) return series;
  const { last, latest, segments, truncated } = series.value;

  return {
    ok: true,
    value: {
      segments: segments.map((bars) => bars.map((bar) => bar?.close.toNumber())),
      last: last === null || latest === null ? null : { position: last, price: latest.close },
      dateAt: (position) =>
        assertDefined(sessions[position], "expected-range: session of a price").date,
      scale: PRICE_SCALE,
      implied: { points: index.value.points, positions },
      truncated: [...truncated, ...index.value.truncated],
    },
  };
}

// One rate a business day: a row's place among the dates is its session.
function ratePrices(rates: readonly ExchangeRateObservation[], at: Instant): Result<DailyPrices> {
  const visible: ExchangeRateObservation[] = [];
  const dates = new Set<SessionDate>();
  for (const [i, row] of rates.entries()) {
    if (isAfter(row.asOf, at)) continue;
    if (!isPositiveDecimal(row.rate))
      return err(invalidInput(`rates[${String(i)}].rate`, "a rate must be strictly positive"));
    if (dates.has(row.date))
      return err(invalidInput(`rates[${String(i)}].date`, `duplicate rate for ${row.date}`));
    dates.add(row.date);
    visible.push(row);
  }
  visible.sort((a, b) => codeUnitCompare(a.date, b.date));
  const latest = visible.at(-1);

  return {
    ok: true,
    value: {
      segments: [visible.map((row) => Number(row.rate))],
      last: latest ? { position: visible.length - 1, price: parseDecimal(latest.rate) } : null,
      dateAt: (position) => assertDefined(visible[position], "expected-range: rate of a date").date,
      scale: RATE_SCALE,
      implied: null,
      // MarketViewCollection has no name for these rows, so their drops are not reported.
      truncated: [],
    },
  };
}

function readingOf(prices: DailyPrices, provenanceBase: ProvenanceBase): ExpectedRange {
  const { segments, last, dateAt, truncated } = prices;
  const volatilities = recentVolatilities(segments);
  const daily = last === null ? undefined : shownVolatility(prices, volatilities, last.position);
  const bandsOf = (spread: number): ExpectedRangeBand[] => {
    const { price } = assertDefined(last ?? undefined, "expected-range: a range has a price");
    return writtenBands(price, spread, prices.scale);
  };
  return {
    session: last === null ? null : dateAt(last.position),
    price: last === null ? null : toDecimalString(last.price, prices.scale),
    volatility: daily === undefined ? null : annualized(daily),
    horizons:
      daily === undefined
        ? []
        : horizons.map((horizon) => ({
            horizon,
            bands: bandsOf(daily * Math.sqrt(horizon)),
            record: recordAt(prices, volatilities, horizon),
          })),
    implied: daily === undefined ? null : impliedOf(prices, volatilities, bandsOf),
    thresholds: expectedRangeThresholds,
    notes: [],
    provenance: { ...provenanceBase, truncated },
  };
}

function writtenBands(price: Decimal, spread: number, scale: number): ExpectedRangeBand[] {
  return bandsAround(price.toNumber(), spread).map(({ deviations, low, high }) => ({
    deviations,
    low: toDecimalString(new Decimal(low), scale),
    high: toDecimalString(new Decimal(high), scale),
  }));
}

// The volatility a reading at `position` states: none when the price did not move enough to show,
// either in the volatility as written or in the widest range around that session's price.
function shownVolatility(
  { segments, scale }: DailyPrices,
  volatilities: readonly (number | undefined)[],
  position: number,
): number | undefined {
  const daily = volatilities[position];
  const price = segments.find((segment) => segment[position] !== undefined)?.[position];
  if (daily === undefined || price === undefined) return undefined;
  if (new Decimal(annualized(daily)).isZero()) return undefined;
  const written = toDecimalString(new Decimal(price), scale);
  const widest = writtenBands(
    new Decimal(price),
    daily * Math.sqrt(Math.max(...horizons)),
    scale,
  ).at(-1);
  return widest?.low === written || widest?.high === written ? undefined : daily;
}

function annualized(daily: number): DecimalString {
  return toDecimalString(new Decimal(daily * Math.sqrt(sessionsPerYear)), RATIO_SCALE);
}

function recordAt(
  { segments, dateAt }: DailyPrices,
  volatilities: readonly (number | undefined)[],
  horizon: number,
): ExpectedRangeRecord | null {
  const record = recordOf(rangeTests(segments, volatilities, horizon), horizon);
  if (record === null) return null;
  const { first, last, sessions, windows, inside } = record;
  return {
    from: dateAt(first),
    to: dateAt(last),
    sessions,
    windows,
    inside: inside.map(({ deviations, share }) => ({
      deviations,
      rate: toDecimalString(new Decimal(share), PROBABILITY_SCALE),
    })),
  };
}

// The newest index point recent enough, set against the recent volatility of its own session.
function impliedOf(
  prices: DailyPrices,
  volatilities: readonly (number | undefined)[],
  bandsOf: (spread: number) => ExpectedRangeBand[],
): ExpectedRangeImplied | null {
  const { segments, last, dateAt, implied } = prices;
  if (implied === null || last === null) return null;
  let newest: { position: number; impliedVolatility: DecimalString } | null = null;
  for (const { session, impliedVolatility } of implied.points) {
    const position = implied.positions.get(session);
    if (position === undefined || position > last.position) continue;
    if (last.position - position > impliedMaximumAge) continue;
    if (newest === null || position > newest.position) newest = { position, impliedVolatility };
  }
  if (newest === null || segments.at(-1)?.[newest.position] === undefined) return null;
  const daily = shownVolatility(prices, volatilities, newest.position);
  if (daily === undefined) return null;
  const { ratio, comparison } = comparisonOf(
    newest.impliedVolatility,
    daily * Math.sqrt(sessionsPerYear),
  );
  const impliedVolatility = parseDecimal(newest.impliedVolatility);
  return {
    session: dateAt(newest.position),
    impliedVolatility: toDecimalString(impliedVolatility, RATIO_SCALE),
    recentVolatility: annualized(daily),
    ratio,
    comparison,
    horizon: impliedHorizon,
    bands: bandsOf(impliedVolatility.toNumber() * Math.sqrt(impliedHorizon / sessionsPerYear)),
  };
}
