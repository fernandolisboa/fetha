import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  LineSeries,
  type IChartApi,
  type ISeriesApi,
  type SeriesType,
} from "lightweight-charts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Candle } from "@fetha/engine";

import { anchorTimeAxis, swapPriceSeries, toChartTime } from "./price-series";

const candles = [
  { session: "2026-12-22", open: "30.10", high: "31.00", low: "29.90", close: "30.50" },
  { session: "2026-12-23", open: "30.60", high: "30.80", low: "30.00", close: "30.20" },
] as Candle[];
const times = [1_766_361_600 + 31_536_000, 1_766_448_000 + 31_536_000];
const ohlc = [
  { time: times[0], open: 30.1, high: 31, low: 29.9, close: 30.5 },
  { time: times[1], open: 30.6, high: 30.8, low: 30, close: 30.2 },
];
const closes = [
  { time: times[0], value: 30.5 },
  { time: times[1], value: 30.2 },
];

beforeEach(() => {
  vi.stubGlobal("document", { documentElement: {} });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => " #3fb8c8" }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function fakeChart() {
  const series = { setData: vi.fn(), setSeriesOrder: vi.fn() };
  const addSeries = vi.fn(() => series);
  const removeSeries = vi.fn();
  return {
    series,
    addSeries,
    removeSeries,
    chart: { addSeries, removeSeries } as unknown as IChartApi,
  };
}

describe("swapPriceSeries", () => {
  it.each([
    ["candles", CandlestickSeries, ohlc],
    ["bars", BarSeries, ohlc],
    ["line", LineSeries, closes],
    ["area", AreaSeries, closes],
  ] as const)("draws %s from the right values, behind the rest", (mode, type, data) => {
    const { chart, series, addSeries, removeSeries } = fakeChart();

    expect(swapPriceSeries(chart, null, candles, mode)).toBe(series);
    expect(addSeries).toHaveBeenCalledExactlyOnceWith(type, expect.anything());
    expect(series.setData).toHaveBeenCalledExactlyOnceWith(data);
    expect(series.setSeriesOrder).toHaveBeenCalledExactlyOnceWith(0);
    expect(removeSeries).not.toHaveBeenCalled();
  });

  it("removes the previous series only once the new one is there", () => {
    const { chart, addSeries, removeSeries } = fakeChart();
    const previous = {} as ISeriesApi<SeriesType>;

    swapPriceSeries(chart, previous, candles, "line");

    expect(removeSeries).toHaveBeenCalledExactlyOnceWith(previous);
    expect(addSeries).toHaveBeenCalledBefore(removeSeries);
  });
});

describe("anchorTimeAxis", () => {
  it("puts a hidden value on the last empty session, outside the price scale", () => {
    const { chart, series, addSeries } = fakeChart();

    anchorTimeAxis(chart, ["2026-12-23", "2026-12-28"]);

    expect(addSeries).toHaveBeenCalledExactlyOnceWith(LineSeries, {
      visible: false,
      priceScaleId: "",
    });
    expect(series.setData).toHaveBeenCalledExactlyOnceWith([
      { time: toChartTime("2026-12-28"), value: 0 },
    ]);
  });

  it("adds nothing with no empty session", () => {
    const { chart, addSeries } = fakeChart();

    anchorTimeAxis(chart, []);

    expect(addSeries).not.toHaveBeenCalled();
  });
});
