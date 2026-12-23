import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fakeChart } from "./chart-wiring.fixtures";
import { toChartTime } from "./price-series";
import { RateLineChart } from "./rate-line-chart";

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
  RateLineChart({ points, exchangeRate: true, ...props });
  current().run();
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
