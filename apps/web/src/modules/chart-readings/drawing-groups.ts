import type { CandleDrawing } from "@/modules/market-data/client";

import type { ChartDrawingGroup } from "./drawings";

export type GroupedCandleDrawing = CandleDrawing & { group: ChartDrawingGroup };

export const chartDrawingGroups = [
  "levels",
  "breakout",
  "retracement",
  "head_and_shoulders",
  "double",
] as const satisfies readonly ChartDrawingGroup[];

export const chartDrawingColors = {
  levels: "--muted",
  breakout: "--ink",
  retracement: "--greek-gamma",
  head_and_shoulders: "--greek-vega",
  double: "--greek-theta",
} as const satisfies Record<ChartDrawingGroup, `--${string}`>;
