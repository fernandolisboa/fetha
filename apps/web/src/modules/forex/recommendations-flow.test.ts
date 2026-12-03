import { describe, expect, it } from "vitest";

import type { ForexIdeasActionView } from "./forex-ideas-view";
import { recommendationsFlow, type RecommendationsFlowState } from "./recommendations-flow";
import type { PairOutcome, RefreshResult } from "./refresh";

const complete = { months: 24, complete: true };
const short = { months: 10, complete: false };

const T0 = Date.UTC(2026, 11, 3, 10, 0, 0);

function okRefresh(pairs: PairOutcome[]): RefreshResult {
  return {
    status: "ok",
    source: "twelve_data",
    pairs,
    specs: "not_offered",
    retryAfterSeconds: 60,
  };
}

const emptyIdeas: ForexIdeasActionView = { cards: [], outcomes: [] };
const okIdeas = { status: "ok" as const, view: emptyIdeas };

function started(now = T0): RecommendationsFlowState {
  return recommendationsFlow({ kind: "idle" }, { type: "start", now });
}

describe("recommendationsFlow", () => {
  it("runs sync then ideas on a click", () => {
    const syncing = started();
    expect(syncing).toEqual({ kind: "syncing", startedAt: T0, openOnly: false });

    const finding = recommendationsFlow(syncing, {
      type: "sync_result",
      result: okRefresh([{ pair: "EURUSD", history: complete, deferred: null, outcome: "fresh" }]),
      now: T0 + 1000,
    });
    expect(finding).toEqual({ kind: "finding_ideas", startedAt: T0, pending: null });

    const done = recommendationsFlow(finding, {
      type: "ideas_result",
      result: okIdeas,
      now: T0 + 2000,
    });
    expect(done).toEqual({ kind: "done" });
  });

  it("runs the ideas step even while a pair's history is still backfilling", () => {
    const finding = recommendationsFlow(started(), {
      type: "sync_result",
      result: okRefresh([
        { pair: "EURUSD", history: short, deferred: null, outcome: "updated", newBars: 10 },
      ]),
      now: T0,
    });
    expect(finding.kind).toBe("finding_ideas");
  });

  it("does not stop for a provider error on one pair", () => {
    const finding = recommendationsFlow(started(), {
      type: "sync_result",
      result: okRefresh([
        {
          pair: "EURUSD",
          history: complete,
          deferred: null,
          outcome: "failed",
          reason: "not_found",
        },
      ]),
      now: T0,
    });
    expect(finding).toEqual({ kind: "finding_ideas", startedAt: T0, pending: null });
    const done = recommendationsFlow(finding, {
      type: "ideas_result",
      result: okIdeas,
      now: T0,
    });
    expect(done).toEqual({ kind: "done" });
  });

  describe("the quota's retry", () => {
    function toQuotaStop(): RecommendationsFlowState {
      const finding = recommendationsFlow(started(), {
        type: "sync_result",
        result: okRefresh([
          { pair: "EURUSD", history: complete, deferred: null, outcome: "fresh" },
          { pair: "GBPUSD", history: short, deferred: "quota_minute", outcome: "deferred" },
        ]),
        now: T0,
      });
      return recommendationsFlow(finding, {
        type: "ideas_result",
        result: okIdeas,
        now: T0 + 500,
      });
    }

    it("stops on the quota with the retry, carrying what is left and when", () => {
      const stopped = toQuotaStop();
      expect(stopped).toEqual({
        kind: "stopped",
        reason: {
          kind: "quota",
          deferred: [{ pair: "GBPUSD", reason: "quota_minute" }],
          retryAfterSeconds: 60,
          retryAt: T0 + 500 + 60_000,
          startedAt: T0,
        },
      });
    });

    it("resumes with a new sync once the retry delay elapses", () => {
      const stopped = toQuotaStop();
      const tooSoon = recommendationsFlow(stopped, { type: "tick", now: T0 + 500 + 59_000 });
      expect(tooSoon).toBe(stopped);

      const resumed = recommendationsFlow(stopped, { type: "tick", now: T0 + 500 + 60_000 });
      expect(resumed).toEqual({ kind: "syncing", startedAt: T0, openOnly: false });
    });

    it("stops for good once nothing is deferred", () => {
      const finding = recommendationsFlow(started(), {
        type: "sync_result",
        result: okRefresh([{ pair: "EURUSD", history: short, deferred: null, outcome: "fresh" }]),
        now: T0,
      });
      const done = recommendationsFlow(finding, {
        type: "ideas_result",
        result: okIdeas,
        now: T0,
      });
      expect(done).toEqual({ kind: "done" });
    });

    it("stops for good once every pair's history is complete, even if something was deferred", () => {
      const finding = recommendationsFlow(started(), {
        type: "sync_result",
        result: okRefresh([
          { pair: "EURUSD", history: complete, deferred: "quota_minute", outcome: "deferred" },
        ]),
        now: T0,
      });
      const done = recommendationsFlow(finding, {
        type: "ideas_result",
        result: okIdeas,
        now: T0,
      });
      expect(done).toEqual({ kind: "done" });
    });
  });

  it("stops on the rate limit from either step", () => {
    const fromSync = recommendationsFlow(started(), {
      type: "sync_result",
      result: { status: "error", error: "rate_limited" },
      now: T0,
    });
    expect(fromSync).toEqual({ kind: "stopped", reason: { kind: "rate_limited" } });

    const finding = recommendationsFlow(started(), {
      type: "sync_result",
      result: okRefresh([{ pair: "EURUSD", history: complete, deferred: null, outcome: "fresh" }]),
      now: T0,
    });
    const fromIdeas = recommendationsFlow(finding, {
      type: "ideas_result",
      result: { status: "error", error: "rate_limited" },
      now: T0,
    });
    expect(fromIdeas).toEqual({ kind: "stopped", reason: { kind: "rate_limited" } });
  });

  it("stops on an explicit rate-limited event while running", () => {
    const syncing = started();
    expect(recommendationsFlow(syncing, { type: "rate_limited" })).toEqual({
      kind: "stopped",
      reason: { kind: "rate_limited" },
    });
  });

  it('stops on "Parar" while syncing or finding ideas', () => {
    const syncing = started();
    expect(recommendationsFlow(syncing, { type: "stop" })).toEqual({
      kind: "stopped",
      reason: { kind: "user" },
    });

    const finding = recommendationsFlow(syncing, {
      type: "sync_result",
      result: okRefresh([{ pair: "EURUSD", history: complete, deferred: null, outcome: "fresh" }]),
      now: T0,
    });
    expect(recommendationsFlow(finding, { type: "stop" })).toEqual({
      kind: "stopped",
      reason: { kind: "user" },
    });
  });

  it("stops on the 10-minute cap instead of scheduling another retry", () => {
    const finding = recommendationsFlow(started(), {
      type: "sync_result",
      result: okRefresh([
        { pair: "EURUSD", history: short, deferred: "quota_minute", outcome: "deferred" },
      ]),
      now: T0,
    });
    const afterNineMinutes = recommendationsFlow(finding, {
      type: "ideas_result",
      result: okIdeas,
      now: T0 + 9 * 60_000,
    });
    expect(afterNineMinutes.kind).toBe("stopped");

    const afterTenMinutes = recommendationsFlow(finding, {
      type: "ideas_result",
      result: okIdeas,
      now: T0 + 10 * 60_000,
    });
    expect(afterTenMinutes).toEqual({ kind: "stopped", reason: { kind: "time_cap" } });
  });

  it("caps a resumed loop too, from the tick that would otherwise resume it", () => {
    function quotaStoppedAt(retryAt: number): RecommendationsFlowState {
      return {
        kind: "stopped",
        reason: {
          kind: "quota",
          deferred: [{ pair: "GBPUSD", reason: "quota_minute" }],
          retryAfterSeconds: 60,
          retryAt,
          startedAt: T0,
        },
      };
    }

    const resumed = recommendationsFlow(quotaStoppedAt(T0 + 9 * 60_000), {
      type: "tick",
      now: T0 + 9 * 60_000,
    });
    expect(resumed.kind).toBe("syncing");

    const capped = recommendationsFlow(quotaStoppedAt(T0 + 10 * 60_000 + 1), {
      type: "tick",
      now: T0 + 10 * 60_000 + 1,
    });
    expect(capped).toEqual({ kind: "stopped", reason: { kind: "time_cap" } });
  });

  it("ignores events that do not fit the current state", () => {
    expect(recommendationsFlow({ kind: "idle" }, { type: "tick", now: T0 })).toEqual({
      kind: "idle",
    });
    const syncing = started();
    expect(
      recommendationsFlow(syncing, {
        type: "ideas_result",
        result: okIdeas,
        now: T0,
      }),
    ).toBe(syncing);
    expect(recommendationsFlow({ kind: "done" }, { type: "tick", now: T0 })).toEqual({
      kind: "done",
    });
  });

  it("lets a new click restart from a terminal state", () => {
    expect(recommendationsFlow({ kind: "done" }, { type: "start", now: T0 })).toEqual({
      kind: "syncing",
      startedAt: T0,
      openOnly: false,
    });
    expect(
      recommendationsFlow(
        { kind: "stopped", reason: { kind: "user" } },
        { type: "start", now: T0 },
      ),
    ).toEqual({ kind: "syncing", startedAt: T0, openOnly: false });
  });

  describe("opening the screen", () => {
    it("runs sync only, going straight to done on success, skipping the ideas step", () => {
      const opening = recommendationsFlow({ kind: "idle" }, { type: "open", now: T0 });
      expect(opening).toEqual({ kind: "syncing", startedAt: T0, openOnly: true });

      const done = recommendationsFlow(opening, {
        type: "sync_result",
        result: okRefresh([
          { pair: "EURUSD", history: short, deferred: "quota_minute", outcome: "deferred" },
        ]),
        now: T0 + 1000,
      });
      expect(done).toEqual({ kind: "done" });
    });

    it("still stops on a rate limit or a real error, same as a click's sync", () => {
      const opening = recommendationsFlow({ kind: "idle" }, { type: "open", now: T0 });
      expect(
        recommendationsFlow(opening, {
          type: "sync_result",
          result: { status: "error", error: "rate_limited" },
          now: T0,
        }),
      ).toEqual({ kind: "stopped", reason: { kind: "rate_limited" } });
      expect(
        recommendationsFlow(opening, {
          type: "sync_result",
          result: { status: "error", error: "unavailable" },
          now: T0,
        }),
      ).toEqual({ kind: "error" });
    });

    it("does not restart an open sync, or a click, while one is already running", () => {
      const opening = recommendationsFlow({ kind: "idle" }, { type: "open", now: T0 });
      expect(recommendationsFlow(opening, { type: "open", now: T0 + 1 })).toBe(opening);
      expect(recommendationsFlow(opening, { type: "start", now: T0 + 1 })).toBe(opening);
    });
  });

  describe("the summaries step", () => {
    const trendItem = { strategyId: "fx-trend-sma-50-200", pair: "EURUSD" as const };
    const donchianItem = { strategyId: "fx-donchian-20-10", pair: "EURUSD" as const };
    const queue = [trendItem, donchianItem];

    function toSummarizing(): RecommendationsFlowState {
      const finding = recommendationsFlow(started(), {
        type: "sync_result",
        result: okRefresh([
          { pair: "EURUSD", history: complete, deferred: null, outcome: "fresh" },
        ]),
        now: T0,
      });
      return recommendationsFlow(finding, {
        type: "ideas_result",
        result: okIdeas,
        now: T0 + 500,
        queue,
      });
    }

    it("enters the summaries step with the given queue when ideas find one", () => {
      expect(toSummarizing()).toEqual({
        kind: "summarizing",
        startedAt: T0,
        queue,
        index: 0,
        pending: null,
      });
    });

    it("runs no summaries step when the queue is empty, exactly as before", () => {
      const finding = recommendationsFlow(started(), {
        type: "sync_result",
        result: okRefresh([
          { pair: "EURUSD", history: complete, deferred: null, outcome: "fresh" },
        ]),
        now: T0,
      });
      const done = recommendationsFlow(finding, {
        type: "ideas_result",
        result: okIdeas,
        now: T0,
      });
      expect(done).toEqual({ kind: "done" });
    });

    it("advances one item at a time on each result, ok or failed, and finishes to done", () => {
      const first = toSummarizing();
      const afterOk = recommendationsFlow(first, {
        type: "summary_result",
        outcome: "ok",
        now: T0 + 1000,
      });
      expect(afterOk).toEqual({
        kind: "summarizing",
        startedAt: T0,
        queue,
        index: 1,
        pending: null,
      });

      const afterFailed = recommendationsFlow(afterOk, {
        type: "summary_result",
        outcome: "failed",
        now: T0 + 2000,
      });
      expect(afterFailed).toEqual({ kind: "done" });
    });

    it("carries a pending quota retry through the summaries step", () => {
      const finding = recommendationsFlow(started(), {
        type: "sync_result",
        result: okRefresh([
          { pair: "EURUSD", history: complete, deferred: null, outcome: "fresh" },
          { pair: "GBPUSD", history: short, deferred: "quota_minute", outcome: "deferred" },
        ]),
        now: T0,
      });
      const summarizing = recommendationsFlow(finding, {
        type: "ideas_result",
        result: okIdeas,
        now: T0 + 500,
        queue: [trendItem],
      });
      expect(summarizing.kind).toBe("summarizing");

      const afterLastItem = recommendationsFlow(summarizing, {
        type: "summary_result",
        outcome: "ok",
        now: T0 + 1000,
      });
      expect(afterLastItem).toEqual({
        kind: "stopped",
        reason: {
          kind: "quota",
          deferred: [{ pair: "GBPUSD", reason: "quota_minute" }],
          retryAfterSeconds: 60,
          retryAt: T0 + 1000 + 60_000,
          startedAt: T0,
        },
      });
    });

    it('stops on "Parar" while summarizing', () => {
      const summarizing = toSummarizing();
      expect(recommendationsFlow(summarizing, { type: "stop" })).toEqual({
        kind: "stopped",
        reason: { kind: "user" },
      });
    });

    it("stops at the summaries' own rate limit, naming what is left", () => {
      const summarizing = toSummarizing();
      const afterOk = recommendationsFlow(summarizing, {
        type: "summary_result",
        outcome: "ok",
        now: T0 + 1000,
      });
      const stopped = recommendationsFlow(afterOk, {
        type: "summary_result",
        outcome: "rate_limited",
        now: T0 + 2000,
      });
      expect(stopped).toEqual({
        kind: "stopped",
        reason: { kind: "summaries_rate_limited", remaining: [donchianItem], pending: null },
      });
    });

    it("keeps a pending sync-quota retry when the summaries' own rate limit stops the loop", () => {
      const finding = recommendationsFlow(started(), {
        type: "sync_result",
        result: okRefresh([
          { pair: "EURUSD", history: complete, deferred: null, outcome: "fresh" },
          { pair: "GBPUSD", history: short, deferred: "quota_minute", outcome: "deferred" },
        ]),
        now: T0,
      });
      const summarizing = recommendationsFlow(finding, {
        type: "ideas_result",
        result: okIdeas,
        now: T0 + 500,
        queue,
      });
      expect(summarizing.kind).toBe("summarizing");
      if (summarizing.kind !== "summarizing") throw new Error("fixture: expected summarizing");
      expect(summarizing.pending).not.toBeNull();

      const stopped = recommendationsFlow(summarizing, {
        type: "summary_result",
        outcome: "rate_limited",
        now: T0 + 2000,
      });
      expect(stopped).toEqual({
        kind: "stopped",
        reason: {
          kind: "summaries_rate_limited",
          remaining: queue,
          pending: summarizing.pending,
        },
      });
      if (stopped.kind === "stopped" && stopped.reason.kind === "summaries_rate_limited") {
        expect(stopped.reason.pending).not.toBeNull();
      }
    });

    it("does not restart a summaries step already running", () => {
      const summarizing = toSummarizing();
      expect(recommendationsFlow(summarizing, { type: "start", now: T0 + 1 })).toBe(summarizing);
      expect(recommendationsFlow(summarizing, { type: "open", now: T0 + 1 })).toBe(summarizing);
    });

    it("ignores a plain ideas_result event while summarizing", () => {
      const summarizing = toSummarizing();
      expect(
        recommendationsFlow(summarizing, { type: "ideas_result", result: okIdeas, now: T0 + 1 }),
      ).toBe(summarizing);
    });
  });

  it("does not restart from a running or quota-paused state", () => {
    const syncing = started();
    expect(recommendationsFlow(syncing, { type: "start", now: T0 + 1 })).toBe(syncing);

    const quotaStopped: RecommendationsFlowState = {
      kind: "stopped",
      reason: {
        kind: "quota",
        deferred: [],
        retryAfterSeconds: 60,
        retryAt: T0 + 60_000,
        startedAt: T0,
      },
    };
    expect(recommendationsFlow(quotaStopped, { type: "start", now: T0 + 1 })).toBe(quotaStopped);
  });
});
