import { LineSeries } from "lightweight-charts";
import { vi } from "vitest";

// The charts are tested without a DOM: the effects a component registers are run by hand against a
// chart that records what it is given.
export interface FakeSeries {
  type: unknown;
  options: Record<string, unknown>;
  setData: ReturnType<typeof vi.fn>;
}

export function fakeChart(width: number) {
  const series: FakeSeries[] = [];
  const setVisibleLogicalRange = vi.fn();
  const createPriceLine = vi.fn();
  const chart = {
    addSeries: (type: unknown, options: Record<string, unknown>) => {
      const added = {
        type,
        options,
        setData: vi.fn(),
        setSeriesOrder: vi.fn(),
        priceScale: () => ({ applyOptions: vi.fn() }),
        createPriceLine,
        removePriceLine: vi.fn(),
      };
      series.push(added);
      return added;
    },
    removeSeries: vi.fn(),
    remove: vi.fn(),
    timeScale: () => ({ setVisibleLogicalRange }),
  };
  const effects: (() => void)[] = [];
  let refs = 0;
  return {
    chart,
    series,
    setVisibleLogicalRange,
    createPriceLine,
    lines: () => series.filter((added) => added.type === LineSeries),
    useEffect: (effect: () => void) => {
      effects.push(effect);
    },
    // The first ref of each chart is its container.
    useRef: <T>(initial: T) => ({ current: refs++ === 0 ? { clientWidth: width } : initial }),
    run: () => {
      for (const effect of effects) effect();
    },
  };
}
