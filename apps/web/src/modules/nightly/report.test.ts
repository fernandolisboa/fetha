import { describe, expect, it } from "vitest";

import {
  buildNightlyRunReport,
  buildThrownNightlyRunReport,
  nightlyRunReportSchema,
  sourceRunStatus,
} from "./report";
import type { NightlyJobOutcome } from "./run-nightly-job";

function baseOutcome(): NightlyJobOutcome {
  return {
    ok: true,
    session: "2026-09-08",
    okSessions: ["2026-09-08"],
    sources: [
      { source: "cotahist", skipped: false, rowCount: 10 },
      { source: "sgs", skipped: true, rowCount: 0 },
    ],
    evaluation: {
      sessions: ["2026-09-08"],
      usersEvaluated: 1,
      usersSkipped: 0,
      usersAlreadyCaughtUp: 0,
      strategiesDeferred: 0,
      signalsWritten: 3,
      evaluationsWritten: 5,
      errors: ["someone-elses-strategy-id: engine_error boom"],
    },
    scoring: {
      asOfSession: "2026-09-08",
      usersScored: 1,
      usersSkipped: 0,
      decisionsScored: 2,
      decisionsSkipped: 0,
      errors: [{ decisionId: "someone-elses-decision-id", kind: "engine_error:boom" }],
    },
    fundamentals: null,
    relativeStrength: null,
    radar: null,
    chartReadings: null,
    suggestionScoring: { asOfSession: "2026-09-08", scored: 1, skipped: 2, errors: 1 },
    researchScoring: { asOfSession: "2026-09-08", scored: 4, skipped: 0, errors: 2 },
    planSignalScoring: {
      usersEvaluated: 1,
      usersSkipped: 0,
      signalsWritten: 2,
      signalsCleared: 1,
      errors: 0,
    },
    rebalances: {
      portfoliosEvaluated: 3,
      portfoliosSkipped: 1,
      proposalsWritten: 1,
      empty: 1,
      errors: 1,
    },
    analysisScoring: {
      asOfSession: "2026-09-08",
      usersScored: 0,
      usersSkipped: 0,
      analysesScored: 0,
      analysesSkipped: 0,
      errors: [{ requestId: "someone-elses-request-id", kind: "engine_error:boom" }],
    },
    sentiment: {
      labels: {
        status: "ran",
        labelled: 2,
        rejected: 0,
        unreadable: 0,
        retryLater: 0,
        deferred: 0,
      },
      provider: {
        status: "off",
        refreshed: 0,
        articles: 0,
        failed: 0,
        deferred: 0,
        reasons: {},
      },
    },
    accessLogPurge: { ok: true, deleted: 4 },
    unverifiedAccountPurge: { ok: true, deleted: 0 },
    sessionPurge: { ok: true, deleted: 1 },
    nightlyRunPurge: { ok: true, deleted: 0 },
  };
}

describe("sourceRunStatus", () => {
  it("is failed when the source carries an error, regardless of skipped", () => {
    expect(sourceRunStatus({ skipped: false, error: "boom" })).toBe("failed");
    expect(sourceRunStatus({ skipped: true, error: "boom" })).toBe("failed");
  });

  it("is skipped when there is no error but the source was skipped", () => {
    expect(sourceRunStatus({ skipped: true })).toBe("skipped");
  });

  it("is ok when there is no error and the source was not skipped", () => {
    expect(sourceRunStatus({ skipped: false })).toBe("ok");
  });

  it("is pending when the provider has not published the session yet, unless it also failed", () => {
    expect(sourceRunStatus({ skipped: false, pending: true })).toBe("pending");
    expect(sourceRunStatus({ skipped: false, pending: true, error: "boom" })).toBe("failed");
  });
});

