import type { TodaySuggestionsResult } from "./today-suggestions";

// The suggestions panel shares the radar tab and already says the status (docs/adr/0108). With no
// suggestion the radar rows come first, so old rows carry their own overdue warning.
export function radarPanelNotes(
  today: TodaySuggestionsResult,
  overdueSessions: number,
  pending: number,
): { showPending: boolean; showOverdue: boolean } {
  if (today.kind === "open") return { showPending: pending > 0, showOverdue: false };
  return {
    showPending: pending > 0 && !("pending" in today.status),
    showOverdue: overdueSessions > 0,
  };
}
