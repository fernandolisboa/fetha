import { formatPercent } from "@/lib/format/percent";
import { chartReadingThresholds } from "@fetha/engine";

import { chartDrawingColors, type GroupedCandleDrawing } from "./drawing-groups";
import type { ChartDrawing, ChartDrawingLabel } from "./drawings";
import { t } from "./strings";

function axisTitle(label: ChartDrawingLabel): string | null {
  switch (label.key) {
    case "support":
      return t.axis.support;
    case "resistance":
      return t.axis.resistance;
    case "channel_high":
      return t.axis.channelHigh(chartReadingThresholds.breakoutSessions);
    case "channel_low":
      return t.axis.channelLow(chartReadingThresholds.breakoutSessions);
    case "retracement_ratio":
      return formatPercent(label.ratio);
    case "retracement_leg":
    case "outline":
    case "neckline":
      return null;
  }
}

export function candleDrawings(drawings: readonly ChartDrawing[]): GroupedCandleDrawing[] {
  return drawings.map(({ id, group, points, line, label }) => ({
    id,
    group,
    points,
    color: chartDrawingColors[group],
    dashed: line === "dashed",
    width: label.key === "outline" ? 2 : 1,
    title: axisTitle(label),
  }));
}
