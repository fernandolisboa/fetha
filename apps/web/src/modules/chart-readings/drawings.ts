import type { DecimalString, SessionDate } from "@fetha/contracts";
import {
  chartReadingThresholds,
  type ChartFigure,
  type ChartFigureKind,
  type ChartPoint,
  type ChartReadings,
} from "@fetha/engine";

import { figureId, levelRole } from "./reading-parts";

export type ChartDrawingGroup =
  "levels" | "breakout" | "retracement" | "head_and_shoulders" | "double" | "expected_range";

export type ChartDrawingLabel =
  | { key: "support" | "resistance" | "channel_high" | "channel_low" }
  | { key: "retracement_leg" }
  | { key: "retracement_ratio"; ratio: DecimalString }
  | { key: "outline" | "neckline"; kind: ChartFigureKind };

export interface ChartDrawing {
  id: string;
  group: ChartDrawingGroup;
  points: ChartPoint[];
  line: "solid" | "dashed";
  label: ChartDrawingLabel;
}

const figureGroups = {
  head_and_shoulders: "head_and_shoulders",
  inverse_head_and_shoulders: "head_and_shoulders",
  double_top: "double",
  double_bottom: "double",
} as const satisfies Record<ChartFigureKind, ChartDrawingGroup>;

function horizontal(price: DecimalString, from: SessionDate, to: SessionDate): ChartPoint[] {
  return [
    { session: from, price },
    { session: to, price },
  ];
}

function figureDrawings(figure: ChartFigure): ChartDrawing[] {
  const id = figureId(figure);
  const group = figureGroups[figure.kind];
  return [
    {
      id: `${id}-outline`,
      group,
      points: figure.points,
      line: "solid",
      label: { key: "outline", kind: figure.kind },
    },
    {
      id: `${id}-neckline`,
      group,
      points: [figure.neckline.from, figure.neckline.to],
      line: "dashed",
      label: { key: "neckline", kind: figure.kind },
    },
  ];
}

// What to draw over the candles for a reading, every price the engine's own. `sessions` are the
// chart's candle sessions, oldest first.
export function chartDrawings(
  readings: ChartReadings,
  sessions: readonly SessionDate[],
): ChartDrawing[] {
  const read = readings.session;
  if (read === null) return [];
  const drawings: ChartDrawing[] = readings.levels.map((level, index) => ({
    id: `level-${String(index)}`,
    group: "levels",
    points: horizontal(level.price, level.firstTurn, read),
    line: "solid",
    label: { key: levelRole(level) },
  }));

  const { breakout, retracement } = readings;
  const readAt = sessions.indexOf(read);
  const channelStart = sessions[Math.max(0, readAt - chartReadingThresholds.breakoutSessions)];
  if (breakout && readAt > 0 && channelStart) {
    drawings.push({
      id: "breakout",
      group: "breakout",
      points: horizontal(breakout.level, channelStart, read),
      line: "dashed",
      label: { key: breakout.direction === "up" ? "channel_high" : "channel_low" },
    });
  }
  if (retracement) {
    drawings.push({
      id: "retracement-leg",
      group: "retracement",
      points: [retracement.start, retracement.end],
      line: "solid",
      label: { key: "retracement_leg" },
    });
    for (const { ratio, price } of retracement.levels) {
      drawings.push({
        id: `retracement-${ratio}`,
        group: "retracement",
        points: horizontal(price, retracement.start.session, read),
        line: "dashed",
        label: { key: "retracement_ratio", ratio },
      });
    }
  }
  return [...drawings, ...readings.figures.flatMap(figureDrawings)];
}
