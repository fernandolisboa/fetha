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
  useEffect: (effect: () => void) => {
    current().useEffect(effect);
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
  CandleChart({ candles, mode: "line", ...props });
  current().run();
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
