import { quantitySchema, tickerSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import {
  initialPanelState,
  panelReducer,
  panelView,
  type PanelEvent,
  type PanelState,
} from "./panel-state";
import { MAX_QUESTION_CHARS } from "./types";
import type { ChatConversation, ChatExchange, ChatPanelData, ChatSubject } from "./types";

const petr: ChatSubject = { kind: "asset", ticker: "PETR4" };
const vale: ChatSubject = { kind: "asset", ticker: "VALE3" };
const at = new Date("2026-12-22T13:00:00Z");

const summary = (id: string, subject: ChatSubject, hour = 10) => ({
  id,
  title: `Conversa ${id}`,
  subject,
  lastAskedAt: new Date(Date.UTC(2026, 11, 20, hour)),
});

const panel: ChatPanelData = {
  status: "ready",
  conversations: [summary("vale", vale, 12), summary("petr", petr, 9)],
  quota: { used: 12, cap: 300 },
  models: [
    { id: "anthropic:sonnet", label: "Claude Sonnet" },
    { id: "anthropic:opus", label: "Claude Opus" },
  ],
  defaultModelId: "anthropic:sonnet",
};

const answered: ChatExchange = {
  id: "e1",
  question: "Como está?",
  askedAt: at,
  state: {
    status: "answered",
    effort: "medium",
    reply: "Fechou em R$ 38,42.",
    model: "claude-sonnet-5-6",
    reads: [{ tool: "read_asset", ticker: "PETR4" }],
    sessions: [],
    web: { queries: [], sources: [] },
    assumedPrices: [],
    builder: null,
  },
};

const conversation = (id: string, exchanges: ChatExchange[]): ChatConversation => ({
  ...summary(id, id === "vale" ? vale : petr),
  exchanges,
  cost: { estimatedUsd: "0.030000", partial: false },
  modelOptionId: "anthropic:opus",
});

function run(events: PanelEvent[], from: PanelState = initialPanelState(petr)): PanelState {
  return events.reduce(panelReducer, from);
}

const open: PanelEvent[] = [{ type: "opened" }, { type: "panel_loaded", data: panel }];
const ask: PanelEvent[] = [
  { type: "draft_changed", value: " Como está? " },
  { type: "asked", localId: "local-1", question: "Como está?", at },
];
const accepted: PanelEvent = {
  type: "accepted",
  localId: "local-1",
  exchangeId: "e1",
  conversation: summary("new", petr, 15),
};

describe("opening the panel", () => {
  it("starts a new conversation about the subject on screen with the default model", () => {
    const state = run(open);

    expect(state.conversationId).toBeNull();
    expect(state.subject).toEqual(petr);
    expect(state.modelId).toBe("anthropic:sonnet");
    expect(panelView(state).title).toBe("Nova conversa");
  });

  it("lists past conversations about the ticker on screen first", () => {
    expect(panelView(run(open)).history.map((item) => item.id)).toEqual(["petr", "vale"]);
  });

  it("drops a finished conversation when reopened", () => {
    const state = run([
      ...open,
      { type: "conversation_opening", id: "petr" },
      { type: "conversation_opened", conversation: conversation("petr", [answered]) },
      { type: "opened" },
    ]);

    expect(state.conversationId).toBeNull();
    expect(state.exchanges).toEqual([]);
  });

  it("keeps what was typed when closed and reopened", () => {
    const state = run([
      ...open,
      { type: "draft_changed", value: "Meio escrita" },
      { type: "opened" },
    ]);

    expect(state.draft).toBe("Meio escrita");
  });

  it.each<[string, PanelEvent[]]>([
    ["starting a new conversation", [{ type: "new_conversation" }]],
    ["opening a past conversation", [{ type: "conversation_opening", id: "vale" }]],
    [
      "a past conversation once opened",
      [
        { type: "conversation_opening", id: "vale" },
        { type: "conversation_opened", conversation: conversation("vale", [answered]) },
      ],
    ],
    [
      "a past conversation failing to open",
      [
        { type: "conversation_opening", id: "vale" },
        { type: "conversation_open_failed", id: "vale", code: "open_failed" },
      ],
    ],
    [
      "deleting the open conversation",
      [
        { type: "conversation_opening", id: "vale" },
        { type: "conversation_opened", conversation: conversation("vale", [answered]) },
        { type: "deleted", id: "vale" },
      ],
    ],
  ])("keeps what was typed when %s", (_, events) => {
    const state = run([...open, { type: "draft_changed", value: "Meio escrita" }, ...events]);

    expect(state.draft).toBe("Meio escrita");
  });

  it("still replaces an untouched suggestion after another conversation is opened", () => {
    const state = run([
      ...open,
      { type: "question_suggested", question: "E o suporte?" },
      { type: "conversation_opening", id: "petr" },
      { type: "conversation_opened", conversation: conversation("petr", [answered]) },
      { type: "question_suggested", question: "E o rompimento?" },
    ]);

    expect(state.draft).toBe("E o rompimento?");
  });

  it("keeps the conversation whose question is still in flight when reopened", () => {
    const state = run([...open, ...ask, accepted, { type: "opened" }]);

    expect(state.conversationId).toBe("new");
    expect(state.exchanges).toHaveLength(1);
  });
});

describe("asking a question", () => {
  it("shows it as pending, clears the composer and blocks another", () => {
    const state = run([...open, ...ask]);

    expect(state.draft).toBe("");
    expect(state.exchanges[0]?.state.status).toBe("pending");
    expect(panelView(state).pending).toBe(true);
    expect(panelView({ ...state, draft: "outra" }).canSend).toBe(false);
  });

  it("takes the server ids and title when accepted", () => {
    const state = run([...open, ...ask, accepted]);

    expect(state.conversationId).toBe("new");
    expect(state.exchanges[0]?.id).toBe("e1");
    expect(panelView(state).title).toBe("Conversa new");
    expect(state.conversations.map((item) => item.id)).toEqual(["new", "vale", "petr"]);
  });

  it("collects progress steps without repeating the last one", () => {
    const step = { type: "progressed", exchangeId: "e1" } as const;
    const state = run([
      ...open,
      ...ask,
      accepted,
      { ...step, step: "thinking", ticker: null },
      { ...step, step: "thinking", ticker: null },
      { ...step, step: "price_structure", ticker: "PETR4" },
    ]);

    expect(state.progress.e1).toEqual([
      { step: "thinking", ticker: null },
      { step: "price_structure", ticker: "PETR4" },
    ]);
  });

  it("replaces the pending exchange with the settled one and updates cost and quota", () => {
    const state = run([
      ...open,
      ...ask,
      accepted,
      {
        type: "settled",
        exchange: answered,
        cost: { estimatedUsd: "0.030000", partial: false },
        quota: { used: 13, cap: 300 },
      },
    ]);

    expect(state.exchanges).toEqual([answered]);
    expect(state.cost).toEqual({ estimatedUsd: "0.030000", partial: false });
    expect(state.quota).toEqual({ used: 13, cap: 300 });
    expect(panelView(state).pending).toBe(false);
  });

  it("keeps another conversation untouched when a question settles behind it", () => {
    const state = run([
      ...open,
      ...ask,
      accepted,
      { type: "new_conversation" },
      {
        type: "settled",
        exchange: answered,
        cost: { estimatedUsd: "0.030000", partial: false },
        quota: { used: 13, cap: 300 },
      },
    ]);

    expect(state.exchanges).toEqual([]);
    expect(state.cost).toBeNull();
    expect(state.quota?.used).toBe(13);
  });

  it("gives the question back and names the reason when refused", () => {
    const state = run([...open, ...ask, { type: "refused", localId: "local-1", code: "busy" }]);

    expect(state.exchanges).toEqual([]);
    expect(state.draft).toBe("Como está?");
    expect(state.notice).toBe("busy");
  });

  it("switches to the key setup state when the key is refused", () => {
    const state = run([
      ...open,
      ...ask,
      { type: "refused", localId: "local-1", code: "own_key_missing" },
    ]);

    expect(state.setup).toBe("own_key_missing");
    expect(panelView(state).blocked).toBe("own_key_missing");
  });

  it("gives the question back when it could not be sent", () => {
    const state = run([...open, ...ask, { type: "send_failed", localId: "local-1" }]);

    expect(state.draft).toBe("Como está?");
    expect(state.notice).toBe("send_failed");
  });

  it("keeps a question whose answer could not be read back pending, not failed", () => {
    const lost = run([...open, ...ask, accepted, { type: "lost", exchangeId: "e1" }]);

    expect(lost.lost.e1).toBe(true);
    expect(lost.exchanges[0]?.state).toEqual({ status: "pending" });
    expect(run([{ type: "following", exchangeId: "e1" }], lost).lost.e1).toBeUndefined();
  });

  it("puts a failed question back on retry", () => {
    expect(run([...open, { type: "retry", question: "Como está?" }]).draft).toBe("Como está?");
  });

  it("joins a retried question to what is already typed, without repeating it", () => {
    const retry: PanelEvent = { type: "retry", question: "Como está?" };
    const typing = (value: string) => run([...open, { type: "draft_changed", value }, retry]).draft;

    expect(typing("Antes disso")).toBe("Antes disso\nComo está?");
    expect(typing("  \n ")).toBe("Como está?");
    expect(typing("Como está? Explique.")).toBe("Como está? Explique.");
  });

  it("replaces a suggestion nobody edited on retry", () => {
    const state = run([
      ...open,
      { type: "question_suggested", question: "E o suporte?" },
      { type: "retry", question: "Como está?" },
    ]);

    expect(state.draft).toBe("Como está?");
    expect(state.suggestion).toBeNull();
  });

  it("joins a retried question even past the limit, so the composer can say it is too long", () => {
    const long = "a".repeat(MAX_QUESTION_CHARS - 5);
    const state = run([
      ...open,
      { type: "draft_changed", value: long },
      { type: "retry", question: "Como está?" },
    ]);

    expect(state.draft).toBe(`${long}\nComo está?`);
  });

  it("merges a refetched conversation only when it is the one on screen", () => {
    const refetched = conversation("new", [answered]);
    const shown = run([...open, ...ask, accepted, { type: "refetched", conversation: refetched }]);
    const hidden = run([
      ...open,
      { type: "new_conversation" },
      { type: "refetched", conversation: refetched },
    ]);

    expect(shown.exchanges).toEqual([answered]);
    expect(hidden.exchanges).toEqual([]);
  });
});

describe("reopening a past conversation", () => {
  const openVale: PanelEvent[] = [
    ...open,
    { type: "conversation_opening", id: "vale" },
    { type: "conversation_opened", conversation: conversation("vale", [answered]) },
  ];

  it("restores exchanges, cost and model", () => {
    const state = run(openVale);

    expect(state.exchanges).toEqual([answered]);
    expect(state.modelId).toBe("anthropic:opus");
    expect(panelView(state).cost).toBe("≈ US$ 0,03");
  });

  it("flags that it is about another subject", () => {
    expect(panelView(run(openVale)).foreign).toEqual(vale);
    expect(panelView(run(openVale)).aboutScreen).toBe(false);
    expect(panelView(run(open)).foreign).toBeNull();
  });

  it("ignores an answer that arrives after a new conversation was started", () => {
    const state = run([
      ...open,
      { type: "conversation_opening", id: "vale" },
      { type: "new_conversation" },
      { type: "conversation_opened", conversation: conversation("vale", [answered]) },
    ]);

    expect(state.conversationId).toBeNull();
    expect(state.exchanges).toEqual([]);
  });

  it("renames it in the header and the list", () => {
    const state = run([...openVale, { type: "renamed", id: "vale", title: "Vale" }]);

    expect(panelView(state).title).toBe("Vale");
    expect(state.conversations.find((item) => item.id === "vale")?.title).toBe("Vale");
  });

  it("goes back to a new conversation when the open one is deleted", () => {
    const state = run([...openVale, { type: "deleted", id: "vale" }]);

    expect(state.conversationId).toBeNull();
    expect(state.subject).toEqual(petr);
    expect(state.conversations.map((item) => item.id)).toEqual(["petr"]);
  });
});

describe("the web search switch", () => {
  const on: PanelEvent = { type: "web_search_toggled", on: true };

  it("starts off", () => {
    expect(run(open).webSearch).toBe(false);
  });

  it("stays on between the questions of one conversation", () => {
    const state = run([
      ...open,
      on,
      ...ask,
      accepted,
      {
        type: "settled",
        exchange: answered,
        cost: { estimatedUsd: "0.030000", partial: false },
        quota: { used: 13, cap: 300 },
      },
    ]);

    expect(state.webSearch).toBe(true);
  });

  it("can be turned off again", () => {
    expect(run([...open, on, { type: "web_search_toggled", on: false }]).webSearch).toBe(false);
  });

  it("stays on when the panel is reopened on a question still in flight", () => {
    expect(run([...open, on, ...ask, accepted, { type: "opened" }]).webSearch).toBe(true);
  });

  it.each<[string, PanelEvent[]]>([
    ["a new conversation", [{ type: "new_conversation" }]],
    ["a past conversation being opened", [{ type: "conversation_opening", id: "petr" }]],
    [
      "a past conversation once opened",
      [
        { type: "conversation_opening", id: "petr" },
        { type: "web_search_toggled", on: true },
        { type: "conversation_opening", id: "vale" },
        { type: "conversation_opened", conversation: conversation("vale", [answered]) },
      ],
    ],
    ["the panel reopened", [{ type: "opened" }]],
  ])("is off again on %s", (_, events) => {
    expect(run([...open, on, ...events]).webSearch).toBe(false);
  });
});

describe("operations on screen", () => {
  const held = (id: string): ChatSubject => ({ kind: "held_operation", ticker: "PETR4", id });
  const draft = (quantity: number): ChatSubject => ({
    kind: "draft_operation",
    ticker: "PETR4",
    draft: {
      legs: [
        {
          role: "stock",
          side: "buy",
          ticker: tickerSchema.parse("PETR4"),
          quantity: quantitySchema.parse(quantity),
        },
      ],
      recipeId: null,
    },
  });
  const stored = (subject: ChatSubject): ChatConversation => ({
    ...conversation("petr", [answered]),
    subject,
  });
  const reopen = (screen: ChatSubject, subject: ChatSubject) =>
    run(
      [
        ...open,
        { type: "conversation_opening", id: "petr" },
        { type: "conversation_opened", conversation: stored(subject) },
      ],
      initialPanelState(screen),
    );

  it("tells apart two operations on one ticker", () => {
    const view = panelView(reopen(held("a"), held("b")));

    expect(view.aboutScreen).toBe(false);
    expect(view.foreign).toEqual(held("b"));
  });

  it("puts the draft on screen in the place of the one a conversation kept", () => {
    expect(reopen(draft(200), draft(100)).subject).toEqual(draft(200));
  });

  it("follows the legs on screen without losing the conversation", () => {
    const state = run(
      [{ type: "screen_changed", screen: draft(300) }],
      reopen(draft(100), draft(100)),
    );

    expect(state.conversationId).toBe("petr");
    expect(state.exchanges).toEqual([answered]);
    expect(state.subject).toEqual(draft(300));
    expect(state.screen).toEqual(draft(300));
  });

  it("leaves a conversation about something else alone when the legs change", () => {
    const state = run([{ type: "screen_changed", screen: draft(300) }], reopen(draft(100), vale));

    expect(state.subject).toEqual(vale);
    expect(state.screen).toEqual(draft(300));
  });
});

describe("limits and cost", () => {
  it("blocks a full conversation", () => {
    const exchanges = Array.from({ length: 30 }, (_, index) => ({
      ...answered,
      id: `e${String(index)}`,
    }));
    const state = run([
      ...open,
      { type: "conversation_opening", id: "petr" },
      { type: "conversation_opened", conversation: conversation("petr", exchanges) },
      { type: "draft_changed", value: "mais uma" },
    ]);

    expect(panelView(state).blocked).toBe("conversation_full");
    expect(panelView(state).canSend).toBe(false);
  });

  it("blocks once the month's questions are used up", () => {
    const state = run([
      { type: "opened" },
      { type: "panel_loaded", data: { ...panel, quota: { used: 300, cap: 300 } } },
    ]);

    expect(panelView(state).blocked).toBe("cap_reached");
  });

  it.each([
    ["0.030000", false, "≈ US$ 0,03"],
    ["1.256000", false, "≈ US$ 1,26"],
    ["0.004000", false, "menos de US$ 0,01"],
    ["0", false, "≈ US$ 0,00"],
    ["0.038000", true, "pelo menos US$ 0,03"],
    ["0.004000", true, null],
    [null, true, null],
    [null, false, null],
  ])("shows %s (partial: %s) as %s", (estimatedUsd, partial, shown) => {
    expect(panelView({ ...run(open), cost: { estimatedUsd, partial } }).cost).toBe(shown);
  });

  it("shows no cost before any question", () => {
    expect(panelView(run(open)).cost).toBeNull();
  });

  it("does not send an empty or too long question", () => {
    expect(panelView(run([...open, { type: "draft_changed", value: "  " }])).canSend).toBe(false);
    expect(
      panelView(run([...open, { type: "draft_changed", value: "a".repeat(2001) }])).canSend,
    ).toBe(false);
    expect(panelView(run([...open, { type: "draft_changed", value: "a" }])).canSend).toBe(true);
  });
});

describe("a suggested question", () => {
  const suggested: PanelEvent = { type: "question_suggested", question: "E o rompimento?" };
  const typed = (value: string): PanelEvent => ({ type: "draft_changed", value });
  const openVale: PanelEvent[] = [
    { type: "conversation_opening", id: "vale" },
    { type: "conversation_opened", conversation: conversation("vale", [answered]) },
  ];

  it("goes into an empty draft and asks nothing", () => {
    const state = run([...open, suggested]);

    expect(state.draft).toBe("E o rompimento?");
    expect(state.exchanges).toEqual([]);
  });

  it("is added on a new line after a draft", () => {
    expect(run([...open, typed("Antes disso"), suggested]).draft).toBe(
      "Antes disso\nE o rompimento?",
    );
  });

  it("replaces an earlier suggestion left as it came, even after the panel was closed", () => {
    const other: PanelEvent = { type: "question_suggested", question: "E o suporte?" };

    expect(run([...open, other, ...open, suggested]).draft).toBe("E o rompimento?");
    expect(run([...open, other, typed("E o suporte? Explique."), suggested]).draft).toBe(
      "E o suporte? Explique.\nE o rompimento?",
    );
  });

  it("is not added twice", () => {
    expect(run([...open, suggested, suggested]).draft).toBe("E o rompimento?");
  });

  it("leaves a draft it would not fit in", () => {
    const long = "a".repeat(MAX_QUESTION_CHARS - 5);

    expect(run([...open, typed(long), suggested]).draft).toBe(long);
  });

  it("starts a blank conversation when the open one is about another ticker", () => {
    const state = run([...open, ...openVale, typed("Rascunho"), suggested]);

    expect(state.conversationId).toBeNull();
    expect(state.subject).toEqual(petr);
    expect(state.exchanges).toEqual([]);
    expect(state.draft).toBe("Rascunho\nE o rompimento?");
  });

  it("stays in a conversation about another ticker while a question is in flight", () => {
    const pending: ChatExchange = { ...answered, state: { status: "pending" } };
    const state = run([
      ...open,
      { type: "conversation_opening", id: "vale" },
      { type: "conversation_opened", conversation: conversation("vale", [pending]) },
      suggested,
    ]);

    expect(state.conversationId).toBe("vale");
    expect(state.draft).toBe("E o rompimento?");
  });
});
