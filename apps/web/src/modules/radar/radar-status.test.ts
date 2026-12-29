import { describe, expect, it } from "vitest";

import { radarStatus, type RadarStatusInput, type RadarStatusRow } from "./radar-status";

const R = "2026-10-20";
const S = "2026-10-21";

function row(fields: Partial<RadarStatusRow> = {}): RadarStatusRow {
  return {
    read: true,
    matched: false,
    checks: { checked: 3, notEvaluable: [], unpriced: [] },
    ...fields,
  };
}

const nothingChecked = row({ checks: { checked: 0, notEvaluable: ["a", "b"], unpriced: [] } });

function input(fields: Partial<RadarStatusInput> = {}): RadarStatusInput {
  return {
    read: { session: R, rows: [row()] },
    newestSeeded: R,
    newestClose: R,
    overdueSessions: 0,
    overdueAfterSeeded: 0,
    ...fields,
  };
}

describe("radarStatus", () => {
  it("has not run when nothing was ever seeded or read, naming the newest close if any", () => {
    expect(radarStatus(input({ read: null, newestSeeded: null }))).toEqual({
      kind: "not_run",
      newestClose: R,
    });
    expect(radarStatus(input({ read: null, newestSeeded: null, newestClose: null }))).toEqual({
      kind: "not_run",
      newestClose: null,
    });
  });

  it("could not check a seeded session when nothing was ever read", () => {
    expect(radarStatus(input({ read: null, newestSeeded: S }))).toEqual({
      kind: "not_checked",
      session: S,
      reason: "unread",
    });
  });

  it("says unread for a later seeded session once it is overdue", () => {
    expect(radarStatus(input({ newestSeeded: S, overdueSessions: 1 }))).toEqual({
      kind: "not_checked",
      session: S,
      reason: "unread",
    });
  });

  it("is late when closes before the later seeded one are overdue too", () => {
    expect(radarStatus(input({ newestSeeded: S, overdueSessions: 3 }))).toEqual({
      kind: "late",
      session: R,
      overdueSessions: 3,
    });
  });

  it("is late on the read session when closes are overdue after the later seeded one too", () => {
    expect(
      radarStatus(input({ newestSeeded: S, overdueSessions: 3, overdueAfterSeeded: 2 })),
    ).toEqual({ kind: "late", session: R, overdueSessions: 3 });
  });

  it("is late, with no session to name, when nothing was ever read and the seeded one is old", () => {
    expect(radarStatus(input({ read: null, newestSeeded: S, overdueAfterSeeded: 2 }))).toEqual({
      kind: "late",
      session: null,
      overdueSessions: 3,
    });
  });

  it("carries the pending assets when nothing could be checked or nothing could be priced", () => {
    const unread = row({ read: false, checks: null });
    expect(radarStatus(input({ read: { session: R, rows: [nothingChecked, unread] } }))).toEqual({
      kind: "not_checked",
      session: R,
      reason: "no_data",
      pending: 1,
    });
    expect(
      radarStatus(input({ read: { session: R, rows: [row({ matched: true }), unread] } })),
    ).toEqual({ kind: "found_unpriced", session: R, count: 1, pending: 1 });
  });

  it("is late when closes are overdue and none of them was seeded", () => {
    expect(radarStatus(input({ overdueSessions: 2 }))).toEqual({
      kind: "late",
      session: R,
      overdueSessions: 2,
    });
  });

  it("keeps speaking for the read session while a later seeded one is not overdue", () => {
    expect(radarStatus(input({ newestSeeded: S }))).toMatchObject({
      kind: "nothing_found",
      session: R,
    });
  });

  it("puts lateness before what the read session holds", () => {
    expect(
      radarStatus(
        input({
          read: { session: R, rows: [nothingChecked, row({ matched: true })] },
          overdueSessions: 1,
        }),
      ),
    ).toMatchObject({ kind: "late" });
  });

  it("could not check a read session where no recipe was evaluable", () => {
    expect(
      radarStatus(input({ read: { session: R, rows: [nothingChecked, nothingChecked] } })),
    ).toEqual({ kind: "not_checked", session: R, reason: "no_data", pending: 0 });
  });

  it("says an entry was found when a match predates the stored checks and no recipe was checked", () => {
    expect(
      radarStatus(
        input({
          read: { session: R, rows: [nothingChecked, row({ matched: true, checks: null })] },
        }),
      ),
    ).toEqual({ kind: "found_unpriced", session: R, count: 1, pending: 0 });
  });

  it("claims nothing was found only for rows from before the checks were stored", () => {
    expect(radarStatus(input({ read: { session: R, rows: [row({ checks: null })] } }))).toEqual({
      kind: "nothing_found",
      session: R,
      checked: 0,
      notEvaluable: 0,
      pending: 0,
    });
  });

  it("counts the assets whose entry held but could not be set up, each once", () => {
    const unpriced = { checked: 3, notEvaluable: [], unpriced: ["a", "b"] };
    expect(
      radarStatus(
        input({
          read: {
            session: R,
            rows: [
              row({ checks: unpriced }),
              row({ matched: true, checks: unpriced }),
              row({ matched: true, checks: null }),
              row(),
            ],
          },
        }),
      ),
    ).toEqual({ kind: "found_unpriced", session: R, count: 3, pending: 0 });
  });

  it("sums the checks of the read assets and counts the pending ones", () => {
    expect(
      radarStatus(
        input({
          read: {
            session: R,
            rows: [
              row(),
              row({ checks: { checked: 2, notEvaluable: ["x"], unpriced: [] } }),
              row({ checks: null }),
              row({ read: false, checks: null }),
            ],
          },
        }),
      ),
    ).toEqual({ kind: "nothing_found", session: R, checked: 5, notEvaluable: 1, pending: 1 });
  });
});
