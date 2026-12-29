import { z } from "zod";

export const ELSEWHERE_POLL_MS = 4_000;
export const ELSEWHERE_LIMIT_MS = 60_000;
export const RATE_LIMIT_WAIT_MS = 20_000;
const PROGRESS_POLL_MS = 2_000;
const STOP_CHECK_MS = 1_000;

const RUN_STATUSES = ["pending", "running", "paused", "complete", "failed"] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

type Counts = { done: number | null; total: number | null };

export type RunLoopError =
  "unauthenticated" | "not_found" | "too_many_active" | "server_error" | "network";

export type PostAnswer =
  | ({ kind: "paused" | "complete" } & Counts)
  | { kind: "failed" | "already_running" | "rate_limited" }
  | { kind: Exclude<RunLoopError, "network"> };

export type StatusAnswer =
  | ({ kind: "ok"; status: RunStatus } & Counts)
  | { kind: "unauthenticated" | "not_found" | "unavailable" };

export type LoopPhase = "running" | "elsewhere" | "rate_limited" | "stopped" | "done" | "error";

export type LoopState = Counts & { phase: LoopPhase; error?: RunLoopError };

const countSchema = z.number().int().nonnegative().nullable();
const progressSchema = z.object({
  ok: z.literal(true),
  status: z.enum(RUN_STATUSES),
  sessionsDone: countSchema,
  sessionsTotal: countSchema,
});
const failureSchema = z.object({ ok: z.literal(false), status: z.literal("failed") });
const refusalSchema = z.object({ error: z.string() });

export function readPostAnswer(httpStatus: number, body: unknown): PostAnswer {
  if (httpStatus === 401) return { kind: "unauthenticated" };
  if (httpStatus === 404) return { kind: "not_found" };
  if (httpStatus === 429) return { kind: "rate_limited" };
  if (httpStatus === 409) {
    const refusal = refusalSchema.safeParse(body);
    return refusal.success && refusal.data.error === "too_many_active"
      ? { kind: "too_many_active" }
      : { kind: "already_running" };
  }
  if (httpStatus !== 200) return { kind: "server_error" };
  const progress = progressSchema.safeParse(body);
  if (progress.success) {
    const { status, sessionsDone: done, sessionsTotal: total } = progress.data;
    if (status === "paused" || status === "complete") return { kind: status, done, total };
  }
  return failureSchema.safeParse(body).success ? { kind: "failed" } : { kind: "server_error" };
}

export function readStatusAnswer(httpStatus: number, body: unknown): StatusAnswer {
  if (httpStatus === 401) return { kind: "unauthenticated" };
  if (httpStatus === 404) return { kind: "not_found" };
  const progress = progressSchema.safeParse(body);
  if (httpStatus !== 200 || !progress.success) return { kind: "unavailable" };
  const { status, sessionsDone: done, sessionsTotal: total } = progress.data;
  return { kind: "ok", status, done, total };
}

export interface RunLoopDependencies {
  post: () => Promise<PostAnswer>;
  getStatus: () => Promise<StatusAnswer>;
  wait: (ms: number) => Promise<void>;
  isStopped: () => boolean;
  signal: AbortSignal;
  onState: (state: LoopState) => void;
  onFinished: () => void;
  initial: Counts;
}

export async function runLoop(dependencies: RunLoopDependencies): Promise<void> {
  const { post, getStatus, wait, isStopped, signal, onState, onFinished } = dependencies;
  let counts: Counts = dependencies.initial;

  const gone = (): boolean => signal.aborted;
  const emit = (phase: LoopPhase, error?: RunLoopError): void => {
    if (!gone()) onState({ phase, ...counts, ...(error ? { error } : {}) });
  };
  const update = (next: Counts): void => {
    counts = { done: next.done ?? counts.done, total: next.total ?? counts.total };
  };
  const finish = (): void => {
    emit("done");
    if (!gone()) onFinished();
  };

  async function postWhileWatching(): Promise<PostAnswer | { kind: "network" }> {
    let settled = false;
    const request = post()
      .catch(() => ({ kind: "network" as const }))
      .finally(() => {
        settled = true;
      });
    const isSettled = (): boolean => settled;
    while (!isSettled() && !gone()) {
      await Promise.race([request, wait(PROGRESS_POLL_MS)]);
      if (isSettled() || gone()) break;
      const status = await getStatus().catch(() => null);
      if (!isSettled() && status?.kind === "ok") {
        update(status);
        emit("running");
      }
    }
    return request;
  }

  async function waitOutRateLimit(): Promise<void> {
    for (let waited = 0; waited < RATE_LIMIT_WAIT_MS; waited += STOP_CHECK_MS) {
      if (gone() || isStopped()) return;
      await wait(STOP_CHECK_MS);
    }
  }

  // Resolves "ended" once nothing is left for this loop to post.
  async function waitForOtherChunk(): Promise<"ended" | "post_again"> {
    for (let waited = 0; waited < ELSEWHERE_LIMIT_MS; waited += ELSEWHERE_POLL_MS) {
      await wait(ELSEWHERE_POLL_MS);
      if (gone() || isStopped()) return "post_again";
      const status = await getStatus().catch(() => null);
      if (status?.kind === "unauthenticated" || status?.kind === "not_found") {
        emit("error", status.kind);
        return "ended";
      }
      if (status?.kind !== "ok") continue;
      update(status);
      if (status.status === "complete" || status.status === "failed") {
        finish();
        return "ended";
      }
      if (status.status !== "running") return "post_again";
      emit("elsewhere");
    }
    return "post_again";
  }

  emit("running");
  while (!gone()) {
    if (isStopped()) {
      emit("stopped");
      return;
    }
    const answer = await postWhileWatching();
    if (gone()) return;
    switch (answer.kind) {
      case "paused":
        update(answer);
        emit("running");
        break;
      case "complete":
        update(answer);
        finish();
        return;
      case "failed":
        finish();
        return;
      case "already_running":
        emit("elsewhere");
        if ((await waitForOtherChunk()) === "ended") return;
        break;
      case "rate_limited":
        emit("rate_limited");
        await waitOutRateLimit();
        break;
      case "unauthenticated":
      case "not_found":
      case "too_many_active":
      case "server_error":
      case "network":
        emit("error", answer.kind);
        return;
    }
  }
}

export function autoStarts(status: RunStatus): boolean {
  return status === "pending" || status === "paused" || status === "running";
}

export type ProgressView =
  | "running"
  | "elsewhere"
  | "rate_limited"
  | "stopping"
  | "stopped"
  | "finishing"
  | "retry"
  | "error";

export function progressView({
  phase,
  stopped,
  status,
}: {
  phase: LoopPhase | "idle";
  stopped: boolean;
  status: RunStatus;
}): ProgressView {
  switch (phase) {
    case "idle":
      if (!autoStarts(status)) return "retry";
      return stopped ? "stopped" : "running";
    case "running":
    case "elsewhere":
    case "rate_limited":
      return stopped ? "stopping" : phase;
    case "done":
      return status === "failed" ? "retry" : "finishing";
    case "stopped":
    case "error":
      return phase;
  }
}

export function percentDone(done: number | null, total: number | null): number | null {
  if (done === null || total === null || total <= 0) return null;
  const rounded = Math.round((done / total) * 100);
  return done < total ? Math.min(99, rounded) : 100;
}
