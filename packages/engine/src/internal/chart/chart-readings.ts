import {
  chartReadingThresholds,
  type ChartFigure,
  type ChartLevel,
  type ChartPoint,
  type ChartReadings,
  type ChartReadingsInput,
  type ChartRetracement,
  type ChartSwing,
  type Result,
  type TradingSession,
} from "../../api";
import type Decimal from "decimal.js";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import { tradingCalendar } from "../data-window";
import { PRICE_SCALE, RATIO_SCALE, toDecimalString } from "../decimal";
import { err } from "../errors";
import { assertDefined } from "../invariant";
import type { ProvenanceBase } from "../provenance";
import { validateViewIntegrity } from "../validate-view-integrity";
import { isReadable, scanChart } from "./chart-scan";
import { buildChartSeries, calendarPositions, type ChartBar, type ChartBars } from "./chart-series";
import type { Figure } from "./figures";
import { levelTest, type Level } from "./levels";
import { retracementPrice, type Retracement } from "./retracement";
import { confirmedAt, type Swing } from "./swings";

const priceOf = (value: Decimal): DecimalString => toDecimalString(value, PRICE_SCALE);
const ratioOf = (value: Decimal): DecimalString => toDecimalString(value, RATIO_SCALE);

// ADR-0094: what the written rules see on one ticker's adjusted daily candles at the last session
// visible at `at`. Too little history is an empty reading, not an error, as in ADR-0059.
export function computeChartReadings(
  { view, ticker, at }: ChartReadingsInput,
  provenanceBase: ProvenanceBase,
): Result<ChartReadings> {
  const integrityError = validateViewIntegrity(view);
  if (integrityError) return err(integrityError);

  const { sessions } = tradingCalendar(view.calendar);
  const series = buildChartSeries({
    candles: view.candles,
    corporateActions: view.corporateActions,
    positions: calendarPositions(sessions),
    ticker,
    at,
  });
  if (!series.ok) return series;
  const { last, latest, segments, priceJumps, truncated } = series.value;

  const reading: ChartReadings = {
    ticker,
    session: last === null ? null : dateAt(sessions, last),
    close: latest && priceOf(latest.close),
    lookback: null,
    swings: [],
    levels: [],
    breakout: null,
    retracement: null,
    figures: [],
    holding: [],
    started: [],
    priceJumps,
    thresholds: chartReadingThresholds,
    notes: [],
    provenance: { ...provenanceBase, truncated },
  };
  const bars = segments.at(-1);
  if (last === null || !latest || !bars || !isReadable(last)) return { ok: true, value: reading };

  const scan = scanChart(bars);
  const state = scan.stateAt(last);
  const pointAt = (point: { position: number; price: Decimal }): ChartPoint => ({
    session: dateAt(sessions, point.position),
    price: priceOf(point.price),
  });
  return {
    ok: true,
    value: {
      ...reading,
      lookback: lookbackOf(sessions, bars, last),
      swings: state.swings.map((swing) => swingOf(swing, pointAt, sessions)),
      levels: state.levels.map((level) => levelOf(level, bars[last - 1], latest, sessions)),
      breakout: state.breakout && {
        direction: state.breakout.direction,
        level: priceOf(state.breakout.level),
        volumeRatio: state.breakout.volumeRatio && ratioOf(state.breakout.volumeRatio),
      },
      retracement: state.retracement && retracementOf(state.retracement, pointAt),
      figures: state.figures.map((figure) => figureOf(figure, pointAt, sessions)),
      holding: state.holding,
      started: scan.startedAt(last),
    },
  };
}

type PointAt = (point: { position: number; price: Decimal }) => ChartPoint;

function dateAt(sessions: readonly TradingSession[], position: number): SessionDate {
  return assertDefined(sessions[position], "chart-readings: session of a bar").date;
}

function lookbackOf(
  sessions: readonly TradingSession[],
  bars: ChartBars,
  last: number,
): ChartReadings["lookback"] {
  const length = chartReadingThresholds.lookbackSessions;
  const from = last - length + 1;
  return {
    from: dateAt(sessions, from),
    sessions: length,
    candles: bars.slice(from, last + 1).filter((bar) => bar !== undefined).length,
  };
}

function swingOf(swing: Swing, pointAt: PointAt, sessions: readonly TradingSession[]): ChartSwing {
  return {
    ...pointAt(swing),
    kind: swing.kind,
    confirmedAt: dateAt(sessions, confirmedAt(swing)),
  };
}

function levelOf(
  level: Level,
  previous: ChartBar | undefined,
  latest: ChartBar,
  sessions: readonly TradingSession[],
): ChartLevel {
  const { turns } = level;
  return {
    role: latest.close.gte(level.price) ? "support" : "resistance",
    price: priceOf(level.price),
    low: priceOf(level.low),
    high: priceOf(level.high),
    turns: turns.length,
    firstTurn: dateAt(sessions, assertDefined(turns[0], "chart-readings: first turn")),
    lastTurn: dateAt(sessions, assertDefined(turns.at(-1), "chart-readings: last turn")),
    test: levelTest(level, previous, latest),
  };
}

function retracementOf(retracement: Retracement, pointAt: PointAt): ChartRetracement {
  return {
    direction: retracement.direction,
    start: pointAt(retracement.start),
    end: pointAt(retracement.end),
    retraced: ratioOf(retracement.retraced),
    levels: chartReadingThresholds.retracementRatios.map((ratio) => ({
      ratio: ratio as DecimalString,
      price: priceOf(retracementPrice(retracement, ratio)),
    })),
  };
}

function figureOf(
  figure: Figure,
  pointAt: PointAt,
  sessions: readonly TradingSession[],
): ChartFigure {
  return {
    kind: figure.kind,
    points: figure.points.map(pointAt),
    neckline: { from: pointAt(figure.neckline.from), to: pointAt(figure.neckline.to) },
    confirmedAt: dateAt(sessions, figure.confirmed),
  };
}
