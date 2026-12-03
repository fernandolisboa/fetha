import { describe, expect, it } from "vitest";
import { indicatorKinds, indicatorSpecSchema } from "@fetha/contracts";

import { editorIndicatorKinds, isEditorIndicator } from "./editor-indicators";

describe("editorIndicatorKinds", () => {
  it("offers the indicators the editor has always drawn, none of the later kinds", () => {
    expect(editorIndicatorKinds).toEqual(["sma", "ema", "rsi", "atr", "iv_rank"]);
    for (const kind of editorIndicatorKinds) expect(indicatorKinds).toContain(kind);
  });

  it("tells a drawable spec from one that is only shown", () => {
    expect(isEditorIndicator(indicatorSpecSchema.parse({ kind: "sma", length: 20 }))).toBe(true);
    expect(isEditorIndicator(indicatorSpecSchema.parse({ kind: "adx", length: 14 }))).toBe(false);
    expect(
      isEditorIndicator(
        indicatorSpecSchema.parse({ kind: "bollinger_upper", length: 20, deviations: "2" }),
      ),
    ).toBe(false);
  });
});
