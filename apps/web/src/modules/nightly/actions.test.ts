import type { MockInstance } from "vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const isOwnerMock = vi.hoisted(() => vi.fn());
const recordAccessMock = vi.hoisted(() => vi.fn());
const runNightlyJobMock = vi.hoisted(() => vi.fn());

vi.mock("@/db/client", () => ({ getDb: vi.fn(() => ({})) }));
vi.mock("@/modules/auth", () => ({ isOwner: isOwnerMock }));
vi.mock("@/modules/audit", () => ({ recordAccess: recordAccessMock }));
vi.mock("./recorded-run", () => ({ runNightlyJobRecorded: runNightlyJobMock }));

describe("triggerNightlyJobAction", () => {
  let consoleErrorSpy: MockInstance;

  beforeEach(() => {
    isOwnerMock.mockReset();
    recordAccessMock.mockReset().mockResolvedValue(undefined);
    runNightlyJobMock.mockReset();
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    runNightlyJobMock.mockResolvedValue({
      ok: true,
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
      evaluation: { signalsWritten: 3, errors: [] },
      scoring: {
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        decisionsScored: 2,
        decisionsSkipped: 0,
        errors: [{ decisionId: "someone-elses-decision", kind: "engine_error:boom" }],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    });
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it("is forbidden for a signed-out caller and never invokes the job", async () => {
    isOwnerMock.mockResolvedValue(false);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({ session: "2026-09-08" });

    expect(result).toEqual({ status: "forbidden" });
    expect(runNightlyJobMock).not.toHaveBeenCalled();
    expect(recordAccessMock).not.toHaveBeenCalled();
  });

  it("is forbidden for a non-owner session and never invokes the job", async () => {
    isOwnerMock.mockResolvedValue(false);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toEqual({ status: "forbidden" });
    expect(runNightlyJobMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid session date even for the owner, without invoking the job", async () => {
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({ session: "not-a-date" });

    expect(result).toEqual({ status: "invalid_input" });
    expect(runNightlyJobMock).not.toHaveBeenCalled();
  });

  it("rejects an unknown field on the input even for the owner", async () => {
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({ session: "2026-09-08", extra: "nope" });

    expect(result).toEqual({ status: "invalid_input" });
    expect(runNightlyJobMock).not.toHaveBeenCalled();
  });

  it("runs the nightly job for the owner, records the access and returns a redacted summary", async () => {
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({ session: "2026-09-08" });

    expect(runNightlyJobMock).toHaveBeenCalledWith({}, "manual", {
      session: "2026-09-08",
      backfillCvmFundamentals: true,
    });
    expect(recordAccessMock).toHaveBeenCalledWith("nightly_triggered");
    expect(result).toEqual({
      status: "ok",
      summary: {
        ok: true,
        session: "2026-09-08",
        sources: [{ source: "cotahist", status: "ok" }],
        signalsWritten: 3,
        decisionsScored: 2,
        analysesScored: 0,
        fundamentals: null,
        relativeStrength: null,
        radar: null,
        chartReadings: null,
        evaluationErrorCount: 0,
        scoringErrorCount: 1,
      },
    });
  });

  it("never leaks another user's decision id or a raw provider error to the summary", async () => {
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(JSON.stringify(result)).not.toContain("someone-elses-decision");
    expect(JSON.stringify(result)).not.toContain("engine_error:boom");
  });

  it("reports a skipped, failed or pending source in the summary", async () => {
    runNightlyJobMock.mockResolvedValue({
      ok: false,
      session: "2026-09-08",
      okSessions: [],
      sources: [
        { source: "cotahist", skipped: false, rowCount: 0, error: "boom" },
        { source: "sgs", skipped: true, rowCount: 0 },
        { source: "instruments", skipped: false, rowCount: 0, pending: true },
      ],
      evaluation: null,
      scoring: {
        asOfSession: "",
        usersScored: 0,
        usersSkipped: 0,
        decisionsScored: 0,
        decisionsSkipped: 0,
        errors: [],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toMatchObject({
      status: "ok",
      summary: {
        ok: false,
        sources: [
          { source: "cotahist", status: "failed" },
          { source: "sgs", status: "skipped" },
          { source: "instruments", status: "pending" },
        ],
        signalsWritten: null,
        evaluationErrorCount: 0,
        scoringErrorCount: 0,
      },
    });
  });

  it("logs the full outcome server-side when the run is not ok, without ever returning it", async () => {
    runNightlyJobMock.mockResolvedValue({
      ok: false,
      session: "2026-09-08",
      okSessions: [],
      sources: [{ source: "cotahist", skipped: false, rowCount: 0, error: "boom" }],
      evaluation: null,
      scoring: {
        asOfSession: "",
        usersScored: 0,
        usersSkipped: 0,
        decisionsScored: 0,
        decisionsSkipped: 0,
        errors: [],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    const [, loggedOutcome] = consoleErrorSpy.mock.calls[0] as [string, { sources: unknown[] }];
    expect(loggedOutcome.sources).toEqual([
      { source: "cotahist", skipped: false, rowCount: 0, error: "boom" },
    ]);
    expect(JSON.stringify(result)).not.toContain("boom");
  });

  it("logs the full outcome server-side when evaluation or scoring reports errors on an otherwise ok run", async () => {
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it("never logs when the run is ok and evaluation and scoring report no errors", async () => {
    runNightlyJobMock.mockResolvedValue({
      ok: true,
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
      evaluation: { signalsWritten: 3, errors: [] },
      scoring: {
        asOfSession: "2026-09-08",
        usersScored: 1,
        usersSkipped: 0,
        decisionsScored: 2,
        decisionsSkipped: 0,
        errors: [],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    await triggerNightlyJobAction({});

    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("counts analysis scoring in the summary and logs a skipped analysis server-side", async () => {
    runNightlyJobMock.mockResolvedValue({
      ok: true,
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
      evaluation: { signalsWritten: 3, errors: [] },
      scoring: {
        asOfSession: "2026-09-08",
        usersScored: 1,
        usersSkipped: 0,
        decisionsScored: 2,
        decisionsSkipped: 0,
        errors: [],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "2026-09-08",
        usersScored: 1,
        usersSkipped: 0,
        analysesScored: 4,
        analysesSkipped: 1,
        errors: [{ requestId: "someone-elses-request", kind: "engine_error:invalid_input" }],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toMatchObject({
      status: "ok",
      summary: { analysesScored: 4, scoringErrorCount: 1 },
    });
    expect(JSON.stringify(result)).not.toContain("someone-elses-request");
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it("logs the full outcome server-side when a retention purge fails on an otherwise clean run", async () => {
    runNightlyJobMock.mockResolvedValue({
      ok: true,
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
      evaluation: { signalsWritten: 3, errors: [] },
      scoring: {
        asOfSession: "2026-09-08",
        usersScored: 1,
        usersSkipped: 0,
        decisionsScored: 2,
        decisionsSkipped: 0,
        errors: [],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: false },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("logs the full outcome server-side when the nightly_runs purge fails on an otherwise clean run", async () => {
    runNightlyJobMock.mockResolvedValue({
      ok: true,
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
      evaluation: { signalsWritten: 3, errors: [] },
      scoring: {
        asOfSession: "2026-09-08",
        usersScored: 1,
        usersSkipped: 0,
        decisionsScored: 2,
        decisionsSkipped: 0,
        errors: [],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: false },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("logs the full outcome server-side when the in-run deadline deferred or skipped work on an otherwise clean run", async () => {
    runNightlyJobMock.mockResolvedValue({
      ok: true,
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
      evaluation: { signalsWritten: 3, errors: [], strategiesDeferred: 2, usersSkipped: 0 },
      scoring: {
        asOfSession: "2026-09-08",
        usersScored: 1,
        usersSkipped: 0,
        decisionsScored: 2,
        decisionsSkipped: 0,
        errors: [],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  function cleanRunWithIvIndex(ivIndex: Record<string, unknown>): Record<string, unknown> {
    return {
      ok: true,
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      sources: [
        { source: "cotahist", skipped: false, rowCount: 10 },
        { source: "iv_index", skipped: false, rowCount: 5, ...ivIndex },
      ],
      evaluation: { signalsWritten: 3, errors: [], strategiesDeferred: 0, usersSkipped: 0 },
      scoring: {
        asOfSession: "2026-09-08",
        usersScored: 1,
        usersSkipped: 0,
        decisionsScored: 2,
        decisionsSkipped: 0,
        errors: [],
      },
      fundamentals: null,
      relativeStrength: null,
      radar: null,
      chartReadings: null,
      analysisScoring: {
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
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
        newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
      accessLogPurge: { ok: true, deleted: 0 },
      unverifiedAccountPurge: { ok: true, deleted: 0 },
      sessionPurge: { ok: true, deleted: 0 },
      nightlyRunPurge: { ok: true, deleted: 0 },
    };
  }

  it("logs the full outcome server-side when iv_index failed, although its error never flips ok (#264)", async () => {
    runNightlyJobMock.mockResolvedValue(
      cleanRunWithIvIndex({ error: "23505", newestSessionComputed: true }),
    );
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("logs the full outcome server-side when the evaluated session was left without its IV index (#264)", async () => {
    runNightlyJobMock.mockResolvedValue(
      cleanRunWithIvIndex({ pending: true, newestSessionComputed: false }),
    );
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it("never logs a backfill that is only deferring older sessions while the evaluated session has its IV index (#264)", async () => {
    runNightlyJobMock.mockResolvedValue(
      cleanRunWithIvIndex({ pending: true, deferred: 40, newestSessionComputed: true }),
    );
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    await triggerNightlyJobAction({});

    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("never logs instruments only leaving older sessions for a later run (#473)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sources: [
        ...(run.sources as unknown[]),
        { source: "instruments", skipped: false, rowCount: 8, pending: true, deferred: 12 },
      ],
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("logs the full outcome server-side when a stored index level differed from B3's (#462)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sources: [
        ...(run.sources as unknown[]),
        { source: "indexes", skipped: false, rowCount: 2, correctedRows: 1 },
      ],
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it("logs the full outcome server-side when sgs deferred sessions past its start budget (#298)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sources: [
        ...(run.sources as unknown[]),
        { source: "sgs", skipped: false, rowCount: 0, pending: true, deferred: 3 },
      ],
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("logs the full outcome server-side when ptax deferred sessions past its own start budget (#305)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sources: [
        ...(run.sources as unknown[]),
        { source: "ptax", skipped: false, rowCount: 0, pending: true, deferred: 2 },
      ],
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("logs the full outcome server-side when indexes deferred sessions past its own start budget (#307)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sources: [
        ...(run.sources as unknown[]),
        { source: "indexes", skipped: false, rowCount: 0, pending: true, deferred: 1 },
      ],
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("logs the full outcome server-side when sgs deferred sessions past its start budget (#298)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sources: [
        ...(run.sources as unknown[]),
        { source: "sgs", skipped: false, rowCount: 0, pending: true, deferred: 3 },
      ],
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("does not log a run whose only leftover is a deferred CVM filings read (#309)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sources: [
        ...(run.sources as unknown[]),
        { source: "cvm_filings", skipped: false, rowCount: 0, pending: true, deferred: 1 },
      ],
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("does not log a run whose only leftover is a deferred CVM statements read (#408)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sources: [
        ...(run.sources as unknown[]),
        { source: "cvm_fundamentals", skipped: false, rowCount: 0, pending: true, deferred: 1 },
      ],
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("logs the full outcome server-side when a sentiment step failed (#310)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sentiment: {
        ...(run.sentiment as Record<string, unknown>),
        newsTone: { status: "failed", refreshed: 0, failed: 0, deferred: 0 },
      },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ status: "ok", summary: { ok: true } });
  });

  it("does not log a run whose sentiment was only rate limited or out of time (#310)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      sentiment: {
        labels: {
          status: "ran",
          labelled: 0,
          rejected: 0,
          unreadable: 0,
          retryLater: 2,
          deferred: 9,
        },
        newsTone: { status: "rate_limited", refreshed: 0, failed: 0, deferred: 4 },
        provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
      },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    await triggerNightlyJobAction({});

    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("summarizes the radar as read so far for the session, not only by this run (#308)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      radar: {
        session: "2026-09-08",
        status: "pending",
        universe: 40,
        readThisRun: 10,
        pending: 10,
        matches: 7,
        errors: 0,
      },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toMatchObject({
      status: "ok",
      summary: { radar: { read: 30, universe: 40, matches: 7 } },
    });
  });

  it("summarizes the chart readings and logs a failed outcome server-side (#454)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      chartReadings: {
        session: "2026-09-08",
        status: "failed",
        universe: 100,
        readThisRun: 105,
        pending: 0,
        outcomes: "failed",
        errors: 1,
      },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toMatchObject({
      status: "ok",
      summary: { chartReadings: { readThisRun: 105, pending: 0, outcomes: "failed" } },
    });
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it("summarizes the relative strength step and logs a failed one server-side (#491)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      relativeStrength: {
        session: "2026-09-08",
        status: "failed",
        compared: 0,
        ranked: 0,
        error: "unexpected",
      },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toMatchObject({
      status: "ok",
      summary: { relativeStrength: { status: "failed", compared: 0, ranked: 0 } },
    });
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it("summarizes the fundamentals snapshot and logs a failed one server-side (#409)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      fundamentals: {
        session: "2026-09-08",
        status: "failed",
        companies: 0,
        computed: 0,
        error: "invalid_input",
      },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toMatchObject({
      status: "ok",
      summary: { fundamentals: { status: "failed", companies: 0, computed: 0 } },
    });
    expect(JSON.stringify(result)).not.toContain("invalid_input");
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });

  it("does not log a fundamentals snapshot kept because a newer one is stored (#409)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      fundamentals: {
        session: "2026-09-08",
        status: "superseded",
        companies: 0,
        computed: 0,
        error: null,
      },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toMatchObject({
      status: "ok",
      summary: { fundamentals: { status: "superseded" } },
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("does not log a fundamentals snapshot the deadline left unstarted (#409)", async () => {
    const run = cleanRunWithIvIndex({ newestSessionComputed: true });
    runNightlyJobMock.mockResolvedValue({
      ...run,
      fundamentals: {
        session: "2026-09-08",
        status: "deadline",
        companies: 0,
        computed: 0,
        error: null,
      },
    });
    isOwnerMock.mockResolvedValue(true);
    const { triggerNightlyJobAction } = await import("./actions");

    const result = await triggerNightlyJobAction({});

    expect(result).toMatchObject({
      status: "ok",
      summary: { fundamentals: { status: "deadline" } },
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("rejects a second call while a run is already in progress", async () => {
    isOwnerMock.mockResolvedValue(true);
    let resolveJob: (() => void) | undefined;
    runNightlyJobMock.mockReturnValue(
      new Promise((resolve) => {
        resolveJob = () => {
          resolve({
            ok: true,
            session: "2026-09-08",
            okSessions: ["2026-09-08"],
            sources: [],
            evaluation: null,
            scoring: {
              asOfSession: "2026-09-08",
              usersScored: 0,
              usersSkipped: 0,
              decisionsScored: 0,
              decisionsSkipped: 0,
              errors: [],
            },
            fundamentals: null,
            relativeStrength: null,
            radar: null,
            chartReadings: null,
            analysisScoring: {
              asOfSession: "2026-09-08",
              usersScored: 0,
              usersSkipped: 0,
              analysesScored: 0,
              analysesSkipped: 0,
              errors: [],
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
              newsTone: { status: "ran", refreshed: 1, failed: 0, deferred: 0 },
              provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
            },
            accessLogPurge: { ok: true, deleted: 0 },
            unverifiedAccountPurge: { ok: true, deleted: 0 },
            sessionPurge: { ok: true, deleted: 0 },
            nightlyRunPurge: { ok: true, deleted: 0 },
          });
        };
      }),
    );
    const { triggerNightlyJobAction } = await import("./actions");

    const firstCall = triggerNightlyJobAction({});
    await vi.waitFor(() => {
      expect(runNightlyJobMock).toHaveBeenCalledTimes(1);
    });

    const secondResult = await triggerNightlyJobAction({});
    expect(secondResult).toEqual({ status: "busy" });

    resolveJob?.();
    const firstResult = await firstCall;
    expect(firstResult.status).toBe("ok");

    const thirdResult = await triggerNightlyJobAction({});
    expect(thirdResult.status).toBe("ok");
  });

  it("releases the busy flag when the job rejects, so the next call is not stuck busy", async () => {
    isOwnerMock.mockResolvedValue(true);
    runNightlyJobMock.mockRejectedValueOnce(new Error("boom"));
    const { triggerNightlyJobAction } = await import("./actions");

    await expect(triggerNightlyJobAction({})).rejects.toThrow("boom");

    const secondResult = await triggerNightlyJobAction({});
    expect(secondResult.status).not.toBe("busy");
  });
});
