import { describe, expect, it, vi } from "vitest";

import { followExchange, type FollowDeps } from "./follow";
import type { ChatConversation, ChatExchangeState } from "./types";

function conversation(state: ChatExchangeState): ChatConversation {
  const askedAt = new Date("2026-12-22T13:00:00Z");
  return {
    id: "c1",
    title: "Conversa",
    subject: { kind: "asset", ticker: "PETR4" },
    lastAskedAt: askedAt,
    exchanges: [{ id: "e1", question: "Como está?", askedAt, state }],
    cost: { estimatedUsd: null, partial: false },
    modelOptionId: null,
  };
}

type Opened = Awaited<ReturnType<FollowDeps["open"]>>;

const pending: Opened = { status: "ok", conversation: conversation({ status: "pending" }) };
const settled: Opened = {
  status: "ok",
  conversation: conversation({ status: "failed", reason: "interrupted", queries: [] }),
};
const offline = new TypeError("offline");

function follow(results: (Opened | Error)[], options: { immediately?: boolean } = {}) {
  const waits: number[] = [];
  const open = vi.fn<FollowDeps["open"]>(() => {
    const next = results.shift();
    if (next === undefined) return Promise.reject(new Error("no more results"));
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
  });
  const done = followExchange(
    { conversationId: "c1", exchangeId: "e1", ...options },
    {
      open,
      wait: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
      alive: () => true,
    },
  );
  return { done, waits, open };
}

describe("followExchange", () => {
  it("keeps asking while the server says pending, well past 21 seconds", async () => {
    const { done, waits } = follow([pending, pending, pending, pending, pending, settled]);

    await expect(done).resolves.toEqual({
      kind: "settled",
      conversation: settled.conversation,
    });
    expect(waits).toEqual([3_000, 6_000, 12_000, 12_000, 12_000, 12_000]);
  });

  it("gives up only after three network failures in a row", async () => {
    const { done, open } = follow([offline, offline, pending, offline, offline, offline]);

    await expect(done).resolves.toEqual({ kind: "lost" });
    expect(open).toHaveBeenCalledTimes(6);
  });

  it("reads right away when the person asks to try again", async () => {
    const { done, waits } = follow([settled], { immediately: true });

    await done;

    expect(waits).toEqual([0]);
  });

  it("stops when the conversation is gone", async () => {
    const { done } = follow([{ status: "not_found" }]);

    await expect(done).resolves.toEqual({ kind: "gone" });
  });

  it("stops without reading once the panel is unmounted", async () => {
    const open = vi.fn<FollowDeps["open"]>();

    const done = followExchange(
      { conversationId: "c1", exchangeId: "e1" },
      { open, wait: () => Promise.resolve(), alive: () => false },
    );

    await expect(done).resolves.toEqual({ kind: "stopped" });
    expect(open).not.toHaveBeenCalled();
  });
});
