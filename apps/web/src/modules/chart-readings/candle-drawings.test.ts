import { describe, expect, it } from "vitest";
import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";

import { candleDrawings } from "./candle-drawings";
import type { ChartDrawing } from "./drawings";

const points = [
  { session: sessionDateSchema.parse("2026-12-01"), price: decimalStringSchema.parse("10") },
];

function drawing(group: ChartDrawing["group"], label: ChartDrawing["label"]): ChartDrawing {
  return { id: label.key, group, points, line: "solid", label };
}

describe("candleDrawings", () => {
  it("gives each group its own colour and names only levels, breakouts and ratios on the axis", () => {
    const mapped = candleDrawings([
      drawing("levels", { key: "support" }),
      drawing("levels", { key: "resistance" }),
      drawing("breakout", { key: "channel_high" }),
      drawing("breakout", { key: "channel_low" }),
      drawing("retracement", {
        key: "retracement_ratio",
        ratio: decimalStringSchema.parse("0.382"),
      }),
      drawing("retracement", { key: "retracement_leg" }),
      drawing("head_and_shoulders", { key: "outline", kind: "head_and_shoulders" }),
      drawing("double", { key: "neckline", kind: "double_top" }),
    ]);

    expect(mapped.map((d) => [d.color, d.title, d.width])).toEqual([
      ["--muted", "Suporte", 1],
      ["--muted", "Resistência", 1],
      ["--ink", "Máxima 20", 1],
      ["--ink", "Mínima 20", 1],
      ["--greek-gamma", "38,2%", 1],
      ["--greek-gamma", null, 1],
      ["--greek-vega", null, 2],
      ["--greek-theta", null, 1],
    ]);
  });

  it("keeps the engine's points and marks a dashed line", () => {
    const [mapped] = candleDrawings([
      { ...drawing("breakout", { key: "channel_high" }), line: "dashed" },
    ]);

    expect(mapped?.points).toEqual(points);
    expect(mapped?.dashed).toBe(true);
  });
});
