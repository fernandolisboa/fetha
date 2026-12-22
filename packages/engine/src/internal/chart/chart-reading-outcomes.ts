import Decimal from "decimal.js";
import type { DecimalString, Ticker } from "@fetha/contracts";
import {
  chartOutcomeThresholds,
  chartReadingDirections,
  chartReadingKinds,
  chartReadingThresholds,
  type Candle,
  type ChartDirection,
  type ChartOccurrence,
  type ChartOutcome,
  type ChartOutcomeHorizon,
  type ChartOutcomeStatistics,
  type ChartOutcomeVerdict,
  type ChartReadingKind,
  type ChartReadingOutcomes,
  type ChartReadingOutcomesInput,
  type CorporateActionFactor,
  type Result,
  type TruncationReport,
} from "../../api";
import { collectionTruncationReport } from "../batch-truncation";
import { positivePriceError } from "../candle-series";
import { tradingCalendar } from "../data-window";
import { PROBABILITY_SCALE, RATIO_SCALE, parseDecimal, toDecimalString } from "../decimal";
import { err, invalidInput } from "../errors";
import { assertDefined } from "../invariant";
import { codeUnitCompare } from "../order";
import type { ProvenanceBase } from "../provenance";
import { validateViewIntegrity } from "../validate-view-integrity";
import { rowsWithKey } from "../view-index";
import { isReadable, scanChart } from "./chart-scan";
import { buildChartSeries, calendarPositions, type ChartBars } from "./chart-series";
import { edgeOf, type EdgeSample, type Observation } from "./edge-statistics";

const { horizons } = chartOutcomeThresholds;

// A session the readings could be taken at, with what the price did next.
type ReadSession = {
  position: number;
  started: ChartReadingKind[];
  returns: ReadonlyMap<ChartOutcomeHorizon, Return>;
};
type Return = { exact: Decimal; value: number; direction: ChartDirection | null };
type TickerHistory = { ticker: Ticker; sessions: ReadSession[] };

const tickerOf = (row: Candle | CorporateActionFactor): string => row.ticker;

// ADR-0094: every session each ticker's readings started at, what its price did over the next
// sessions, and how that compares with an ordinary session of the same tickers. A measurement,
// not a backtest: no fill, no cost, no position.
export function computeChartReadingOutcomes(
  { view, tickers, at }: ChartReadingOutcomesInput,
  provenanceBase: ProvenanceBase,
): Result<ChartReadingOutcomes> {
  const integrityError = validateViewIntegrity(view);
  if (integrityError) return err(integrityError);
  const priceError = positivePriceError(view.candles, view.corporateActions);
  if (priceError) return err(invalidInput(priceError.path, priceError.message));
  const repeated = tickers.findIndex((ticker, i) => tickers.indexOf(ticker) !== i);
  if (repeated !== -1)
    return err(invalidInput(`tickers[${String(repeated)}]`, "a ticker must be listed once"));

  const { sessions } = tradingCalendar(view.calendar);
  const positions = calendarPositions(sessions);
  const dateOf = (position: number): string =>
    assertDefined(sessions[position], "chart-reading-outcomes: session of a bar").date;

  const histories: TickerHistory[] = [];
  const priceJumps: ChartReadingOutcomes["priceJumps"] = [];
  const truncated: TruncationReport[] = [];
  for (const ticker of [...tickers].sort(codeUnitCompare)) {
    const series = buildChartSeries({
      candles: rowsWithKey(view.candles, tickerOf, ticker),
      corporateActions: rowsWithKey(view.corporateActions, tickerOf, ticker),
      positions,
      ticker,
      at,
    });
    if (!series.ok) return series;
    histories.push({ ticker, sessions: series.value.segments.flatMap(readSessions) });
    priceJumps.push(...series.value.priceJumps);
    truncated.push(...series.value.truncated);
  }
  truncated.push(...unlistedTickers({ view, tickers, at }));

  return {
    ok: true,
    value: {
      coverage: histories.flatMap(({ ticker, sessions: read }) => {
        const [first] = read;
        const last = read.at(-1);
        if (!first || !last) return [];
        return [
          {
            ticker,
            from: dateOf(first.position),
            to: dateOf(last.position),
            sessions: read.length,
          },
        ];
      }),
      outcomes: chartReadingKinds.flatMap((kind) =>
        horizons.map((horizon) => outcomeOf(kind, horizon, histories)),
      ),
      occurrences: occurrencesOf(histories, dateOf),
      priceJumps,
      thresholds: chartReadingThresholds,
      outcomeThresholds: chartOutcomeThresholds,
      notes: [],
      provenance: { ...provenanceBase, truncated },
    },
  };
}

