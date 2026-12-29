export const scoringPanelIds = [
  "hitRate",
  "calibration",
  "pnlOverTime",
  "aiCalibration",
  "paper",
  "research",
  "suggestions",
] as const;

export type ScoringPanelId = (typeof scoringPanelIds)[number];

// How many scores stand behind each of the journal's panels.
export type ScoringCounts = Record<ScoringPanelId, number>;

// A panel shows only when it has a score. The paper record is left out of the waiting list: most
// users have no paper portfolio, so naming it would promise a score that never comes.
export function scoringPanels(counts: ScoringCounts): {
  shown: ReadonlySet<ScoringPanelId>;
  waiting: ScoringPanelId[];
} {
  return {
    shown: new Set(scoringPanelIds.filter((id) => counts[id] > 0)),
    waiting: scoringPanelIds.filter((id) => id !== "paper" && counts[id] === 0),
  };
}
