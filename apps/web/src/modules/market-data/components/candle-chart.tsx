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
import { formatAxisVolume, openingRange } from "./chart-formats";
import { addPriceSeries, PRICE_FORMAT, resolvedToken, toChartTime } from "./price-series";

export interface CandleDrawing {
  id: string;
  points: { session: SessionDate; price: DecimalString }[];
  color: `--${string}`;
  dashed: boolean;
  width: 1 | 2;
  title: string | null;
}

const NO_DRAWINGS: CandleDrawing[] = [];
// Narrower than this, the names on the price axis cover the candles: only the prices stay.
const AXIS_TITLES_FROM_PX = 560;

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
      priceSeriesRef.current = null;
      chart.remove();
    };
  }, [candles]);

  // Apart from the chart's creation, so changing the mode keeps the zoom and the scroll.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) {
      return;
    }

    const previous = priceSeriesRef.current;
    const series = addPriceSeries(chart, candles, mode);
    // Behind the volume and the drawings, whenever it is added.
    series.setSeriesOrder(0);
    // Removed only now: a price scale left without a series forgets a zoom made by hand.
    if (previous) {
      chart.removeSeries(previous);
    }
    priceSeriesRef.current = series;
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
