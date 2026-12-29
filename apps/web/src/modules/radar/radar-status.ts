import type { SessionDate } from "@fetha/contracts";

import type { RadarChecks } from "./match";

export interface RadarStatusRow {
  read: boolean;
  matched: boolean;
  checks: RadarChecks | null;
}

export interface RadarStatusInput {
  read: { session: SessionDate; rows: readonly RadarStatusRow[] } | null;
  newestSeeded: SessionDate | null;
  newestClose: SessionDate | null;
  // Closes left unread past the grace period, counted after the newest read session and after the
  // newest seeded one; 0 when that session does not exist.
  overdueSessions: number;
  overdueAfterSeeded: number;
}

export type RadarStatus =
  | { kind: "not_run"; newestClose: SessionDate | null }
  | { kind: "not_checked"; session: SessionDate; reason: "unread" }
  | { kind: "not_checked"; session: SessionDate; reason: "no_data"; pending: number }
  | { kind: "late"; session: SessionDate | null; overdueSessions: number }
  | {
      kind: "nothing_found";
      session: SessionDate;
      checked: number;
      notEvaluable: number;
      pending: number;
    }
  | { kind: "found_unpriced"; session: SessionDate; count: number; pending: number };

// Why there is no suggestion to show (docs/adr/0107). The order of the rules is the decision.
export function radarStatus({
  read,
  newestSeeded,
  newestClose,
  overdueSessions,
  overdueAfterSeeded,
}: RadarStatusInput): RadarStatus {
  if (!read) {
    if (!newestSeeded) return { kind: "not_run", newestClose };
    // A later close being overdue makes the seeded one overdue too, so it counts.
    return overdueAfterSeeded > 0
      ? { kind: "late", session: null, overdueSessions: overdueAfterSeeded + 1 }
      : { kind: "not_checked", session: newestSeeded, reason: "unread" };
  }
  const { session, rows } = read;
  if (overdueSessions > 0) {
    return newestSeeded && newestSeeded > session && overdueAfterSeeded === 0
      ? { kind: "not_checked", session: newestSeeded, reason: "unread" }
      : { kind: "late", session, overdueSessions };
  }

  const readRows = rows.filter((row) => row.read);
  const pending = rows.length - readRows.length;
  const known = readRows.flatMap((row) => row.checks ?? []);
  const checked = known.reduce((sum, checks) => sum + checks.checked, 0);
  if (known.length > 0 && checked === 0 && !readRows.some((row) => row.matched)) {
    return { kind: "not_checked", session, reason: "no_data", pending };
  }
  const held = readRows.filter((row) => row.matched || (row.checks?.unpriced.length ?? 0) > 0);
  if (held.length > 0) {
    return { kind: "found_unpriced", session, count: held.length, pending };
  }
  return {
    kind: "nothing_found",
    session,
    checked,
    notEvaluable: known.reduce((sum, checks) => sum + checks.notEvaluable.length, 0),
    pending,
  };
}
