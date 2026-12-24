import { beforeEach, describe, expect, it, vi } from "vitest";

const ingestMock = vi.hoisted(() => vi.fn());
const continueIvIndexBackfillMock = vi.hoisted(() => vi.fn());
const evaluateSignalsMock = vi.hoisted(() => vi.fn());
const scoreDueDecisionsMock = vi.hoisted(() => vi.fn());
const scoreDueAnalysesMock = vi.hoisted(() => vi.fn());
const purgeExpiredAccessLogMock = vi.hoisted(() => vi.fn());
const purgeUnverifiedAccountsMock = vi.hoisted(() => vi.fn());
const purgeExpiredSessionsMock = vi.hoisted(() => vi.fn());
const purgeExpiredNightlyRunsMock = vi.hoisted(() => vi.fn());
const runSentimentJobMock = vi.hoisted(() => vi.fn());
const scanRadarMock = vi.hoisted(() => vi.fn());
const readChartsMock = vi.hoisted(() => vi.fn());
const scoreDueSuggestionsMock = vi.hoisted(() => vi.fn());
const scoreDueResearchMock = vi.hoisted(() => vi.fn());
const evaluatePlanSignalsMock = vi.hoisted(() => vi.fn());
const evaluateRebalancesMock = vi.hoisted(() => vi.fn());
const computeFundamentalsSnapshotMock = vi.hoisted(() => vi.fn());
const computeRelativeStrengthMock = vi.hoisted(() => vi.fn());
const readE2EInstrumentsRecordingsDirectoryMock = vi.hoisted(() => vi.fn());
const heldTickersOfAnyUserMock = vi.hoisted(() => vi.fn().mockResolvedValue([]));
const watchedTickersOfAnyUserMock = vi.hoisted(() => vi.fn().mockResolvedValue([]));

vi.mock("@/modules/market-data", () => ({
  ingest: ingestMock,
  continueIvIndexBackfill: continueIvIndexBackfillMock,
}));
vi.mock("@/modules/portfolio", () => ({
  heldTickersOfAnyUser: heldTickersOfAnyUserMock,
  evaluateRebalances: evaluateRebalancesMock,
}));
vi.mock("@/modules/chart-readings", () => ({ readCharts: readChartsMock }));
vi.mock("@/modules/watchlist", () => ({ watchedTickersOfAnyUser: watchedTickersOfAnyUserMock }));
vi.mock("@/modules/strategies", () => ({ evaluateSignalsForSession: evaluateSignalsMock }));
vi.mock("@/modules/decisions", () => ({
  scoreDueDecisions: scoreDueDecisionsMock,
  scoreDueAnalyses: scoreDueAnalysesMock,
  scoreDueResearch: scoreDueResearchMock,
}));
vi.mock("@/modules/sentiment", () => ({ runSentimentJob: runSentimentJobMock }));
vi.mock("@/modules/plans", () => ({ evaluatePlanSignals: evaluatePlanSignalsMock }));
vi.mock("@/modules/fundamentals", () => ({
  computeFundamentalsSnapshot: computeFundamentalsSnapshotMock,
}));
vi.mock("@/modules/relative-strength", () => ({
  computeRelativeStrength: computeRelativeStrengthMock,
}));
vi.mock("@/modules/radar", () => ({
  scanRadar: scanRadarMock,
  scoreDueSuggestions: scoreDueSuggestionsMock,
}));
vi.mock("@/modules/audit", () => ({ purgeExpiredAccessLog: purgeExpiredAccessLogMock }));
vi.mock("@/modules/auth", () => ({
  readE2EInstrumentsRecordingsDirectory: readE2EInstrumentsRecordingsDirectoryMock,
  purgeUnverifiedAccounts: purgeUnverifiedAccountsMock,
  purgeExpiredSessions: purgeExpiredSessionsMock,
}));
vi.mock("./nightly-runs-repository", () => ({
  purgeExpiredNightlyRuns: purgeExpiredNightlyRunsMock,
}));

const fakeDb = {} as never;

