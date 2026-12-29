import type { TodaySuggestionsResult } from "./today-suggestions";

// The suggestions panel shares the radar tab and already says the status, and the overdue closes
// when it has suggestions or a "late" status (docs/adr/0107): the radar panel adds only what is
// left unsaid.
export function radarPanelNotes(
  today: TodaySuggestionsResult,
  overdueSessions: number,
  pending: number,
): { showPending: boolean; showOverdue: boolean } {
  if (today.kind === "open") return { showPending: pending > 0, showOverdue: false };
  return {
    showPending: pending > 0 && !("pending" in today.status),
    showOverdue: overdueSessions > 0 && today.status.kind !== "late",
  };
}
