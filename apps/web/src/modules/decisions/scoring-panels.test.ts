import { describe, expect, it } from "vitest";

import { scoringPanels, type ScoringCounts } from "./scoring-panels";

const none: ScoringCounts = {
  hitRate: 0,
  calibration: 0,
  pnlOverTime: 0,
  aiCalibration: 0,
  paper: 0,
  research: 0,
  suggestions: 0,
};

describe("scoringPanels", () => {
  it("shows nothing when nothing is scored", () => {
    expect(scoringPanels(none).shown.size).toBe(0);
  });

  it("shows only the scored panels and lists the others as waiting", () => {
    const { shown, waiting } = scoringPanels({ ...none, hitRate: 2, suggestions: 5 });
    expect([...shown]).toEqual(["hitRate", "suggestions"]);
    expect(waiting).toEqual(["calibration", "pnlOverTime", "aiCalibration", "research"]);
  });

  it("never lists the paper record as waiting", () => {
    expect(scoringPanels({ ...none, hitRate: 1 }).waiting).not.toContain("paper");
    expect([...scoringPanels({ ...none, paper: 1 }).shown]).toEqual(["paper"]);
  });
});
