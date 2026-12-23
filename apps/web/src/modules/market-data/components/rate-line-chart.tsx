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

import { t } from "../strings";
import { formatAxisRate } from "./chart-formats";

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

const OPENING_RATES = 250;
const PRICE_FORMAT = { type: "custom", minMove: 0.0001, formatter: formatAxisRate } as const;
// Narrower than this, the names on the price axis cover the line: only the rates stay.
const AXIS_TITLES_FROM_PX = 560;
const NO_AVERAGES: RateAverage[] = [];
const NO_LEVELS: RateLevel[] = [];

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
}: {
  points: RatePoint[];
  exchangeRate?: boolean;
  averages?: RateAverage[];
  levels?: RateLevel[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<{ chart: IChartApi; rates: ISeriesApi<"Line"> } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const stroke = resolvedToken("--chart-stroke");
    const line = resolvedToken("--line");
    const lineSoft = resolvedToken("--line-soft");
    const muted = resolvedToken("--muted");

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
    series.setData(
      points.map((point) => ({ time: toChartTime(point.date), value: Number(point.rate) })),
    );
    if (exchangeRate && points.length > OPENING_RATES) {
      chart
        .timeScale()
        .setVisibleLogicalRange({ from: points.length - OPENING_RATES, to: points.length - 1 });
    }

    chartRef.current = { chart, rates: series };
    return () => {
      chartRef.current = null;
      chart.remove();
    };
  }, [points, exchangeRate]);

  // Apart from the chart's creation, so showing or hiding a line keeps the zoom.
  useEffect(() => {
    const current = chartRef.current;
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
    const titled = (containerRef.current?.clientWidth ?? 0) >= AXIS_TITLES_FROM_PX;
    // Price lines, which never stretch the price scale.
    const priceLines = levels.map((level) =>
      rates.createPriceLine({
        price: Number(level.rate),
        color: resolvedToken("--muted"),
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        title: titled ? t.exchangeRate.chart.role[level.role] : "",
      }),
    );

    return () => {
      // A chart already removed took its lines with it.
      if (chartRef.current !== current) {
        return;
      }
      for (const series of lines) chart.removeSeries(series);
      for (const priceLine of priceLines) rates.removePriceLine(priceLine);
    };
  }, [points, exchangeRate, averages, levels]);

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
