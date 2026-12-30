import { LineSeries } from "lightweight-charts";
import { vi } from "vitest";

// The charts are tested without a DOM: the effects a component registers are run by hand, as React
// would across renders, against a chart that records what it is given.
export interface FakeSeries {
  type: unknown;
  options: Record<string, unknown>;
  setData: ReturnType<typeof vi.fn>;
}

interface Effect {
  run: () => unknown;
  deps: unknown[] | undefined;
  cleanup?: unknown;
}

const changed = (before: unknown[] | undefined, after: unknown[] | undefined) =>
  !before || !after || after.some((dep, index) => !Object.is(dep, before[index]));

const cleanUp = ({ cleanup }: Effect) => {
  if (typeof cleanup === "function") (cleanup as () => void)();
};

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
  const refs: { current: unknown }[] = [];
  const effects: Effect[] = [];
  let pending: Effect[] = [];
  let refIndex = 0;
  return {
    chart,
    series,
    setVisibleLogicalRange,
    createPriceLine,
    lines: () => series.filter((added) => added.type === LineSeries),
    useEffect: (run: () => unknown, deps?: unknown[]) => {
      pending.push({ run, deps });
    },
    // The first ref of each chart is its container.
    useRef: (initial: unknown) => {
      const index = refIndex++;
      refs[index] ??= { current: index === 0 ? { clientWidth: width } : initial };
      return refs[index];
    },
    render: (component: () => unknown) => {
      refIndex = 0;
      pending = [];
      component();
      const due = pending.flatMap((effect, index) =>
        changed(effects[index]?.deps, effect.deps) ? [{ effect, index }] : [],
      );
      for (const { index } of due) {
        const previous = effects[index];
        if (previous) cleanUp(previous);
      }
      for (const { effect, index } of due) {
        effects[index] = { ...effect, cleanup: effect.run() };
      }
    },
    unmount: () => {
      for (const effect of effects) cleanUp(effect);
    },
  };
}
