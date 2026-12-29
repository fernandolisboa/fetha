import { describe, expect, it } from "vitest";

import {
  autoStarts,
  ELSEWHERE_LIMIT_MS,
  ELSEWHERE_POLL_MS,
  percentDone,
  progressView,
  RATE_LIMIT_WAIT_MS,
  readPostAnswer,
  readStatusAnswer,
  runLoop,
  type LoopState,
  type PostAnswer,
  type StatusAnswer,
} from "./run-loop";

type Post = PostAnswer | "network";

function harness(options: {
  posts: Post[];
  statuses?: StatusAnswer[];
  stopAfterPosts?: number;
  abortAfterPosts?: number;
}) {
  const states: LoopState[] = [];
  const controller = new AbortController();
  let posts = 0;
  let gets = 0;
  let waited = 0;
  let finished = 0;
  const run = runLoop({
    post: () => {
      const answer = options.posts[posts];
      posts += 1;
      if (posts === options.abortAfterPosts) controller.abort();
      if (answer === undefined) throw new Error("unexpected extra POST");
      return answer === "network" ? Promise.reject(new Error("offline")) : Promise.resolve(answer);
    },
    getStatus: () => {
      const answer = options.statuses?.[gets] ?? {
        kind: "ok",
        status: "running",
        done: null,
        total: null,
      };
      gets += 1;
      return Promise.resolve(answer);
    },
    wait: (ms) => {
      waited += ms;
      return Promise.resolve();
    },
    isStopped: () => options.stopAfterPosts !== undefined && posts >= options.stopAfterPosts,
    signal: controller.signal,
    onState: (state) => states.push(state),
    onFinished: () => {
      finished += 1;
    },
    initial: { done: null, total: null },
  });
  return run.then(() => ({ states, posts, gets, waited, finished }));
}

const paused = (done: number): PostAnswer => ({ kind: "paused", done, total: 100 });
const complete: PostAnswer = { kind: "complete", done: 100, total: 100 };

describe("runLoop", () => {
  it("posts again after every paused answer and finishes on complete", async () => {
    const result = await harness({ posts: [paused(40), paused(80), complete] });
    expect(result.posts).toBe(3);
    expect(result.finished).toBe(1);
    expect(result.states.at(-1)).toEqual({ phase: "done", done: 100, total: 100 });
  });

  it("finishes on a failed run", async () => {
    const result = await harness({ posts: [{ kind: "failed" }] });
    expect(result.finished).toBe(1);
  });

  it("stops after the current request when asked to", async () => {
    const result = await harness({ posts: [paused(40), complete], stopAfterPosts: 1 });
    expect(result.posts).toBe(1);
    expect(result.finished).toBe(0);
    expect(result.states.at(-1)).toEqual({ phase: "stopped", done: 40, total: 100 });
  });

  it("ends after the current request when the page goes away", async () => {
    const result = await harness({ posts: [paused(40), complete], abortAfterPosts: 1 });
    expect(result.posts).toBe(1);
    expect(result.finished).toBe(0);
  });

  it("waits for another chunk to leave running, then posts again", async () => {
    const result = await harness({
      posts: [{ kind: "already_running" }, complete],
      statuses: [
        { kind: "ok", status: "running", done: 10, total: 100 },
        { kind: "ok", status: "paused", done: 50, total: 100 },
      ],
    });
    expect(result.posts).toBe(2);
    expect(result.states.some((state) => state.phase === "elsewhere")).toBe(true);
    expect(result.waited).toBeGreaterThanOrEqual(2 * ELSEWHERE_POLL_MS);
  });

  it("finishes without posting again when the other chunk completed the run", async () => {
    const result = await harness({
      posts: [{ kind: "already_running" }],
      statuses: [{ kind: "ok", status: "complete", done: 100, total: 100 }],
    });
    expect(result.posts).toBe(1);
    expect(result.finished).toBe(1);
  });

  it("tries the POST again after a minute of another chunk still running", async () => {
    const result = await harness({ posts: [{ kind: "already_running" }, complete] });
    expect(result.posts).toBe(2);
    expect(result.gets).toBe(ELSEWHERE_LIMIT_MS / ELSEWHERE_POLL_MS);
  });

  it("waits out a rate limit and goes on by itself", async () => {
    const result = await harness({ posts: [{ kind: "rate_limited" }, complete] });
    expect(result.waited).toBeGreaterThanOrEqual(RATE_LIMIT_WAIT_MS);
    expect(result.states.some((state) => state.phase === "rate_limited")).toBe(true);
    expect(result.finished).toBe(1);
  });

  it.each(["unauthenticated", "not_found", "too_many_active", "server_error"] as const)(
    "stops with the %s error",
    async (kind) => {
      const result = await harness({ posts: [{ kind }] });
      expect(result.posts).toBe(1);
      expect(result.states.at(-1)).toMatchObject({ phase: "error", error: kind });
    },
  );

  it("stops with the network error when the POST cannot be sent", async () => {
    const result = await harness({ posts: ["network"] });
    expect(result.states.at(-1)).toMatchObject({ phase: "error", error: "network" });
  });
});

