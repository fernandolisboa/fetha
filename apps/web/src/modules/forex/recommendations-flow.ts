import type { ForexPair } from "./forex-types";
import type { DeferredReason } from "./refresh";
import type { FindForexIdeasActionResult, RefreshForexActionResult } from "./actions";

// "Buscar recomendações": sync (refresh + score due ideas), then ideas, then summaries, looping
// back to sync while the minute quota deferred something and the screen stays open (docs/adr/0090
// section 4, "While the screen is open after a click…", and section 5, "When it stops early").
// Opening the screen (the `open` event) runs that same sync alone, once, with no ideas or
// summaries step and no retry loop (docs/adr/0090 section 5, step 1): its `ok` outcome goes
// straight to `done`.
const TEN_MINUTES_MS = 10 * 60 * 1000;

export interface DeferredPair {
  pair: ForexPair;
  reason: DeferredReason;
}

// docs/adr/0090 section 5, step 3: one strategy × pair the summaries step still owes a current
// summary to, in card order, deduplicated. The client builds the queue (it alone knows which
// cards exist and which of their summaries are missing or not current, docs/adr/0090 section 10);
// this reducer only walks it one request at a time.
export type SummaryQueueItem = { strategyId: string; pair: ForexPair };

export type RecommendationsStopReason =
  | {
      kind: "quota";
      deferred: DeferredPair[];
      retryAfterSeconds: number;
      retryAt: number;
      startedAt: number;
    }
  | { kind: "rate_limited" }
  // The summaries route's own rate limit (24 per 10 minutes, docs/adr/0090 section 5): the
  // remaining queue, never requested, "ficam para daqui a até 10 min" (no retry time is known).
  // `pending` survives from the sync step that led here (never dropped): a later "Buscar" the
  // user clicks, or anything else that reads this stopped state, still finds the sync-level
  // minute-quota retry it was carrying, rather than losing it to the summaries limit alone.
  | { kind: "summaries_rate_limited"; remaining: SummaryQueueItem[]; pending: PendingRetry | null }
  | { kind: "user" }
  | { kind: "time_cap" };

export type RecommendationsFlowState =
  | { kind: "idle" }
  | { kind: "syncing"; startedAt: number; openOnly: boolean }
  | { kind: "finding_ideas"; startedAt: number; pending: PendingRetry | null }
  | {
      kind: "summarizing";
      startedAt: number;
      queue: SummaryQueueItem[];
      index: number;
      pending: PendingRetry | null;
    }
  | { kind: "stopped"; reason: RecommendationsStopReason }
  | { kind: "done" }
  | { kind: "error" };

export type RecommendationsFlowEvent =
  | { type: "start"; now: number }
  | { type: "open"; now: number }
  | { type: "sync_result"; result: RefreshForexActionResult; now: number }
  | {
      type: "ideas_result";
      result: FindForexIdeasActionResult;
      now: number;
      queue?: SummaryQueueItem[];
    }
  | { type: "summary_result"; outcome: "ok" | "failed" | "rate_limited"; now: number }
  | { type: "rate_limited" }
  | { type: "stop" }
  | { type: "tick"; now: number };

interface PendingRetry {
  deferred: DeferredPair[];
  retryAfterSeconds: number;
}

function pendingRetryFrom(
  result: Extract<RefreshForexActionResult, { status: "ok" }>,
): PendingRetry | null {
  const deferred = result.pairs.flatMap((row) =>
    row.deferred === null ? [] : [{ pair: row.pair, reason: row.deferred }],
  );
  const historyComplete = result.pairs.every((row) => row.history.complete);
  if (deferred.length === 0 || historyComplete || result.retryAfterSeconds === null) return null;
  return { deferred, retryAfterSeconds: result.retryAfterSeconds };
}

function isRunning(state: RecommendationsFlowState): boolean {
  return (
    state.kind === "syncing" ||
    state.kind === "finding_ideas" ||
    state.kind === "summarizing" ||
    (state.kind === "stopped" && state.reason.kind === "quota")
  );
}

