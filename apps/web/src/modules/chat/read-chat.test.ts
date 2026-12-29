import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchChatConversation, fetchChatPanel } from "./read-chat";
import type { ChatConversation, ChatConversationSummary, ChatPanelData } from "./types";

const at = new Date("2026-12-22T13:00:00.000Z");
const summary = {
  id: "c1",
  title: "Conversa",
  subject: { kind: "asset", ticker: "PETR4" },
  lastAskedAt: at,
} as const;

function answer(body: unknown, status = 200) {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("chat reads", () => {
  it("revives the dates of the panel", async () => {
    const panel: ChatPanelData = {
      conversations: [summary],
      quota: { used: 1, cap: 300 },
      status: "ready",
      models: [{ id: "m", label: "M" }],
      defaultModelId: "m",
    };
    answer(panel);
    await expect(fetchChatPanel()).resolves.toEqual(panel);
  });

  it("revives the dates of a conversation", async () => {
    const conversation: ChatConversation = {
      ...summary,
      exchanges: [{ id: "e1", question: "Como?", askedAt: at, state: { status: "pending" } }],
      cost: { estimatedUsd: null, partial: false },
      modelOptionId: null,
    };
    answer(conversation);
    await expect(fetchChatConversation("c1")).resolves.toEqual({ status: "ok", conversation });
  });

  it("reads a stored draft that lost its legs, in the panel and in a conversation", async () => {
    const unreadable: ChatConversationSummary = {
      ...summary,
      subject: { kind: "draft_operation", ticker: "PETR4", draft: { legs: [], recipeId: null } },
    };
    const panel: ChatPanelData = {
      conversations: [unreadable],
      quota: { used: 1, cap: 300 },
      status: "own_key_missing",
    };
    answer(panel);
    await expect(fetchChatPanel()).resolves.toEqual(panel);
    const conversation: ChatConversation = {
      ...unreadable,
      exchanges: [],
      cost: { estimatedUsd: null, partial: false },
      modelOptionId: null,
    };
    answer(conversation);
    await expect(fetchChatConversation("c1")).resolves.toEqual({ status: "ok", conversation });
  });

  it("reads a 404 as a conversation that is not there", async () => {
    answer({ status: "not_found" }, 404);
    await expect(fetchChatConversation("c1")).resolves.toEqual({ status: "not_found" });
  });

  it("fails on any other refusal and on a date that is not one", async () => {
    answer({}, 500);
    await expect(fetchChatPanel()).rejects.toThrow();
    answer({ ...summary, lastAskedAt: "ontem", exchanges: [], cost: null, modelOptionId: null });
    await expect(fetchChatConversation("c1")).rejects.toThrow();
  });
});
