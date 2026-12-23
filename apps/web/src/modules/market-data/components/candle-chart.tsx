"use client";

import { useEffect, useRef } from "react";
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import type { Candle } from "@fetha/engine";

import type { ChartMode } from "../chart-mode";
import { formatAxisPrice, formatAxisVolume, openingRange, withOpacity } from "./chart-formats";

export interface CandleDrawing {
  id: string;
  points: { session: SessionDate; price: DecimalString }[];
  color: `--${string}`;
  dashed: boolean;
  width: 1 | 2;
  title: string | null;
}

const NO_DRAWINGS: CandleDrawing[] = [];
// Per series: a chart-wide price formatter would also rewrite the volume.
const PRICE_FORMAT = { type: "custom", minMove: 0.01, formatter: formatAxisPrice } as const;
// Narrower than this, the names on the price axis cover the candles: only the prices stay.
const AXIS_TITLES_FROM_PX = 560;

function resolvedToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// lightweight-charts draws on a canvas: it needs resolved color strings and
// plain numbers, not decimal.js values or CSS `var()` references (a canvas
// 2D context does not resolve custom properties). This stays a pure
// rendering boundary; no price arithmetic happens here (CLAUDE.md's
// decimal-only rule governs computation, not pixel placement).
function toChartTime(session: string): UTCTimestamp {
  return (new Date(`${session}T00:00:00Z`).getTime() / 1000) as UTCTimestamp;
}

function addPriceSeries(
  chart: IChartApi,
  candles: Candle[],
  mode: ChartMode,
): ISeriesApi<SeriesType> {
  const ohlc = () =>
    candles.map((candle) => ({
      time: toChartTime(candle.session),
      open: Number(candle.open),
      high: Number(candle.high),
      low: Number(candle.low),
      close: Number(candle.close),
    }));
  const closes = () =>
    candles.map((candle) => ({
      time: toChartTime(candle.session),
      value: Number(candle.close),
    }));

  switch (mode) {
    case "candles": {
      const wick = resolvedToken("--muted");
      const series = chart.addSeries(CandlestickSeries, {
        upColor: resolvedToken("--up"),
        downColor: resolvedToken("--down"),
        wickUpColor: wick,
        wickDownColor: wick,
        borderVisible: false,
        priceFormat: PRICE_FORMAT,
      });
      series.setData(ohlc());
      return series;
    }
    case "bars": {
      const series = chart.addSeries(BarSeries, {
        upColor: resolvedToken("--up"),
        downColor: resolvedToken("--down"),
        priceFormat: PRICE_FORMAT,
      });
      series.setData(ohlc());
      return series;
    }
    case "line": {
      const series = chart.addSeries(LineSeries, {
        color: resolvedToken("--chart-stroke"),
        lineWidth: 2,
        priceFormat: PRICE_FORMAT,
      });
      series.setData(closes());
      return series;
    }
    case "area": {
      const stroke = resolvedToken("--chart-stroke");
      const fill = withOpacity(stroke, 0.12);
      const series = chart.addSeries(AreaSeries, {
        lineColor: stroke,
        lineWidth: 2,
        topColor: fill,
        bottomColor: fill,
        priceFormat: PRICE_FORMAT,
      });
      series.setData(closes());
      return series;
    }
  }
}

export function CandleChart({
  candles,
  mode = "candles",
  drawings = NO_DRAWINGS,
}: {
  candles: Candle[];
  mode?: ChartMode;
  drawings?: CandleDrawing[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const line = resolvedToken("--line");
    const lineSoft = resolvedToken("--line-soft");
    const muted = resolvedToken("--muted");
    const surface2 = resolvedToken("--surface-2");

    const chart = createChart(container, {
      autoSize: true,
      localization: { locale: "pt-BR" },
      layout: { background: { color: "transparent" }, textColor: muted },
      grid: { vertLines: { color: lineSoft }, horzLines: { color: lineSoft } },
      rightPriceScale: { borderColor: line, scaleMargins: { top: 0.1, bottom: 0.3 } },
      timeScale: { borderColor: line },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "custom", minMove: 1, formatter: formatAxisVolume },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });

    volumeSeries.setData(
      candles.map((candle) => ({
        time: toChartTime(candle.session),
        value: candle.tradedQuantity,
        color: surface2,
      })),
    );
    const range = openingRange(candles.length, container.clientWidth);
    if (range) {
      chart.timeScale().setVisibleLogicalRange(range);
    }

    chartRef.current = chart;
    return () => {
      chartRef.current = null;
      chart.remove();
    };
  }, [candles]);

  // Apart from the chart's creation, so changing the mode keeps the zoom and the scroll.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) {
      return;
    }

    const series = addPriceSeries(chart, candles, mode);
    // Behind the volume and the drawings, whenever it is added.
    series.setSeriesOrder(0);

    return () => {
      // A chart already removed took its series with it.
      if (chartRef.current === chart) {
        chart.removeSeries(series);
      }
    };
  }, [candles, mode]);

  // Apart from the chart's creation, so showing or hiding a drawing keeps the zoom.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) {
      return;
    }

    const titled = (containerRef.current?.clientWidth ?? 0) >= AXIS_TITLES_FROM_PX;
    const series = drawings.map((drawing) => {
      const line = chart.addSeries(LineSeries, {
        color: resolvedToken(drawing.color),
        lineWidth: drawing.width,
        lineStyle: drawing.dashed ? LineStyle.Dashed : LineStyle.Solid,
        title: titled && drawing.title !== null ? drawing.title : "",
        lastValueVisible: drawing.title !== null,
        priceFormat: PRICE_FORMAT,
        priceLineVisible: false,
        crosshairMarkerVisible: false,
        autoscaleInfoProvider: () => null,
      });
      line.setData(
        drawing.points.map((point) => ({
          time: toChartTime(point.session),
          value: Number(point.price),
        })),
      );
      return line;
    });

    return () => {
      // A chart already removed took its series with it.
      if (chartRef.current !== chart) {
        return;
      }
      for (const line of series) {
        chart.removeSeries(line);
      }
    };
  }, [candles, drawings]);

  return <div ref={containerRef} className="h-[420px] w-full lg:h-[520px]" />;
}
