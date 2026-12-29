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
  overdueSessions: number;
}

export type RadarStatus =
  | { kind: "not_run"; newestClose: SessionDate | null }
  | { kind: "not_checked"; session: SessionDate; reason: "unread" | "no_data" }
  | { kind: "late"; session: SessionDate; overdueSessions: number }
  | {
      kind: "nothing_found";
      session: SessionDate;
      checked: number;
      notEvaluable: number;
      pending: number;
    }
  | { kind: "found_unpriced"; session: SessionDate; count: number };

// Why there is no suggestion to show (docs/adr/0107). The order of the rules is the decision.
export function radarStatus({
  read,
  newestSeeded,
  newestClose,
  overdueSessions,
}: RadarStatusInput): RadarStatus {
  if (!read) {
    return newestSeeded
      ? { kind: "not_checked", session: newestSeeded, reason: "unread" }
      : { kind: "not_run", newestClose };
  }
  const { session, rows } = read;
  if (overdueSessions > 0) {
    return newestSeeded && newestSeeded > session
      ? { kind: "not_checked", session: newestSeeded, reason: "unread" }
      : { kind: "late", session, overdueSessions };
  }

  const readRows = rows.filter((row) => row.read);
  const known = readRows.flatMap((row) => row.checks ?? []);
  const checked = known.reduce((sum, checks) => sum + checks.checked, 0);
  if (known.length > 0 && checked === 0 && !readRows.some((row) => row.matched)) {
    return { kind: "not_checked", session, reason: "no_data" };
  }
  const held = readRows.filter((row) => row.matched || (row.checks?.unpriced.length ?? 0) > 0);
  if (held.length > 0) return { kind: "found_unpriced", session, count: held.length };
  return {
    kind: "nothing_found",
    session,
    checked,
    notEvaluable: known.reduce((sum, checks) => sum + checks.notEvaluable.length, 0),
    pending: rows.length - readRows.length,
  };
}