function syncOutcome(
  startedAt: number,
  openOnly: boolean,
  result: RefreshForexActionResult,
): RecommendationsFlowState {
  switch (result.status) {
    case "disabled":
    case "key_unreadable":
      return { kind: "done" };
    case "error":
      return result.error === "rate_limited"
        ? { kind: "stopped", reason: { kind: "rate_limited" } }
        : { kind: "error" };
    case "ok":
      if (openOnly) return { kind: "done" };
      return { kind: "finding_ideas", startedAt, pending: pendingRetryFrom(result) };
  }
}

// After the ideas step, and after the summaries queue it may have started empties out: `pending`
// still decides whether the sync/ideas quota loop keeps retrying, exactly as before the summaries
// step existed.
function finishAfterIdeas(
  startedAt: number,
  pending: PendingRetry | null,
  now: number,
): RecommendationsFlowState {
  if (pending === null) return { kind: "done" };
  if (now - startedAt >= TEN_MINUTES_MS) return { kind: "stopped", reason: { kind: "time_cap" } };
  return {
    kind: "stopped",
    reason: {
      kind: "quota",
      deferred: pending.deferred,
      retryAfterSeconds: pending.retryAfterSeconds,
      retryAt: now + pending.retryAfterSeconds * 1000,
      startedAt,
    },
  };
}

function ideasOutcome(
  startedAt: number,
  pending: PendingRetry | null,
  now: number,
  result: FindForexIdeasActionResult,
  queue: SummaryQueueItem[],
): RecommendationsFlowState {
  if (result.status === "error") {
    return result.error === "rate_limited"
      ? { kind: "stopped", reason: { kind: "rate_limited" } }
      : { kind: "error" };
  }
  if (queue.length > 0) {
    return { kind: "summarizing", startedAt, queue, index: 0, pending };
  }
  return finishAfterIdeas(startedAt, pending, now);
}

export function recommendationsFlow(
  state: RecommendationsFlowState,
  event: RecommendationsFlowEvent,
): RecommendationsFlowState {
  if (event.type === "stop") {
    return isRunning(state) ? { kind: "stopped", reason: { kind: "user" } } : state;
  }
  if (event.type === "rate_limited") {
    return state.kind === "syncing" || state.kind === "finding_ideas"
      ? { kind: "stopped", reason: { kind: "rate_limited" } }
      : state;
  }
  if (event.type === "start") {
    return isRunning(state) ? state : { kind: "syncing", startedAt: event.now, openOnly: false };
  }
  if (event.type === "open") {
    return isRunning(state) ? state : { kind: "syncing", startedAt: event.now, openOnly: true };
  }

  switch (state.kind) {
    case "idle":
    case "done":
    case "error":
      return state;
    case "syncing":
      return event.type === "sync_result"
        ? syncOutcome(state.startedAt, state.openOnly, event.result)
        : state;
    case "finding_ideas":
      return event.type === "ideas_result"
        ? ideasOutcome(state.startedAt, state.pending, event.now, event.result, event.queue ?? [])
        : state;
    case "summarizing": {
      if (event.type !== "summary_result") return state;
      if (event.outcome === "rate_limited") {
        return {
          kind: "stopped",
          reason: {
            kind: "summaries_rate_limited",
            remaining: state.queue.slice(state.index),
            pending: state.pending,
          },
        };
      }
      const nextIndex = state.index + 1;
      if (nextIndex >= state.queue.length) {
        return finishAfterIdeas(state.startedAt, state.pending, event.now);
      }
      return { ...state, index: nextIndex };
    }
    case "stopped":
      if (event.type !== "tick" || state.reason.kind !== "quota") return state;
      if (event.now < state.reason.retryAt) return state;
      if (event.now - state.reason.startedAt >= TEN_MINUTES_MS) {
        return { kind: "stopped", reason: { kind: "time_cap" } };
      }
      return { kind: "syncing", startedAt: state.reason.startedAt, openOnly: false };
  }
}
