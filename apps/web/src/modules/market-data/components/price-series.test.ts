import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  LineSeries,
  type IChartApi,
} from "lightweight-charts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Candle } from "@fetha/engine";

import { addPriceSeries } from "./price-series";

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

describe("addPriceSeries", () => {
  it.each([
    ["candles", CandlestickSeries, ohlc],
    ["bars", BarSeries, ohlc],
    ["line", LineSeries, closes],
    ["area", AreaSeries, closes],
  ] as const)("draws %s from the right values", (mode, type, data) => {
    const series = { setData: vi.fn() };
    const addSeries = vi.fn(() => series);

    const added = addPriceSeries({ addSeries } as unknown as IChartApi, candles, mode);

    expect(added).toBe(series);
    expect(addSeries).toHaveBeenCalledExactlyOnceWith(type, expect.anything());
    expect(series.setData).toHaveBeenCalledExactlyOnceWith(data);
  });
});
