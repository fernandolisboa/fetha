"use client";

import { useEffect, useRef } from "react";
import {
  createChart,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
} from "lightweight-charts";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import type { Candle } from "@fetha/engine";

import type { ChartMode } from "../chart-mode";
import { axisTag, axisTitleRoom, formatAxisVolume, openingRange } from "./chart-formats";
import {
  anchorTimeAxis,
  PRICE_FORMAT,
  resolvedToken,
  swapPriceSeries,
  toChartTime,
} from "./price-series";

export interface CandleDrawing {
  id: string;
  points: { session: SessionDate; price: DecimalString }[];
  color: `--${string}`;
  dashed: boolean;
  width: 1 | 2;
  title: string | null;
  // Whether the price scale stretches to fit this line, so it is never cut.
  inPriceScale: boolean;
}

const NO_DRAWINGS: CandleDrawing[] = [];
const NO_SESSIONS: SessionDate[] = [];

export function CandleChart({
  candles,
  mode = "candles",
  drawings = NO_DRAWINGS,
  ahead = NO_SESSIONS,
}: {
  candles: Candle[];
  mode?: ChartMode;
  drawings?: CandleDrawing[];
  // Sessions after the last candle that the time axis holds empty, for a drawing to reach into.
  ahead?: SessionDate[];
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);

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
      lastValueVisible: axisTag(container.clientWidth, "").lastValueVisible,
      priceLineVisible: axisTag(container.clientWidth, "").lastValueVisible,
    });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });

    volumeSeries.setData([
      ...candles.map((candle) => ({
        time: toChartTime(candle.session),
        value: candle.tradedQuantity,
        color: surface2,
      })),
      ...ahead.map((session) => ({ time: toChartTime(session) })),
    ]);
    anchorTimeAxis(chart, ahead);
    const range = openingRange(candles.length, container.clientWidth, ahead.length);
    if (range) {
      const room =
        ahead.length > 0 ? axisTitleRoom(range.to - range.from + 1, container.clientWidth) : 0;
      chart.timeScale().setVisibleLogicalRange({ from: range.from, to: range.to + room });
    }

    chartRef.current = chart;
    return () => {
      chartRef.current = null;
      priceSeriesRef.current = null;
      chart.remove();
    };
  }, [candles, ahead]);

  // Apart from the chart's creation, so changing the mode keeps the zoom and the scroll.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) {
      return;
    }

    priceSeriesRef.current = swapPriceSeries(chart, priceSeriesRef.current, candles, mode);
  }, [candles, ahead, mode]);

  // Apart from the chart's creation, so showing or hiding a drawing keeps the zoom.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) {
      return;
    }

    const width = containerRef.current?.clientWidth ?? 0;
    const series = drawings.map((drawing) => {
      const line = chart.addSeries(LineSeries, {
        color: resolvedToken(drawing.color),
        lineWidth: drawing.width,
        lineStyle: drawing.dashed ? LineStyle.Dashed : LineStyle.Solid,
        ...axisTag(width, drawing.title),
        priceFormat: PRICE_FORMAT,
        priceLineVisible: false,
        crosshairMarkerVisible: false,
        ...(!drawing.inPriceScale && { autoscaleInfoProvider: () => null }),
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
  }, [candles, ahead, drawings]);

  return <div ref={containerRef} className="h-[420px] w-full lg:h-[520px]" />;
}
