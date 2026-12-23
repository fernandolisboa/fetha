import { describe, expect, it } from "vitest";

import {
  chartDrawingColors,
  chartDrawingGroups,
  visibleDrawings,
  type GroupedCandleDrawing,
} from "./drawing-groups";

const drawing = (group: GroupedCandleDrawing["group"]): GroupedCandleDrawing => ({
  id: group,
  group,
  points: [],
  color: "--ink",
  dashed: false,
  width: 1,
  title: null,
  inPriceScale: false,
});
const all = [drawing("levels"), drawing("breakout")];

describe("visibleDrawings", () => {
  it("leaves out the hidden groups", () => {
    expect(visibleDrawings(all, ["levels"], false)).toEqual([drawing("breakout")]);
    expect(visibleDrawings(all, [], false)).toEqual(all);
  });

  it("hides the expected range like any other group", () => {
    const drawings = [drawing("levels"), drawing("expected_range")];

    expect(visibleDrawings(drawings, ["expected_range"], false)).toEqual([drawing("levels")]);
    expect(chartDrawingGroups.at(-1)).toBe("expected_range");
    expect(chartDrawingColors.expected_range).toBe("--greek-delta");
  });

  it("draws nothing on the nominal price", () => {
    expect(visibleDrawings(all, [], true)).toEqual([]);
  });
});
