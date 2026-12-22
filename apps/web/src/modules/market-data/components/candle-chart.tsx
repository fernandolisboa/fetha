"use client";

import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type UTCTimestamp,
} from "lightweight-charts";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import type { Candle } from "@fetha/engine";

import { formatAxisPrice, formatAxisVolume, openingRange } from "./chart-formats";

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

export function CandleChart({
  candles,
  drawings = NO_DRAWINGS,
}: {
  candles: Candle[];
  drawings?: CandleDrawing[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const up = resolvedToken("--up");
    const down = resolvedToken("--down");
    const line = resolvedToken("--line");
    const lineSoft = resolvedToken("--line-soft");
    const muted = resolvedToken("--muted");
    const surface2 = resolvedToken("--surface-2");

    const chart = createChart(container, {
      autoSize: true,
      localization: { locale: "pt-BR" },
      layout: { background: { color: "transparent" }, textColor: muted },
      grid: { vertLines: { color: lineSoft }, horzLines: { color: lineSoft } },
      rightPriceScale: { borderColor: line },
      timeScale: { borderColor: line },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: up,
      downColor: down,
      wickUpColor: muted,
      wickDownColor: muted,
      borderVisible: false,
      priceFormat: PRICE_FORMAT,
    });
    candleSeries.priceScale().applyOptions({ scaleMargins: { top: 0.1, bottom: 0.3 } });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "custom", minMove: 1, formatter: formatAxisVolume },
      priceScaleId: "",
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });

    candleSeries.setData(
      candles.map((candle) => ({
        time: toChartTime(candle.session),
        open: Number(candle.open),
        high: Number(candle.high),
        low: Number(candle.low),
        close: Number(candle.close),
      })),
    );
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

  return <div ref={containerRef} className="h-[420px] w-full" />;
}
