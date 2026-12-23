import type { CandleDrawing } from "@/modules/market-data/client";

import type { ChartDrawingGroup } from "./drawings";

export type GroupedCandleDrawing = CandleDrawing & { group: ChartDrawingGroup };

export const chartDrawingGroups = [
  "levels",
  "breakout",
  "retracement",
  "head_and_shoulders",
  "double",
  "expected_range",
] as const satisfies readonly ChartDrawingGroup[];

export const chartDrawingColors = {
  levels: "--muted",
  breakout: "--ink",
  retracement: "--greek-gamma",
  head_and_shoulders: "--greek-vega",
  double: "--greek-theta",
  expected_range: "--greek-delta",
} as const satisfies Record<ChartDrawingGroup, `--${string}`>;

export function visibleDrawings(
  drawings: readonly GroupedCandleDrawing[],
  hidden: readonly ChartDrawingGroup[],
  onNominalPrice: boolean,
): GroupedCandleDrawing[] {
  return onNominalPrice ? [] : drawings.filter((drawing) => !hidden.includes(drawing.group));
}
