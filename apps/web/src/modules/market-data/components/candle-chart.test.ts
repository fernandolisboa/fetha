import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import type { Candle } from "@fetha/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CandleChart, type CandleDrawing } from "./candle-chart";
import { fakeChart } from "./chart-wiring.fixtures";
import { toChartTime } from "./price-series";

const fake = vi.hoisted((): { current: unknown } => ({ current: null }));
const current = () => fake.current as ReturnType<typeof fakeChart>;

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useEffect: (effect: () => void, deps?: unknown[]) => {
    current().useEffect(effect, deps);
  },
  useRef: (initial: unknown) => current().useRef(initial),
}));
vi.mock("lightweight-charts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("lightweight-charts")>()),
  createChart: () => current().chart,
}));

const day = (value: string) => sessionDateSchema.parse(value);
const candles = [
  { session: day("2026-12-22"), close: "30.00", tradedQuantity: 100 },
] as unknown as Candle[];
const ahead = [day("2026-12-23"), day("2026-12-28")];
const anchorTime = toChartTime("2026-12-28");

const drawing = (id: string, inPriceScale: boolean): CandleDrawing => ({
  id,
  points: [{ session: day("2026-12-22"), price: decimalStringSchema.parse("30") }],
  color: "--ink",
  dashed: false,
  width: 1,
  title: null,
  inPriceScale,
});

beforeEach(() => {
  fake.current = fakeChart(1200);
  vi.stubGlobal("document", { documentElement: {} });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "#3fb8c8" }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function draw(props: Partial<Parameters<typeof CandleChart>[0]>) {
  current().render(() => CandleChart({ candles, mode: "line", ...props }));
  return current();
}

describe("the candle chart's wiring", () => {
  it("keeps the future sessions empty on the time axis with no drawing at all", () => {
    const [volume] = draw({ ahead }).series;

    expect(volume?.setData).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ time: toChartTime("2026-12-22"), value: 100 }),
      { time: toChartTime("2026-12-23") },
      { time: anchorTime },
    ]);
  });

  it("anchors the axis on the last future session and opens past it, with room for the names", () => {
    const chart = draw({ ahead });
    const anchor = chart.series.find((series) => series.options.visible === false);

    expect(anchor?.setData).toHaveBeenCalledExactlyOnceWith([{ time: anchorTime, value: 0 }]);
    expect(chart.setVisibleLogicalRange).toHaveBeenCalledExactlyOnceWith({ from: 0, to: 3 });
  });

  it("lets a line marked for it stretch the price scale, and no other", () => {
    const chart = draw({ drawings: [drawing("range", true), drawing("reading", false)] });
    const drawn = chart.lines().filter((series) => series.options.crosshairMarkerVisible === false);

    expect(drawn.map((series) => "autoscaleInfoProvider" in series.options)).toEqual([false, true]);
  });

  it("adds no anchor without future sessions", () => {
    const chart = draw({});

    expect(chart.series.some((series) => series.options.visible === false)).toBe(false);
  });
});

describe("the candle chart when its data is read again", () => {
  const candle = (session: string, close = "30.00") =>
    ({ session: day(session), close, tradedQuantity: 100 }) as unknown as Candle;
  const history = () => [candle("2026-12-18"), candle("2026-12-21")];

  it("keeps the live chart when the same sessions come in new arrays", () => {
    draw({ candles: history(), ahead: [...ahead] });
    const chart = draw({ candles: history(), ahead: [...ahead] });

    expect(chart.chart.remove).not.toHaveBeenCalled();
    expect(chart.setVisibleLogicalRange).toHaveBeenCalledOnce();
    expect(chart.series[0]?.setData).toHaveBeenCalledTimes(2);
  });

  it("only updates the data when a session is gained and the oldest one dropped", () => {
    draw({ candles: history(), ahead });
    const chart = draw({
      candles: [candle("2026-12-21"), candle("2026-12-23")],
      ahead: [day("2026-12-28"), day("2026-12-29")],
    });
    const [volume] = chart.series;
    const anchor = chart.series.find((series) => series.options.visible === false);

    expect(chart.chart.remove).not.toHaveBeenCalled();
    expect(chart.setVisibleLogicalRange).toHaveBeenCalledOnce();
    expect(volume?.setData).toHaveBeenLastCalledWith([
      expect.objectContaining({ time: toChartTime("2026-12-21") }),
      expect.objectContaining({ time: toChartTime("2026-12-23") }),
      { time: toChartTime("2026-12-28") },
      { time: toChartTime("2026-12-29") },
    ]);
    expect(anchor?.setData).toHaveBeenLastCalledWith([
      { time: toChartTime("2026-12-29"), value: 0 },
    ]);
  });

  it("opens a new chart when the history changed", () => {
    draw({ candles: history() });
    const chart = draw({ candles: [candle("2026-12-18", "15.00"), candle("2026-12-21", "15.00")] });

    expect(chart.chart.remove).toHaveBeenCalledOnce();
    expect(chart.series.filter((series) => series.options.priceScaleId === "")).toHaveLength(2);
  });

  it("opens a new chart in another theme", () => {
    draw({ candles: history() });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "#111111" }));
    const chart = draw({ candles: history() });

    expect(chart.chart.remove).toHaveBeenCalledOnce();
  });

  it("removes the chart on unmount, after an update too", () => {
    draw({ candles: history() });
    const chart = draw({ candles: history() });
    chart.unmount();

    expect(chart.chart.remove).toHaveBeenCalledOnce();
  });
});
