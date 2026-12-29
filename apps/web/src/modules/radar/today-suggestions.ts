import type { SessionDate } from "@fetha/contracts";

import type { RadarStatus } from "./radar-status";
import type { SuggestionView } from "./suggestion-view";

export interface OpenSuggestions {
  kind: "open";
  session: SessionDate;
  overdueSessions: number;
  suggestions: SuggestionView[];
}

export type TodaySuggestionsResult = OpenSuggestions | { kind: "none"; status: RadarStatus };

// docs/adr/0073: the newest read session's suggestions, ordered like the radar's rows (by how
// many option series traded at the close, never by a score), with how many later closes the
// radar is overdue on so the panel can say how old they are.
export function todaySuggestions(
  session: SessionDate,
  overdueSessions: number,
  views: readonly SuggestionView[],
): OpenSuggestions | null {
  if (views.length === 0) return null;
  return {
    kind: "open",
    session,
    overdueSessions,
    suggestions: [...views].sort(
      (a, b) =>
        (b.reading?.options.tradedSeries ?? 0) - (a.reading?.options.tradedSeries ?? 0) ||
        a.underlying.localeCompare(b.underlying) ||
        a.recipeId.localeCompare(b.recipeId),
    ),
  };
}
