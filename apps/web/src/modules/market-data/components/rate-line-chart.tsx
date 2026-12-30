"use client";

import { useEffect, useRef } from "react";
import {
  createChart,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import type { ExchangeRateLevel, ExchangeRateReadingThresholds } from "@fetha/engine";

import type { ExpectedRangeLine } from "../expected-range-projection";
import { t } from "../strings";
import { axisTag, axisTitleRoom, formatAxisRate } from "./chart-formats";
import { anchorTimeAxis, moveTimeAxisAnchor } from "./price-series";
import { continuesSeries } from "./series-continuation";

export interface RatePoint {
  date: SessionDate;
  rate: DecimalString;
}

type AverageLength = ExchangeRateReadingThresholds["averageLengths"][number];

export interface RateAverage {
  length: AverageLength;
  points: { date: SessionDate; value: DecimalString }[];
}

export type RateLevel = Pick<ExchangeRateLevel, "role" | "rate">;

export const averageColors: Record<AverageLength, `--${string}`> = {
  20: "--greek-gamma",
  50: "--greek-vega",
  200: "--greek-theta",
};

interface LiveChart {
  chart: IChartApi;
  rates: ISeriesApi<"Line">;
  anchor: ISeriesApi<"Line"> | null;
  exchangeRate: boolean;
  // The colors it was created with: another theme needs a new chart.
  colors: string;
  signatures: string[];
}

const OPENING_RATES = 250;
const PRICE_FORMAT = { type: "custom", minMove: 0.0001, formatter: formatAxisRate } as const;
const NO_AVERAGES: RateAverage[] = [];
const NO_LEVELS: RateLevel[] = [];
const NO_LINES: ExpectedRangeLine[] = [];
const NO_DATES: SessionDate[] = [];

function resolvedToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// Same canvas-rendering boundary as CandleChart: lightweight-charts needs
// resolved color strings and plain numbers, never decimal.js values or CSS
// `var()` references. No price arithmetic happens here.
function toChartTime(date: string): UTCTimestamp {
  return (new Date(`${date}T00:00:00Z`).getTime() / 1000) as UTCTimestamp;
}

// Also draws the Ibovespa's closing level, which keeps the library's own format and opening.
export function RateLineChart({
  points,
  exchangeRate = false,
  averages = NO_AVERAGES,
  levels = NO_LEVELS,
  expectedLines = NO_LINES,
  ahead = NO_DATES,
}: {
  points: RatePoint[];
  exchangeRate?: boolean;
  averages?: RateAverage[];
  levels?: RateLevel[];
  expectedLines?: ExpectedRangeLine[];
  // Dates after the last rate that the time axis holds empty, for the expected range.
  ahead?: SessionDate[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<LiveChart | null>(null);

  // As in CandleChart, data that continues the drawn one keeps the live chart.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const stroke = resolvedToken("--chart-stroke");
    const line = resolvedToken("--line");
    const lineSoft = resolvedToken("--line-soft");
    const muted = resolvedToken("--muted");
    const colors = [stroke, line, lineSoft, muted].join();
    const signatures = points.map((point) => `${point.date}|${point.rate}`);
    const data = [
      ...points.map((point) => ({ time: toChartTime(point.date), value: Number(point.rate) })),
      ...ahead.map((date) => ({ time: toChartTime(date) })),
    ];

    const live = liveRef.current;
    if (
      live &&
      live.exchangeRate === exchangeRate &&
      (live.anchor === null) === (ahead.length === 0) &&
      live.colors === colors &&
      continuesSeries(live.signatures, signatures)
    ) {
      live.rates.setData(data);
      if (live.anchor) moveTimeAxisAnchor(live.anchor, ahead);
      live.signatures = signatures;
      return;
    }
    live?.chart.remove();

    const chart = createChart(container, {
      autoSize: true,
      ...(exchangeRate && { localization: { locale: "pt-BR" } }),
      layout: { background: { color: "transparent" }, textColor: muted },
      grid: { vertLines: { color: lineSoft }, horzLines: { color: lineSoft } },
      rightPriceScale: { borderColor: line },
      timeScale: { borderColor: line },
    });

    const series = chart.addSeries(LineSeries, {
      color: stroke,
      lineWidth: 2,
      ...(exchangeRate && { priceFormat: PRICE_FORMAT }),
    });
    series.setData(data);
    const anchor = anchorTimeAxis(chart, ahead);
    const total = points.length + ahead.length;
    if (exchangeRate && (ahead.length > 0 || total > OPENING_RATES)) {
      const from = Math.max(0, total - OPENING_RATES);
      const room = ahead.length > 0 ? axisTitleRoom(total - from, container.clientWidth) : 0;
      chart.timeScale().setVisibleLogicalRange({ from, to: total - 1 + room });
    }

    liveRef.current = { chart, rates: series, anchor, exchangeRate, colors, signatures };
  }, [points, exchangeRate, ahead]);

  useEffect(
    () => () => {
      liveRef.current?.chart.remove();
      liveRef.current = null;
    },
    [],
  );

  // Apart from the chart's creation, so showing or hiding a line keeps the zoom.
  useEffect(() => {
    const current = liveRef.current;
    if (!current) {
      return;
    }
    const { chart, rates } = current;

    const lines = averages.map((average) => {
      const series = chart.addSeries(LineSeries, {
        color: resolvedToken(averageColors[average.length]),
        lineWidth: 1,
        priceFormat: PRICE_FORMAT,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      series.setData(
        average.points.map((point) => ({
          time: toChartTime(point.date),
          value: Number(point.value),
        })),
      );
      return series;
    });
    const projected = expectedLines.map((expected) => {
      const series = chart.addSeries(LineSeries, {
        color: resolvedToken("--ink"),
        lineWidth: 1,
        lineStyle: expected.dashed ? LineStyle.Dashed : LineStyle.Solid,
        priceFormat: PRICE_FORMAT,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
      });
      series.setData(
        expected.points.map((point) => ({
          time: toChartTime(point.session),
          value: Number(point.price),
        })),
      );
      return series;
    });
    const width = containerRef.current?.clientWidth ?? 0;
    // Price lines, which never stretch the price scale.
    const priceLines = levels.map((level) =>
      rates.createPriceLine({
        price: Number(level.rate),
        color: resolvedToken("--muted"),
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: axisTag(width, "").lastValueVisible,
        title: axisTag(width, t.exchangeRate.chart.role[level.role]).title,
      }),
    );

    return () => {
      // A chart already removed took its lines with it.
      if (liveRef.current?.chart !== chart) {
        return;
      }
      for (const series of [...lines, ...projected]) chart.removeSeries(series);
      for (const priceLine of priceLines) rates.removePriceLine(priceLine);
    };
  }, [points, exchangeRate, ahead, averages, levels, expectedLines]);

  return (
    <div
      ref={containerRef}
      className={
        exchangeRate
          ? "h-[360px] w-full lg:h-[clamp(360px,calc(100vh-440px),560px)]"
          : "h-[360px] w-full"
      }
    />
  );
}
