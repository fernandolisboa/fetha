import { describe, expect, it } from "vitest";

import { visibleDrawings, type GroupedCandleDrawing } from "./drawing-groups";

const drawing = (group: GroupedCandleDrawing["group"]): GroupedCandleDrawing => ({
  id: group,
  group,
  points: [],
  color: "--ink",
  dashed: false,
  width: 1,
  title: null,
});
const all = [drawing("levels"), drawing("breakout")];

describe("visibleDrawings", () => {
  it("leaves out the hidden groups", () => {
    expect(visibleDrawings(all, ["levels"], false)).toEqual([drawing("breakout")]);
    expect(visibleDrawings(all, [], false)).toEqual(all);
  });

  it("draws nothing on the nominal price", () => {
    expect(visibleDrawings(all, [], true)).toEqual([]);
  });
});
