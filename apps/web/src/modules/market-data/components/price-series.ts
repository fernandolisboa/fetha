import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle } from "@fetha/engine";

import type { ChartMode } from "../chart-mode";
import { formatAxisPrice, withOpacity } from "./chart-formats";

// Per series: a chart-wide price formatter would also rewrite the volume.
export const PRICE_FORMAT = { type: "custom", minMove: 0.01, formatter: formatAxisPrice } as const;

export function resolvedToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// lightweight-charts draws on a canvas: it needs resolved color strings and
// plain numbers, not decimal.js values or CSS `var()` references (a canvas
// 2D context does not resolve custom properties). This stays a pure
// rendering boundary; no price arithmetic happens here (CLAUDE.md's
// decimal-only rule governs computation, not pixel placement).
export function toChartTime(session: string): UTCTimestamp {
  return (new Date(`${session}T00:00:00Z`).getTime() / 1000) as UTCTimestamp;
}

// The view hangs from the newest bar that has a value, which empty points are not: without this
// hidden one on the last empty session, removing a line that reaches there would move the view.
export function anchorTimeAxis(
  chart: IChartApi,
  ahead: readonly string[],
): ISeriesApi<"Line"> | null {
  if (ahead.length === 0) return null;
  const anchor = chart.addSeries(LineSeries, { visible: false, priceScaleId: "" });
  moveTimeAxisAnchor(anchor, ahead);
  return anchor;
}

export function moveTimeAxisAnchor(anchor: ISeriesApi<"Line">, ahead: readonly string[]): void {
  const end = ahead.at(-1);
  if (end) anchor.setData([{ time: toChartTime(end), value: 0 }]);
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

export function swapPriceSeries(
  chart: IChartApi,
  previous: ISeriesApi<SeriesType> | null,
  candles: Candle[],
  mode: ChartMode,
): ISeriesApi<SeriesType> {
  const series = addPriceSeries(chart, candles, mode);
  // Behind the volume and the drawings, whenever it is added.
  series.setSeriesOrder(0);
  // Removed only now: a price scale left without a series forgets a zoom made by hand.
  if (previous) {
    chart.removeSeries(previous);
  }
  return series;
}
