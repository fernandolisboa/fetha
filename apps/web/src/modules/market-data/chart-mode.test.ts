import { afterEach, describe, expect, it, vi } from "vitest";

import {
  chartModeSnapshot,
  serverChartModeSnapshot,
  setChartMode,
  subscribeToChartMode,
} from "./chart-mode";

function stubStorage(storage: {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}) {
  vi.stubGlobal("window", {
    localStorage: storage,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("chart mode", () => {
  it("draws candles on the server, with nothing stored and with an unknown value", () => {
    const storage = memoryStorage();
    stubStorage(storage);

    expect(serverChartModeSnapshot()).toBe("candles");
    expect(chartModeSnapshot()).toBe("candles");
    storage.setItem("fetha.chart.mode", "renko");
    expect(chartModeSnapshot()).toBe("candles");
  });

  it("remembers the choice and tells its subscribers until they leave", () => {
    const storage = memoryStorage();
    stubStorage(storage);
    const listener = vi.fn();
    const unsubscribe = subscribeToChartMode(listener);

    setChartMode("line");
    unsubscribe();
    setChartMode("area");

    expect(listener).toHaveBeenCalledTimes(1);
    expect(storage.getItem("fetha.chart.mode")).toBe("area");
    expect(chartModeSnapshot()).toBe("area");
  });

  it("still changes when the browser blocks the store", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    stubStorage({ getItem: blocked, setItem: blocked });

    expect(chartModeSnapshot()).toBe("candles");
    setChartMode("bars");

    expect(chartModeSnapshot()).toBe("bars");
  });
});
