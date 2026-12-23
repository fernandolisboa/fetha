import { browserSetting } from "@/lib/browser-setting";

export const chartModes = ["candles", "bars", "line", "area"] as const;
export type ChartMode = (typeof chartModes)[number];

const DEFAULT_MODE: ChartMode = "candles";
const setting = browserSetting("fetha.chart.mode");

export function chartModeSnapshot(): ChartMode {
  const stored = setting.read();
  return chartModes.find((mode) => mode === stored) ?? DEFAULT_MODE;
}

export function serverChartModeSnapshot(): ChartMode {
  return DEFAULT_MODE;
}

export function setChartMode(mode: ChartMode): void {
  setting.write(mode);
}

export const subscribeToChartMode = setting.subscribe;