const sentimentOutcome = {
  labels: { status: "off", labelled: 0, rejected: 0, unreadable: 0, retryLater: 0, deferred: 0 },
  newsTone: { status: "ran", refreshed: 0, failed: 0, deferred: 0 },
  provider: { status: "off", refreshed: 0, articles: 0, failed: 0, deferred: 0 },
};

describe("runNightlyJob", () => {
  beforeEach(() => {
    readE2EInstrumentsRecordingsDirectoryMock.mockReset().mockReturnValue(undefined);
    continueIvIndexBackfillMock
      .mockReset()
      .mockImplementation((_db: unknown, result: unknown) => Promise.resolve(result));
    ingestMock.mockReset();
    ingestMock.mockResolvedValue({
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      ok: true,
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
    });
    purgeExpiredAccessLogMock.mockReset().mockResolvedValue({ ok: true, deleted: 0 });
    purgeUnverifiedAccountsMock.mockReset().mockResolvedValue({ ok: true, deleted: 0 });
    purgeExpiredSessionsMock.mockReset().mockResolvedValue({ ok: true, deleted: 0 });
    purgeExpiredNightlyRunsMock.mockReset().mockResolvedValue({ ok: true, deleted: 0 });
    runSentimentJobMock.mockReset().mockResolvedValue(sentimentOutcome);
    scanRadarMock.mockReset().mockImplementation((_db: unknown, input: { session: string }) =>
      Promise.resolve({
        session: input.session,
        status: "ok",
        universe: 0,
        readThisRun: 0,
        pending: 0,
        matches: 0,
        errors: 0,
      }),
    );
    readChartsMock.mockReset().mockImplementation((_db: unknown, input: { session: string }) =>
      Promise.resolve({
        session: input.session,
        status: "ok",
        universe: 0,
        readThisRun: 0,
        pending: 0,
        outcomes: "stored",
        errors: 0,
      }),
    );
    computeRelativeStrengthMock.mockReset();
    computeFundamentalsSnapshotMock
      .mockReset()
      .mockImplementation((_db: unknown, input: { session: string }) =>
        Promise.resolve({
          session: input.session,
          status: "ok",
          companies: 3,
          computed: 2,
          error: null,
        }),
      );
    scoreDueSuggestionsMock
      .mockReset()
      .mockImplementation((_db: unknown, asOfSession: string) =>
        Promise.resolve({ asOfSession, scored: 0, skipped: 0, errors: 0 }),
      );
    evaluatePlanSignalsMock.mockReset().mockImplementation(() =>
      Promise.resolve({
        usersEvaluated: 0,
        usersSkipped: 0,
        signalsWritten: 0,
        signalsCleared: 0,
        errors: 0,
      }),
    );
    evaluateRebalancesMock.mockReset().mockImplementation(() =>
      Promise.resolve({
        portfoliosEvaluated: 0,
        portfoliosSkipped: 0,
        proposalsWritten: 0,
        empty: 0,
        errors: 0,
      }),
    );
    scoreDueResearchMock
      .mockReset()
      .mockImplementation((_db: unknown, asOfSession: string) =>
        Promise.resolve({ asOfSession, scored: 0, skipped: 0, errors: 0 }),
      );
    evaluateSignalsMock.mockReset();
    evaluateSignalsMock.mockResolvedValue({
      sessions: ["2026-09-08"],
      usersEvaluated: 0,
      usersSkipped: 0,
      signalsWritten: 0,
      evaluationsWritten: 0,
      errors: [],
    });
    scoreDueDecisionsMock
      .mockReset()
      .mockImplementation((_db: unknown, input: { okSessions: readonly string[] }) =>
        Promise.resolve({
          asOfSession: input.okSessions[0] ?? "",
          usersScored: 0,
          usersSkipped: 0,
          decisionsScored: 0,
          decisionsSkipped: 0,
          errors: [],
        }),
      );
    scoreDueAnalysesMock
      .mockReset()
      .mockImplementation((_db: unknown, input: { okSessions: readonly string[] }) =>
        Promise.resolve({
          asOfSession: input.okSessions[0] ?? "",
          usersScored: 0,
          usersSkipped: 0,
          analysesScored: 0,
          analysesSkipped: 0,
          errors: [],
        }),
      );
  });

  it("runs ingestion with the given session", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb, { session: "2026-09-08" });
    expect(ingestMock).toHaveBeenCalledWith(fakeDb, {
      session: "2026-09-08",
      cashDistributionCandidateTickers: [],
    });
    expect(outcome.ok).toBe(true);
  });

  it("asks ingestion for a CVM statements backfill only when the caller does", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");
    await runNightlyJob(fakeDb, { backfillCvmFundamentals: true });
    expect(ingestMock).toHaveBeenCalledWith(fakeDb, {
      backfillCvmFundamentals: true,
      cashDistributionCandidateTickers: [],
    });
  });

  it("never backfills CVM statements in the e2e suite, which replays recordings", async () => {
    readE2EInstrumentsRecordingsDirectoryMock.mockReturnValue("e2e/fixtures/b3-instruments");
    const { runNightlyJob } = await import("./run-nightly-job");
    await runNightlyJob(fakeDb, { backfillCvmFundamentals: true });
    expect(ingestMock).toHaveBeenCalledWith(fakeDb, {
      instrumentsRecordingsDirectory: "e2e/fixtures/b3-instruments",
      cashDistributionCandidateTickers: [],
    });
  });

  it("runs ingestion with no session when none is given", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");
    await runNightlyJob(fakeDb);
    expect(ingestMock).toHaveBeenCalledWith(fakeDb, { cashDistributionCandidateTickers: [] });
  });

  it("replays the recorded instruments registries when a recordings directory is configured", async () => {
    readE2EInstrumentsRecordingsDirectoryMock.mockReturnValue("e2e/fixtures/b3-instruments");
    const { runNightlyJob } = await import("./run-nightly-job");
    await runNightlyJob(fakeDb, { session: "2026-09-08" });
    expect(ingestMock).toHaveBeenCalledWith(fakeDb, {
      session: "2026-09-08",
      instrumentsRecordingsDirectory: "e2e/fixtures/b3-instruments",
      cashDistributionCandidateTickers: [],
    });
  });

  it("hands ingest() the deduped union of watched and held tickers (docs/adr/0091)", async () => {
    watchedTickersOfAnyUserMock.mockResolvedValueOnce(["PETR4", "HGLG11"]);
    heldTickersOfAnyUserMock.mockResolvedValueOnce(["HGLG11", "ITUB4"]);
    const { runNightlyJob } = await import("./run-nightly-job");
    await runNightlyJob(fakeDb);
    const [, options] = ingestMock.mock.calls[0] as [
      unknown,
      { cashDistributionCandidateTickers: string[] },
    ];
    expect(new Set(options.cashDistributionCandidateTickers)).toEqual(
      new Set(["PETR4", "HGLG11", "ITUB4"]),
    );
  });

  it("degrades the cash distribution universe to empty, instead of failing the run, when gathering it throws", async () => {
    watchedTickersOfAnyUserMock.mockRejectedValueOnce(new Error("watchlist query failed"));
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(outcome.ok).toBe(true);
    const [, options] = ingestMock.mock.calls[0] as [
      unknown,
      { cashDistributionCandidateTickers: string[] },
    ];
    expect(options.cashDistributionCandidateTickers).toEqual([]);
  });

  it("runs every retention purge before ingestion", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");
    const callOrder: string[] = [];
    purgeExpiredAccessLogMock.mockImplementation(() => {
      callOrder.push("accessLogPurge");
      return Promise.resolve({ ok: true, deleted: 0 });
    });
    purgeUnverifiedAccountsMock.mockImplementation(() => {
      callOrder.push("unverifiedAccountPurge");
      return Promise.resolve({ ok: true, deleted: 0 });
    });
    purgeExpiredSessionsMock.mockImplementation(() => {
      callOrder.push("sessionPurge");
      return Promise.resolve({ ok: true, deleted: 0 });
    });
    purgeExpiredNightlyRunsMock.mockImplementation(() => {
      callOrder.push("nightlyRunPurge");
      return Promise.resolve({ ok: true, deleted: 0 });
    });
    ingestMock.mockImplementation(() => {
      callOrder.push("ingest");
      return Promise.resolve({
        session: "2026-09-08",
        okSessions: ["2026-09-08"],
        ok: true,
        sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
      });
    });

    await runNightlyJob(fakeDb);

    expect(callOrder).toEqual([
      "accessLogPurge",
      "unverifiedAccountPurge",
      "sessionPurge",
      "nightlyRunPurge",
      "ingest",
    ]);
  });

  it("runs every retention purge even when ingestion throws (#146)", async () => {
    ingestMock.mockRejectedValue(new Error("database unreachable"));
    const { runNightlyJob } = await import("./run-nightly-job");

    await expect(runNightlyJob(fakeDb)).rejects.toThrow("database unreachable");

    expect(purgeExpiredAccessLogMock).toHaveBeenCalledTimes(1);
    expect(purgeUnverifiedAccountsMock).toHaveBeenCalledTimes(1);
    expect(purgeExpiredSessionsMock).toHaveBeenCalledTimes(1);
    expect(purgeExpiredNightlyRunsMock).toHaveBeenCalledTimes(1);
  });

  it("chains the signal evaluation onto the session ingestion just reported", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(evaluateSignalsMock).toHaveBeenCalledWith(fakeDb, ["2026-09-08"], expect.any(Object));
    expect(outcome.evaluation).toMatchObject({
      sessions: ["2026-09-08"],
      usersEvaluated: 0,
      signalsWritten: 0,
    });
  });

  it("chains scoring onto the session ingestion just reported, after evaluation", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(scoreDueDecisionsMock).toHaveBeenCalledWith(
      fakeDb,
      { okSessions: ["2026-09-08"] },
      expect.any(Object),
    );
    expect(outcome.scoring).toMatchObject({ asOfSession: "2026-09-08", decisionsScored: 0 });
  });

  it("shares one deadline between evaluation and scoring", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");
    await runNightlyJob(fakeDb);
    const evaluationDeadline: number = (
      evaluateSignalsMock.mock.calls[0]?.[2] as { deadlineAt: number }
    ).deadlineAt;
    const scoringDeadline: number = (
      scoreDueDecisionsMock.mock.calls[0]?.[2] as { deadlineAt: number }
    ).deadlineAt;
    expect(scoringDeadline).toBe(evaluationDeadline);
  });

  it("scores analyses after decisions, with the same input and deadline", async () => {
    const order: string[] = [];
    scoreDueDecisionsMock.mockImplementationOnce(() => {
      order.push("decisions");
      return Promise.resolve({
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        decisionsScored: 0,
        decisionsSkipped: 0,
        errors: [],
      });
    });
    scoreDueAnalysesMock.mockImplementationOnce(() => {
      order.push("analyses");
      return Promise.resolve({
        asOfSession: "2026-09-08",
        usersScored: 1,
        usersSkipped: 0,
        analysesScored: 2,
        analysesSkipped: 0,
        errors: [],
      });
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(order).toEqual(["decisions", "analyses"]);
    expect(scoreDueAnalysesMock).toHaveBeenCalledWith(
      fakeDb,
      { okSessions: ["2026-09-08"] },
      scoreDueDecisionsMock.mock.calls[0]?.[2],
    );
    expect(outcome.analysisScoring).toMatchObject({ analysesScored: 2 });
  });

  it("scores Fetha's suggestions after analyses, on the session decisions were scored at", async () => {
    const order: string[] = [];
    scoreDueAnalysesMock.mockImplementationOnce(() => {
      order.push("analyses");
      return Promise.resolve({
        asOfSession: "2026-09-08",
        usersScored: 0,
        usersSkipped: 0,
        analysesScored: 0,
        analysesSkipped: 0,
        errors: [],
      });
    });
    scoreDueSuggestionsMock.mockImplementationOnce((_db: unknown, asOfSession: string) => {
      order.push("suggestions");
      return Promise.resolve({ asOfSession, scored: 3, skipped: 0, errors: 0 });
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(order).toEqual(["analyses", "suggestions"]);
    const [db, asOfSession, options] = scoreDueSuggestionsMock.mock.calls[0] as [
      unknown,
      string,
      { deadlineAt?: unknown },
    ];
    expect(db).toBe(fakeDb);
    expect(asOfSession).toBe("2026-09-08");
    expect(typeof options.deadlineAt).toBe("number");
    expect(outcome.suggestionScoring).toMatchObject({ scored: 3 });
  });

  it("scores the ideas of the users' researches right after suggestions, on the same session and deadline", async () => {
    const order: string[] = [];
    scoreDueSuggestionsMock.mockImplementationOnce((_db: unknown, asOfSession: string) => {
      order.push("suggestions");
      return Promise.resolve({ asOfSession, scored: 0, skipped: 0, errors: 0 });
    });
    scoreDueResearchMock.mockImplementationOnce((_db: unknown, asOfSession: string) => {
      order.push("research");
      return Promise.resolve({ asOfSession, scored: 2, skipped: 1, errors: 0 });
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(order).toEqual(["suggestions", "research"]);
    const [db, asOfSession, options] = scoreDueResearchMock.mock.calls[0] as [
      unknown,
      string,
      { deadlineAt?: unknown },
    ];
    expect(db).toBe(fakeDb);
    expect(asOfSession).toBe("2026-09-08");
    expect(typeof options.deadlineAt).toBe("number");
    expect(outcome.researchScoring).toMatchObject({ scored: 2, skipped: 1 });
  });

  it("evaluates plan signals right after research, on the same session and deadline", async () => {
    const order: string[] = [];
    scoreDueResearchMock.mockImplementationOnce((_db: unknown, asOfSession: string) => {
      order.push("research");
      return Promise.resolve({ asOfSession, scored: 0, skipped: 0, errors: 0 });
    });
    evaluatePlanSignalsMock.mockImplementationOnce(() => {
      order.push("planSignals");
      return Promise.resolve({
        usersEvaluated: 1,
        usersSkipped: 0,
        signalsWritten: 2,
        signalsCleared: 0,
        errors: 0,
      });
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(order).toEqual(["research", "planSignals"]);
    const [db, asOfSession, options] = evaluatePlanSignalsMock.mock.calls[0] as [
      unknown,
      string,
      { deadlineAt?: unknown },
    ];
    expect(db).toBe(fakeDb);
    expect(asOfSession).toBe("2026-09-08");
    expect(typeof options.deadlineAt).toBe("number");
    expect(outcome.planSignalScoring).toMatchObject({ usersEvaluated: 1, signalsWritten: 2 });
  });

  it("evaluates rebalances right after plan signals, on the same session and deadline", async () => {
    const order: string[] = [];
    evaluatePlanSignalsMock.mockImplementationOnce(() => {
      order.push("planSignals");
      return Promise.resolve({
        usersEvaluated: 0,
        usersSkipped: 0,
        signalsWritten: 0,
        signalsCleared: 0,
        errors: 0,
      });
    });
    evaluateRebalancesMock.mockImplementationOnce(() => {
      order.push("rebalances");
      return Promise.resolve({
        portfoliosEvaluated: 2,
        portfoliosSkipped: 0,
        proposalsWritten: 1,
        empty: 1,
        errors: 0,
      });
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(order).toEqual(["planSignals", "rebalances"]);
    const [db, asOfSession, options] = evaluateRebalancesMock.mock.calls[0] as [
      unknown,
      string,
      { deadlineAt?: unknown },
    ];
    expect(db).toBe(fakeDb);
    expect(asOfSession).toBe("2026-09-08");
    expect(typeof options.deadlineAt).toBe("number");
    expect(outcome.rebalances).toMatchObject({ portfoliosEvaluated: 2, proposalsWritten: 1 });
  });

  it("passes an empty okSessions to scoring when this run drains nothing new, letting it resolve its own fallback", async () => {
    ingestMock.mockResolvedValue({ session: null, okSessions: [], ok: true, sources: [] });
    const { runNightlyJob } = await import("./run-nightly-job");
    await runNightlyJob(fakeDb);
    expect(scoreDueDecisionsMock).toHaveBeenCalledWith(
      fakeDb,
      { okSessions: [] },
      expect.any(Object),
    );
  });

  it("skips the signal evaluation when ingestion reports no session", async () => {
    ingestMock.mockResolvedValue({ session: null, okSessions: [], ok: true, sources: [] });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(evaluateSignalsMock).not.toHaveBeenCalled();
    expect(outcome.evaluation).toBeNull();
  });

  it("reports ok:false when a source failed", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-08",
      okSessions: [],
      ok: false,
      sources: [{ source: "cotahist", skipped: false, rowCount: 0, error: "boom" }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(outcome.ok).toBe(false);
  });

  it("still evaluates the sessions cotahist drained when a different source failed", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      ok: false,
      sources: [
        { source: "cotahist", skipped: false, rowCount: 10 },
        { source: "sgs", skipped: false, rowCount: 0, error: "boom" },
      ],
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(evaluateSignalsMock).toHaveBeenCalledWith(fakeDb, ["2026-09-08"], expect.any(Object));
    expect(outcome.evaluation).toMatchObject({ sessions: ["2026-09-08"] });
  });

  it("skips the signal evaluation when cotahist itself failed, even if okSessions reports one, and scoring gets an empty okSessions", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-08",
      okSessions: ["2026-09-08"],
      ok: false,
      sources: [{ source: "cotahist", skipped: false, rowCount: 0, error: "boom" }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(evaluateSignalsMock).not.toHaveBeenCalled();
    expect(scoreDueDecisionsMock).toHaveBeenCalledWith(
      fakeDb,
      { okSessions: [] },
      expect.any(Object),
    );
    expect(outcome.evaluation).toBeNull();
  });

  it("never fails the run when scoring itself errors", async () => {
    scoreDueDecisionsMock.mockResolvedValue({
      asOfSession: "2026-09-08",
      usersScored: 0,
      usersSkipped: 0,
      decisionsScored: 0,
      decisionsSkipped: 1,
      errors: [{ decisionId: "decision-1", kind: "engine_error:unresolvable_view" }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(outcome.ok).toBe(true);
    expect(outcome.scoring).toMatchObject({
      errors: [{ decisionId: "decision-1", kind: "engine_error:unresolvable_view" }],
    });
  });

  it("reports every purge outcome alongside the run", async () => {
    purgeExpiredAccessLogMock.mockResolvedValue({ ok: true, deleted: 3 });
    purgeUnverifiedAccountsMock.mockResolvedValue({ ok: true, deleted: 2 });
    purgeExpiredSessionsMock.mockResolvedValue({ ok: true, deleted: 1 });
    purgeExpiredNightlyRunsMock.mockResolvedValue({ ok: true, deleted: 4 });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(outcome.accessLogPurge).toEqual({ ok: true, deleted: 3 });
    expect(outcome.unverifiedAccountPurge).toEqual({ ok: true, deleted: 2 });
    expect(outcome.sessionPurge).toEqual({ ok: true, deleted: 1 });
    expect(outcome.nightlyRunPurge).toEqual({ ok: true, deleted: 4 });
  });

  it("reports a failed purge alongside an otherwise successful run", async () => {
    purgeExpiredAccessLogMock.mockResolvedValue({ ok: false });
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);
    expect(outcome.ok).toBe(true);
    expect(outcome.accessLogPurge).toEqual({ ok: false });
  });

  it("runs sentiment last, under the same deadline, and reports its outcome", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");
    const outcome = await runNightlyJob(fakeDb);

    const evaluationDeadline: number = (
      evaluateSignalsMock.mock.calls[0]?.[2] as { deadlineAt: number }
    ).deadlineAt;
    expect(runSentimentJobMock).toHaveBeenCalledWith(fakeDb, { deadlineAt: evaluationDeadline });
    const sentimentOrder = runSentimentJobMock.mock.invocationCallOrder[0] ?? 0;
    expect(sentimentOrder).toBeGreaterThan(scoreDueAnalysesMock.mock.invocationCallOrder[0] ?? 0);
    expect(sentimentOrder).toBeGreaterThan(scanRadarMock.mock.invocationCallOrder[0] ?? 0);
    expect(outcome.sentiment).toEqual(sentimentOutcome);
  });

  it("continues the IV index backfill after sentiment, under the job's deadline, and returns its outcome (#500)", async () => {
    const firstPass = {
      session: "2026-09-09",
      okSessions: ["2026-09-09"],
      ok: true,
      sources: [
        { source: "cotahist", skipped: false, rowCount: 10 },
        {
          source: "iv_index",
          skipped: false,
          rowCount: 1,
          pending: true,
          deferred: 70,
          newestSessionComputed: false,
        },
      ],
    };
    const continued = {
      ...firstPass,
      sources: [
        firstPass.sources[0],
        { source: "iv_index", skipped: false, rowCount: 400, newestSessionComputed: false },
      ],
    };
    ingestMock.mockResolvedValue(firstPass);
    continueIvIndexBackfillMock.mockResolvedValue(continued);
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    const { deadlineAt } = runSentimentJobMock.mock.calls[0]?.[1] as { deadlineAt: number };
    expect(continueIvIndexBackfillMock).toHaveBeenCalledWith(fakeDb, firstPass, { deadlineAt });
    expect(continueIvIndexBackfillMock.mock.invocationCallOrder[0] ?? 0).toBeGreaterThan(
      runSentimentJobMock.mock.invocationCallOrder[0] ?? 0,
    );
    expect(outcome.sources).toEqual(continued.sources);
    expect(scanRadarMock).toHaveBeenCalledWith(
      fakeDb,
      expect.objectContaining({ ivIndexComputed: false }),
    );
  });

  it("does not continue the IV index backfill on a single-session run (#500)", async () => {
    const { runNightlyJob } = await import("./run-nightly-job");

    await runNightlyJob(fakeDb, { session: "2026-09-08" });

    expect(continueIvIndexBackfillMock).not.toHaveBeenCalled();
  });

  it("scans the radar on the newest session, telling it whether tonight's IV index is in", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-09",
      okSessions: ["2026-09-08", "2026-09-09"],
      ok: true,
      sources: [
        { source: "cotahist", skipped: false, rowCount: 10 },
        { source: "iv_index", skipped: false, rowCount: 3, newestSessionComputed: true },
      ],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    expect(scanRadarMock).toHaveBeenCalledWith(
      fakeDb,
      expect.objectContaining({ session: "2026-09-09", ivIndexComputed: true }),
    );
    expect(outcome.radar).toMatchObject({ session: "2026-09-09", status: "ok" });
  });

  it("tells the radar the IV index is not in when the newest session's run is missing", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-09",
      okSessions: ["2026-09-09"],
      ok: true,
      sources: [
        { source: "cotahist", skipped: false, rowCount: 10 },
        {
          source: "iv_index",
          skipped: false,
          rowCount: 0,
          pending: true,
          newestSessionComputed: false,
        },
      ],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    await runNightlyJob(fakeDb);

    expect(scanRadarMock).toHaveBeenCalledWith(
      fakeDb,
      expect.objectContaining({ ivIndexComputed: false }),
    );
  });

  it("skips the radar when cotahist failed", async () => {
    ingestMock.mockResolvedValue({
      session: null,
      okSessions: [],
      ok: false,
      sources: [{ source: "cotahist", skipped: false, rowCount: 0, error: "boom" }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    expect(scanRadarMock).not.toHaveBeenCalled();
    expect(outcome.radar).toBeNull();
  });

  it("reads the charts on the newest session after the radar and before sentiment (#454)", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-09",
      okSessions: ["2026-09-09"],
      ok: true,
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    const radarInput = scanRadarMock.mock.calls[0]?.[1] as { deadlineAt: number };
    expect(readChartsMock).toHaveBeenCalledWith(fakeDb, {
      session: "2026-09-09",
      deadlineAt: radarInput.deadlineAt,
    });
    const order = readChartsMock.mock.invocationCallOrder[0] ?? 0;
    expect(order).toBeGreaterThan(scanRadarMock.mock.invocationCallOrder[0] ?? 0);
    expect(order).toBeLessThan(runSentimentJobMock.mock.invocationCallOrder[0] ?? 0);
    expect(outcome.chartReadings).toMatchObject({ session: "2026-09-09", status: "ok" });
  });

  it("skips the chart readings when cotahist failed", async () => {
    ingestMock.mockResolvedValue({
      session: null,
      okSessions: [],
      ok: false,
      sources: [{ source: "cotahist", skipped: false, rowCount: 0, error: "boom" }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    expect(readChartsMock).not.toHaveBeenCalled();
    expect(outcome.chartReadings).toBeNull();
  });

  it("snapshots fundamentals on the newest session after plan signals and before the radar", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-09",
      okSessions: ["2026-09-08", "2026-09-09"],
      ok: true,
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    const evaluationDeadline: number = (
      evaluateSignalsMock.mock.calls[0]?.[2] as { deadlineAt: number }
    ).deadlineAt;
    expect(computeFundamentalsSnapshotMock).toHaveBeenCalledWith(fakeDb, {
      session: "2026-09-09",
      deadlineAt: evaluationDeadline,
    });
    const order = computeFundamentalsSnapshotMock.mock.invocationCallOrder[0] ?? 0;
    expect(order).toBeGreaterThan(evaluatePlanSignalsMock.mock.invocationCallOrder[0] ?? 0);
    expect(order).toBeLessThan(scanRadarMock.mock.invocationCallOrder[0] ?? 0);
    expect(outcome.fundamentals).toEqual({
      session: "2026-09-09",
      status: "ok",
      companies: 3,
      computed: 2,
      error: null,
    });
  });

  it("ranks relative strength on the newest session between fundamentals and the radar (#491)", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-09",
      okSessions: ["2026-09-09"],
      ok: true,
      sources: [{ source: "cotahist", skipped: false, rowCount: 10 }],
    });
    computeRelativeStrengthMock.mockResolvedValue({ status: "ok" });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    const { deadlineAt } = evaluateSignalsMock.mock.calls[0]?.[2] as { deadlineAt: number };
    expect(computeRelativeStrengthMock).toHaveBeenCalledWith(fakeDb, {
      session: "2026-09-09",
      deadlineAt,
    });
    const order = computeRelativeStrengthMock.mock.invocationCallOrder[0] ?? 0;
    expect(order).toBeGreaterThan(computeFundamentalsSnapshotMock.mock.invocationCallOrder[0] ?? 0);
    expect(order).toBeLessThan(scanRadarMock.mock.invocationCallOrder[0] ?? 0);
    expect(outcome.relativeStrength).toEqual({ status: "ok" });
  });

  it("skips relative strength when cotahist failed (#491)", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-09",
      okSessions: [],
      ok: false,
      sources: [{ source: "cotahist", skipped: false, rowCount: 0, error: "boom" }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    expect(computeRelativeStrengthMock).not.toHaveBeenCalled();
    expect(outcome.relativeStrength).toBeNull();
  });

  it("skips the fundamentals snapshot when cotahist failed", async () => {
    ingestMock.mockResolvedValue({
      session: "2026-09-09",
      okSessions: [],
      ok: false,
      sources: [{ source: "cotahist", skipped: false, rowCount: 0, error: "boom" }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    expect(computeFundamentalsSnapshotMock).not.toHaveBeenCalled();
    expect(outcome.fundamentals).toBeNull();
  });

  it("skips the fundamentals snapshot when the run has no session", async () => {
    ingestMock.mockResolvedValue({
      session: null,
      okSessions: [],
      ok: true,
      sources: [{ source: "cotahist", skipped: true, rowCount: 0 }],
    });
    const { runNightlyJob } = await import("./run-nightly-job");

    const outcome = await runNightlyJob(fakeDb);

    expect(computeFundamentalsSnapshotMock).not.toHaveBeenCalled();
    expect(outcome.fundamentals).toBeNull();
  });
});