describe("buildNightlyRunReport", () => {
  it("keeps session, okSessions, per-source status/counts and every purge outcome", () => {
    const report = buildNightlyRunReport(baseOutcome());

    expect(report).toMatchObject({
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      sources: [
        { source: "cotahist", status: "ok", rowCount: 10 },
        { source: "sgs", status: "skipped", rowCount: 0 },
      ],
      accessLogPurge: { ok: true, deleted: 4 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 1 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    });
  });

  it("reduces evaluation and scoring to counts, never leaking a decisionId or an engine error string", () => {
    const report = buildNightlyRunReport(baseOutcome());

    expect(report).toMatchObject({
      evaluation: {
        signalsWritten: 3,
        strategiesDeferred: 0,
        usersSkipped: 0,
        errorCount: 1,
      },
      scoring: {
        decisionsScored: 2,
        usersSkipped: 0,
        decisionsSkipped: 0,
        errorCount: 1,
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: { analysesScored: 0, usersSkipped: 0, analysesSkipped: 0, errorCount: 1 },
      suggestionScoring: { scored: 1, skipped: 2, errorCount: 1 },
      researchScoring: { scored: 4, skipped: 0, errorCount: 2 },
      planSignalScoring: {
        usersEvaluated: 1,
        usersSkipped: 0,
        signalsWritten: 2,
        signalsCleared: 1,
        errorCount: 0,
      },
      rebalances: {
        portfoliosEvaluated: 3,
        portfoliosSkipped: 1,
        proposalsWritten: 1,
        empty: 1,
        errorCount: 1,
      },
      sentiment: {
        labels: {
          status: "ran",
          labelled: 2,
          rejected: 0,
          unreadable: 0,
          retryLater: 0,
          deferred: 0,
        },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
    });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("someone-elses-request-id");
    expect(serialized).not.toContain("someone-elses-decision-id");
    expect(serialized).not.toContain("someone-elses-strategy-id");
    expect(serialized).not.toContain("engine_error:boom");
  });

  it("reports evaluation as null when the run skipped it", () => {
    const outcome = baseOutcome();
    outcome.evaluation = null;

    const report = buildNightlyRunReport(outcome);

    expect(report).toMatchObject({ evaluation: null });
  });

  it("keeps a source's own sanitized error string, and skippedRows when present", () => {
    const outcome = baseOutcome();
    outcome.sources = [
      { source: "cotahist", skipped: false, rowCount: 0, error: "23505" },
      { source: "instruments", skipped: false, rowCount: 8, skippedRows: 2 },
    ];

    const report = buildNightlyRunReport(outcome);

    expect(report).toMatchObject({
      sources: [
        { source: "cotahist", status: "failed", rowCount: 0, error: "23505" },
        { source: "instruments", status: "ok", rowCount: 8, skippedRows: 2 },
      ],
    });
  });

  it("keeps how many stored index levels were corrected (#462)", () => {
    const outcome = baseOutcome();
    outcome.sources = [{ source: "indexes", skipped: false, rowCount: 743, correctedRows: 79 }];

    const report = buildNightlyRunReport(outcome);

    expect(report).toMatchObject({
      sources: [{ source: "indexes", status: "ok", rowCount: 743, correctedRows: 79 }],
    });
    expect(nightlyRunReportSchema.safeParse(report).success).toBe(true);
  });

  it("reports a not-yet-published source as pending, not failed", () => {
    const outcome = baseOutcome();
    outcome.sources = [{ source: "sgs", skipped: false, rowCount: 0, pending: true }];

    const report = buildNightlyRunReport(outcome);

    expect(report).toMatchObject({
      sources: [{ source: "sgs", status: "pending", rowCount: 0 }],
    });
    expect(nightlyRunReportSchema.safeParse(report).success).toBe(true);
  });

  it("shows the CVM statements source with its rows and skipped rows (#408)", () => {
    const outcome = baseOutcome();
    outcome.sources = [
      { source: "cvm_fundamentals", skipped: false, rowCount: 2758, skippedRows: 1 },
    ];

    const report = buildNightlyRunReport(outcome);

    expect(report).toMatchObject({
      sources: [{ source: "cvm_fundamentals", status: "ok", rowCount: 2758, skippedRows: 1 }],
    });
    expect(nightlyRunReportSchema.safeParse(report).success).toBe(true);
  });

  it("keeps iv_index's deferred count and whether the evaluated session has its IV index (#264)", () => {
    const outcome = baseOutcome();
    outcome.sources = [
      {
        source: "iv_index",
        skipped: false,
        rowCount: 12,
        pending: true,
        deferred: 40,
        newestSessionComputed: true,
      },
    ];

    const report = buildNightlyRunReport(outcome);

    expect(report).toMatchObject({
      sources: [
        {
          source: "iv_index",
          status: "pending",
          rowCount: 12,
          deferred: 40,
          newestSessionComputed: true,
        },
      ],
    });
    expect(nightlyRunReportSchema.parse(report)).toEqual(report);
  });

  it("produces a report the schema accepts", () => {
    const report = buildNightlyRunReport(baseOutcome());
    expect(nightlyRunReportSchema.safeParse(report).success).toBe(true);
  });
});

describe("buildThrownNightlyRunReport", () => {
  it("reduces a Postgres error to its SQLSTATE plus constraint, never the driver message", () => {
    const error = Object.assign(new Error("duplicate key value violates unique constraint"), {
      cause: { code: "23505", severity: "ERROR", constraint: "nightly_runs_pkey" },
    });

    const report = buildThrownNightlyRunReport(error);

    expect(report).toEqual({ error: "23505 (nightly_runs_pkey)" });
    expect(JSON.stringify(report)).not.toContain("duplicate key value");
  });

  it("keeps a plain error's own message, truncated, when it is not a Postgres error", () => {
    const report = buildThrownNightlyRunReport(new Error("database unreachable"));

    expect(report).toEqual({ error: "database unreachable" });
  });

  it("produces a report the schema accepts", () => {
    const report = buildThrownNightlyRunReport(new Error("boom"));
    expect(nightlyRunReportSchema.safeParse(report).success).toBe(true);
  });
});

describe("buildNightlyRunReport radar step", () => {
  it("keeps the radar scan's counts and status, with errors reduced to a count", () => {
    const report = buildNightlyRunReport({
      ...baseOutcome(),
      radar: {
        session: "2026-09-08",
        status: "pending",
        universe: 40,
        readThisRun: 10,
        pending: 10,
        matches: 7,
        errors: 2,
        unchecked: [{ reason: "missing:iv_rank", recipes: 12, checks: 30 }],
      },
    });

    expect(nightlyRunReportSchema.parse(report)).toMatchObject({
      radar: {
        status: "pending",
        universe: 40,
        readThisRun: 10,
        pending: 10,
        matches: 7,
        errorCount: 2,
        unchecked: [{ reason: "missing:iv_rank", recipes: 12, checks: 30 }],
      },
    });
  });
});

describe("buildNightlyRunReport and reports stored before #517", () => {
  it("keeps the news provider's failure reasons", () => {
    const outcome = baseOutcome();
    outcome.sentiment.provider.reasons = { timeout: 2, http_500: 1 };

    const report = nightlyRunReportSchema.parse(buildNightlyRunReport(outcome));

    expect(report).toMatchObject({
      sentiment: { provider: { reasons: { timeout: 2, http_500: 1 } } },
    });
    expect(report).not.toHaveProperty("sentiment.newsTone");
  });

  it("still reads a report with a news tone and no reasons or unchecked recipes", () => {
    const stored = {
      ...buildNightlyRunReport(baseOutcome()),
      sentiment: {
        labels: {
          status: "ran",
          labelled: 2,
          rejected: 0,
          unreadable: 0,
          retryLater: 0,
          deferred: 0,
        },
        newsTone: { status: "rate_limited", refreshed: 0, failed: 5, deferred: 4 },
        provider: { status: "ran", refreshed: 1, articles: 3, failed: 0, deferred: 0 },
      },
      radar: {
        status: "ok",
        universe: 40,
        readThisRun: 40,
        pending: 0,
        matches: 7,
        errorCount: 0,
      },
    };

    expect(nightlyRunReportSchema.parse(stored)).toEqual(stored);
  });
});

describe("buildNightlyRunReport chart readings step", () => {
  it("keeps the step's counts and statuses, with errors reduced to a count (#454)", () => {
    const report = buildNightlyRunReport({
      ...baseOutcome(),
      chartReadings: {
        session: "2026-09-08",
        status: "pending",
        universe: 100,
        readThisRun: 40,
        pending: 65,
        outcomes: "pending",
        errors: 2,
      },
    });

    expect(nightlyRunReportSchema.parse(report)).toMatchObject({
      chartReadings: {
        status: "pending",
        universe: 100,
        readThisRun: 40,
        pending: 65,
        outcomes: "pending",
        errorCount: 2,
      },
    });
  });
});

describe("buildNightlyRunReport fundamentals step", () => {
  it("keeps the snapshot's status, counts and closed-vocabulary error (#409)", () => {
    const report = buildNightlyRunReport({
      ...baseOutcome(),
      fundamentals: {
        session: "2026-09-08",
        status: "failed",
        companies: 0,
        computed: 0,
        error: "invalid_input",
      },
    });

    expect(nightlyRunReportSchema.parse(report)).toMatchObject({
      fundamentals: { status: "failed", companies: 0, computed: 0, error: "invalid_input" },
    });
  });

  it("records a snapshot kept because a newer one is stored (#409)", () => {
    const report = buildNightlyRunReport({
      ...baseOutcome(),
      fundamentals: {
        session: "2026-09-08",
        status: "superseded",
        companies: 0,
        computed: 0,
        error: null,
      },
    });

    expect(nightlyRunReportSchema.parse(report)).toMatchObject({
      fundamentals: { status: "superseded", error: null },
    });
  });

  it("records an empty reading as a failure with its own error (#409)", () => {
    const report = buildNightlyRunReport({
      ...baseOutcome(),
      fundamentals: {
        session: "2026-09-08",
        status: "failed",
        companies: 0,
        computed: 0,
        error: "empty_universe",
      },
    });

    expect(nightlyRunReportSchema.parse(report)).toMatchObject({
      fundamentals: { status: "failed", error: "empty_universe" },
    });
  });

  it("still parses a run recorded before the step existed", () => {
    const older = Object.fromEntries(
      Object.entries(buildNightlyRunReport(baseOutcome())).filter(
        ([key]) => key !== "fundamentals",
      ),
    );

    expect(nightlyRunReportSchema.safeParse(older).success).toBe(true);
  });
});

describe("buildNightlyRunReport relative strength step", () => {
  it("keeps the step's status, counts and closed-vocabulary error (#491)", () => {
    const report = buildNightlyRunReport({
      ...baseOutcome(),
      relativeStrength: {
        session: "2026-09-08",
        status: "failed",
        compared: 0,
        ranked: 0,
        error: "empty_universe",
      },
    });

    expect(nightlyRunReportSchema.parse(report)).toMatchObject({
      relativeStrength: { status: "failed", compared: 0, ranked: 0, error: "empty_universe" },
    });
  });

  it("still parses a run recorded before the step existed", () => {
    const older = Object.fromEntries(
      Object.entries(buildNightlyRunReport(baseOutcome())).filter(
        ([key]) => key !== "relativeStrength",
      ),
    );

    expect(nightlyRunReportSchema.safeParse(older).success).toBe(true);
  });
});
