import { describe, expect, it } from "vitest";

import { radarPanelNotes } from "./radar-tab";
import type { TodaySuggestionsResult } from "./today-suggestions";

const session = "2026-10-20";
const open: TodaySuggestionsResult = {
  kind: "open",
  session,
  overdueSessions: 1,
  suggestions: [],
};
const none = (
  status: Extract<TodaySuggestionsResult, { kind: "none" }>["status"],
): TodaySuggestionsResult => ({ kind: "none", status });

describe("radarPanelNotes", () => {
  it("leaves the overdue closes to the suggestions panel when it has suggestions", () => {
    expect(radarPanelNotes(open, 1, 2)).toEqual({ showPending: true, showOverdue: false });
  });

  it("repeats neither the pending assets nor the lateness the status says", () => {
    expect(
      radarPanelNotes(none({ kind: "found_unpriced", session, count: 1, pending: 2 }), 0, 2),
    ).toEqual({ showPending: false, showOverdue: false });
    expect(radarPanelNotes(none({ kind: "late", session, overdueSessions: 2 }), 2, 1)).toEqual({
      showPending: true,
      showOverdue: false,
    });
  });

  it("warns about old rows when the status speaks of a later close instead", () => {
    expect(radarPanelNotes(none({ kind: "not_checked", session, reason: "unread" }), 1, 0)).toEqual(
      { showPending: false, showOverdue: true },
    );
  });
});
