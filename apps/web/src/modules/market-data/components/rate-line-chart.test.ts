import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeChart } from "./chart-wiring.fixtures";
import { toChartTime } from "./price-series";
import { RateLineChart } from "./rate-line-chart";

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
const rate = decimalStringSchema.parse("5.4");
const points = [{ date: day("2026-12-22"), rate }];
const end = day("2026-12-28");
const ahead = [day("2026-12-23"), end];
const anchorTime = toChartTime("2026-12-28");
const expectedLines = [{ id: "narrow", dashed: false, points: [{ session: end, price: rate }] }];

beforeEach(() => {
  fake.current = fakeChart(1200);
  vi.stubGlobal("document", { documentElement: {} });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "#3fb8c8" }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function draw(props: Partial<Parameters<typeof RateLineChart>[0]>) {
  current().render(() => RateLineChart({ points, exchangeRate: true, ...props }));
  return current();
}

describe("the rate chart's wiring", () => {
  it("keeps the future dates empty on the time axis with no line to reach them", () => {
    const [rates] = draw({ ahead }).series;

    expect(rates?.setData).toHaveBeenCalledExactlyOnceWith([
      { time: toChartTime("2026-12-22"), value: 5.4 },
      { time: toChartTime("2026-12-23") },
      { time: anchorTime },
    ]);
  });

  it("anchors the axis on the last future date and opens past it, with room for the names", () => {
    const chart = draw({ ahead });
    const anchor = chart.series.find((series) => series.options.visible === false);

    expect(anchor?.setData).toHaveBeenCalledExactlyOnceWith([{ time: anchorTime, value: 0 }]);
    expect(chart.setVisibleLogicalRange).toHaveBeenCalledExactlyOnceWith({ from: 0, to: 3 });
  });

  it("counts the expected range in the price scale, and leaves the levels out of it", () => {
    const chart = draw({ ahead, expectedLines, levels: [{ role: "support", rate }] });
    const [projected] = chart
      .lines()
      .filter((series) => series.options.crosshairMarkerVisible === false);

    expect(projected?.setData).toHaveBeenCalledExactlyOnceWith([{ time: anchorTime, value: 5.4 }]);
    expect(projected?.options).not.toHaveProperty("autoscaleInfoProvider");
    // A price line never stretches the scale.
    expect(chart.createPriceLine).toHaveBeenCalledOnce();
  });

  it("leaves the opening view alone with no future dates and a short series", () => {
    expect(draw({}).setVisibleLogicalRange).not.toHaveBeenCalled();
  });
});

describe("the rate chart when its data is read again", () => {
  const point = (date: string, value = "5.4") => ({
    date: day(date),
    rate: decimalStringSchema.parse(value),
  });
  const history = () => [point("2026-12-18"), point("2026-12-21")];

  it("keeps the live chart when the same dates come in new arrays", () => {
    draw({ points: history(), ahead: [...ahead] });
    const chart = draw({ points: history(), ahead: [...ahead] });

    expect(chart.chart.remove).not.toHaveBeenCalled();
    expect(chart.setVisibleLogicalRange).toHaveBeenCalledOnce();
    expect(chart.series[0]?.setData).toHaveBeenCalledTimes(2);
  });

  it("only updates the data when a date is gained and the oldest one dropped", () => {
    draw({ points: history(), ahead });
    const chart = draw({
      points: [point("2026-12-21"), point("2026-12-23")],
      ahead: [day("2026-12-28"), day("2026-12-29")],
    });
    const anchor = chart.series.find((series) => series.options.visible === false);

    expect(chart.chart.remove).not.toHaveBeenCalled();
    expect(chart.series[0]?.setData).toHaveBeenLastCalledWith([
      { time: toChartTime("2026-12-21"), value: 5.4 },
      { time: toChartTime("2026-12-23"), value: 5.4 },
      { time: toChartTime("2026-12-28") },
      { time: toChartTime("2026-12-29") },
    ]);
    expect(anchor?.setData).toHaveBeenLastCalledWith([
      { time: toChartTime("2026-12-29"), value: 0 },
    ]);
  });

  it("opens a new chart when the history changed", () => {
    draw({ points: history() });
    const chart = draw({ points: [point("2026-12-18", "2700"), point("2026-12-21", "2700")] });

    expect(chart.chart.remove).toHaveBeenCalledOnce();
  });

  it("opens a new chart in another theme", () => {
    draw({ points: history() });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "#111111" }));
    const chart = draw({ points: history() });

    expect(chart.chart.remove).toHaveBeenCalledOnce();
  });

  it("removes the chart on unmount, after an update too", () => {
    draw({ points: history() });
    const chart = draw({ points: history() });
    chart.unmount();

    expect(chart.chart.remove).toHaveBeenCalledOnce();
  });
});