function readSessions(bars: ChartBars): ReadSession[] {
  const scan = scanChart(bars);
  return bars.flatMap((bar, position) => {
    if (!bar || !isReadable(position)) return [];
    const returns = new Map<ChartOutcomeHorizon, Return>();
    for (const horizon of horizons) {
      const later = bars[position + horizon];
      if (later) returns.set(horizon, returnOf(later.close.div(bar.close).sub(1)));
    }
    return [{ position, started: scan.startedAt(position), returns }];
  });
}

// An unchanged price went neither way.
function returnOf(exact: Decimal): Return {
  const direction = exact.isZero() ? null : exact.isPositive() ? "up" : "down";
  return { exact, value: exact.toNumber(), direction };
}

function outcomeOf(
  kind: ChartReadingKind,
  horizon: ChartOutcomeHorizon,
  histories: readonly TickerHistory[],
): ChartOutcome {
  const direction = chartReadingDirections[kind];
  const samples = histories.map(({ sessions }): EdgeSample => ({
    ordinary: observationsOf(sessions, horizon, direction),
    occurrences: observationsOf(
      sessions.filter((s) => s.started.includes(kind)),
      horizon,
      direction,
    ),
  }));
  const occurrences = samples.flatMap((sample) => sample.occurrences);
  const counts = {
    kind,
    direction,
    horizon,
    occurrences: occurrences.length,
    sessions: new Set(occurrences.map((o) => o.position)).size,
  };
  const edge = edgeOf(samples, horizon);
  if (edge === null) return { ...counts, verdict: "insufficient_sample", statistics: null };
  const interval = { low: rateString(edge.low), high: rateString(edge.high) };
  return {
    ...counts,
    verdict: verdictOf(interval),
    statistics: {
      rate: rateString(edge.rate),
      ordinaryRate: rateString(edge.ordinaryRate),
      edge: rateString(edge.edge),
      standardError: rateString(edge.standardError),
      interval,
      averageReturn: returnString(new Decimal(edge.average)),
      ordinaryAverageReturn: returnString(new Decimal(edge.ordinaryAverage)),
    },
  };
}

// Read off the interval as reported: a sample with no variance at all leaves floating-point dust
// on both sides of zero, which rounds away.
function verdictOf({
  low,
  high,
}: ChartOutcomeStatistics["interval"]): Exclude<ChartOutcomeVerdict, "insufficient_sample"> {
  if (parseDecimal(low).gt(0)) return "better_than_ordinary";
  return parseDecimal(high).lt(0) ? "worse_than_ordinary" : "no_difference";
}

function observationsOf(
  sessions: readonly ReadSession[],
  horizon: ChartOutcomeHorizon,
  direction: ChartDirection,
): Observation[] {
  return sessions.flatMap(({ position, returns }) => {
    const followed = returns.get(horizon);
    if (!followed) return [];
    return [{ position, hit: followed.direction === direction, value: followed.value }];
  });
}

function rateString(value: number): DecimalString {
  return toDecimalString(new Decimal(value), PROBABILITY_SCALE);
}

function returnString(value: Decimal): DecimalString {
  return toDecimalString(value, RATIO_SCALE);
}

function occurrencesOf(
  histories: readonly TickerHistory[],
  dateOf: (position: number) => string,
): ChartOccurrence[] {
  return histories.flatMap(({ ticker, sessions }) =>
    sessions.flatMap(({ position, started, returns }) =>
      started.map((kind) => ({
        kind,
        ticker,
        session: dateOf(position),
        returns: horizons.map((horizon) => {
          const value = returns.get(horizon);
          return { horizon, value: value ? returnString(value.exact) : null };
        }),
      })),
    ),
  );
}

// The listed tickers' own drops come with their series.
function unlistedTickers({ view, tickers, at }: ChartReadingOutcomesInput): TruncationReport[] {
  const { candles, corporateActions } = view;
  return [
    ...collectionTruncationReport(candles, tickerOf, (c) => c.asOf, "candles", tickers, at),
    ...collectionTruncationReport(
      corporateActions,
      tickerOf,
      (f) => f.asOf,
      "corporateActions",
      tickers,
      at,
    ),
  ].filter((report) => report.reason === "unreferenced_instrument");
}