describe("readPostAnswer", () => {
  it.each([
    [200, { ok: true, status: "paused", sessionsDone: 5, sessionsTotal: 10 }, "paused"],
    [200, { ok: true, status: "complete", sessionsDone: 10, sessionsTotal: 10 }, "complete"],
    [200, { ok: false, status: "failed", error: "no_market_data" }, "failed"],
    [409, { ok: false, error: "already_running" }, "already_running"],
    [409, { ok: false, error: "too_many_active" }, "too_many_active"],
    [429, { ok: false, error: "rate_limited" }, "rate_limited"],
    [401, { ok: false, error: "unauthenticated" }, "unauthenticated"],
    [404, { ok: false, error: "not_found" }, "not_found"],
    [504, null, "server_error"],
    [200, "<html>", "server_error"],
  ])("reads %i %j as %s", (status, body, kind) => {
    expect(readPostAnswer(status, body).kind).toBe(kind);
  });
});

describe("readStatusAnswer", () => {
  it("reads the counts of the run", () => {
    expect(
      readStatusAnswer(200, { ok: true, status: "paused", sessionsDone: 5, sessionsTotal: 10 }),
    ).toEqual({ kind: "ok", status: "paused", done: 5, total: 10 });
  });

  it("tells a gone session and a gone run from a passing failure", () => {
    expect(readStatusAnswer(401, null).kind).toBe("unauthenticated");
    expect(readStatusAnswer(404, null).kind).toBe("not_found");
    expect(readStatusAnswer(500, null).kind).toBe("unavailable");
  });
});

describe("autoStarts", () => {
  it("starts an unfinished run, never a failed or complete one", () => {
    expect(["pending", "paused", "running"].map((s) => autoStarts(s as "pending"))).toEqual([
      true,
      true,
      true,
    ]);
    expect(autoStarts("failed")).toBe(false);
    expect(autoStarts("complete")).toBe(false);
  });
});

describe("progressView", () => {
  const view = (
    phase: LoopState["phase"] | "idle",
    stopped: boolean,
    status: "pending" | "failed" = "pending",
  ) => progressView({ phase, stopped, status });

  it("treats a run about to start as running, unless it was stopped", () => {
    expect(view("idle", false)).toBe("running");
    expect(view("idle", true)).toBe("stopped");
  });

  it("offers to retry a failed run", () => {
    expect(view("idle", false, "failed")).toBe("retry");
    expect(view("done", false, "failed")).toBe("retry");
  });

  it("says it is stopping while the current request ends", () => {
    expect(view("running", true)).toBe("stopping");
    expect(view("elsewhere", true)).toBe("stopping");
    expect(view("stopped", true)).toBe("stopped");
  });

  it("keeps the loop's own phase otherwise", () => {
    expect(view("error", false)).toBe("error");
    expect(view("rate_limited", false)).toBe("rate_limited");
    expect(view("done", false)).toBe("finishing");
  });
});

describe("percentDone", () => {
  it("rounds, never says 100% early, and needs both counts", () => {
    expect(percentDone(250, 494)).toBe(51);
    expect(percentDone(999, 1000)).toBe(99);
    expect(percentDone(null, 494)).toBeNull();
    expect(percentDone(0, 0)).toBeNull();
  });
});
