export const RELATIVE_STRENGTH_COMPANIES = 100;

// Quoted from docs/adr/0103, "What it has shown": tables A and B at 21 sessions, all years, and
// the two years of table C in which the weakest third rose the most.
export const relativeStrengthRecord = {
  fromYear: 1999,
  toYear: 2026,
  strongestEdgePoints: "0,37",
  weakestEdgePoints: "0,47",
  strongestBeatShare: "51%",
  weakestBeatShare: "47%",
  failureYears: [2009, 2016],
  recentYear: 2017,
} as const;
