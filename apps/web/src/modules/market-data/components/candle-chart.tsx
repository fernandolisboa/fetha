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
  moveTimeAxisAnchor,
  PRICE_FORMAT,
  resolvedToken,
  swapPriceSeries,
  toChartTime,
} from "./price-series";
import { continuesSeries } from "./series-continuation";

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

interface LiveChart {
  chart: IChartApi;
  volume: ISeriesApi<"Histogram">;
  anchor: ISeriesApi<"Line"> | null;
  // The colors it was created with: another theme needs a new chart.
  colors: string;
  signatures: string[];
}

const candleSignature = ({ session, open, high, low, close, tradedQuantity }: Candle) =>
  [session, open, high, low, close, tradedQuantity].join("|");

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
  const liveRef = useRef<LiveChart | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);

  // New data that continues the drawn one only updates the live chart, which keeps the zoom and
  // the scroll across a `router.refresh()`.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const signatures = candles.map(candleSignature);
    const line = resolvedToken("--line");
    const lineSoft = resolvedToken("--line-soft");
    const muted = resolvedToken("--muted");
    const surface2 = resolvedToken("--surface-2");
    const colors = [line, lineSoft, muted, surface2].join();
    const volume = [
      ...candles.map((candle) => ({
        time: toChartTime(candle.session),
        value: candle.tradedQuantity,
        color: surface2,
      })),
      ...ahead.map((session) => ({ time: toChartTime(session) })),
    ];

    const live = liveRef.current;
    if (
      live &&
      (live.anchor === null) === (ahead.length === 0) &&
      live.colors === colors &&
      continuesSeries(live.signatures, signatures)
    ) {
      live.volume.setData(volume);
      if (live.anchor) moveTimeAxisAnchor(live.anchor, ahead);
      live.signatures = signatures;
      return;
    }
    live?.chart.remove();
    priceSeriesRef.current = null;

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

    volumeSeries.setData(volume);
    const anchor = anchorTimeAxis(chart, ahead);
    const range = openingRange(candles.length, container.clientWidth, ahead.length);
    if (range) {
      const room =
        ahead.length > 0 ? axisTitleRoom(range.to - range.from + 1, container.clientWidth) : 0;
      chart.timeScale().setVisibleLogicalRange({ from: range.from, to: range.to + room });
    }

    liveRef.current = { chart, volume: volumeSeries, anchor, colors, signatures };
  }, [candles, ahead]);

  useEffect(
    () => () => {
      liveRef.current?.chart.remove();
      liveRef.current = null;
      priceSeriesRef.current = null;
    },
    [],
  );

  // Apart from the chart's creation, so changing the mode keeps the zoom and the scroll.
  useEffect(() => {
    const chart = liveRef.current?.chart;
    if (!chart) {
      return;
    }

    priceSeriesRef.current = swapPriceSeries(chart, priceSeriesRef.current, candles, mode);
  }, [candles, ahead, mode]);

  // Apart from the chart's creation, so showing or hiding a drawing keeps the zoom.
  useEffect(() => {
    const chart = liveRef.current?.chart;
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
      if (liveRef.current?.chart !== chart) {
        return;
      }
      for (const line of series) {
        chart.removeSeries(line);
      }
    };
  }, [candles, ahead, drawings]);

  return <div ref={containerRef} className="h-[420px] w-full lg:h-[520px]" />;
}
