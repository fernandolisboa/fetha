import { sessionDateSchema, type AnalysisFact, type SessionDate } from "@fetha/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@/db/client";

import type { PastAnsweredExchange, ReserveQuestionResult } from "./chat-repository";
import {
  askChat,
  MAX_REPLAY_CHARS,
  QUESTION_DEADLINE_MS,
  replayHistory,
  type AskChatDeps,
  type ChatRepositoryPort,
} from "./chat-service";
import type {
  ChatCallUsage,
  ChatModelInput,
  ChatModelRequest,
  ChatModelStep,
} from "./model-client";
import type { ChatToolDefinition, ChatToolOutcome, PricedStructure } from "./tools/tool";
import type { AskChatBody, ChatExchange, ChatStreamEvent, ChatToolName } from "./types";

const session = (value: string): SessionDate => sessionDateSchema.parse(value);
const NOW = new Date("2026-12-22T15:00:00Z");

const usage: ChatCallUsage = {
  model: "claude-sonnet-5-6",
  inputTokens: 10,
  cachedInputTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 5,
  estimatedCostUsd: "0.01",
};

const reply = (text: string): ChatModelStep => ({ kind: "reply", text, usage });
const callTools = (...calls: [string, unknown][]): ChatModelStep => ({
  kind: "tool_calls",
  calls: calls.map(([name, input], index) => ({ id: `call-${String(index)}`, name, input })),
  usage,
});

function tool(
  name: ChatToolName,
  run: (input: unknown) => ChatToolOutcome | Promise<ChatToolOutcome>,
): ChatToolDefinition {
  return {
    name,
    description: name,
    inputSchema: { type: "object" },
    run: async (_context, input) => run(input),
  };
}

const read = (facts: AnalysisFact, structure: PricedStructure | null = null): ChatToolOutcome => ({
  ok: true,
  ticker: "PETR4",
  facts,
  readsMarketData: true,
  structure,
});

const readAsset = tool("read_asset", () => read({ close: "R$ 38,42", session: "21/12/2026" }));

interface Setup {
  steps?: (ChatModelStep | (() => ChatModelStep))[];
  tools?: ChatToolDefinition[];
  history?: PastAnsweredExchange[];
  newestClose?: string;
  reserve?: ReserveQuestionResult;
  subjectKnown?: boolean;
  modelStatus?: "own_key_missing" | "own_key_unreadable" | "model_unavailable";
  clock?: () => Date;
}

function setup(options: Setup = {}) {
  const requests: ChatModelRequest[] = [];
  const inputs: ChatModelInput[] = [];
  const events: ChatStreamEvent[] = [];
  const recorded: ChatCallUsage[] = [];
  const logged: string[] = [];
  const settled: Parameters<ChatRepositoryPort["settle"]>[0][] = [];
  const steps = [...(options.steps ?? [reply("Tudo certo.")])];
  const summary = {
    id: "conversation-1",
    title: "t",
    subject: { kind: "asset" as const, ticker: "PETR4" },
    lastAskedAt: NOW,
  };
  const exchange = (): ChatExchange => ({
    id: "exchange-1",
    question: "q",
    askedAt: NOW,
    state: { status: "pending" },
  });
  const reserve = vi.fn<ChatRepositoryPort["reserve"]>(() =>
    Promise.resolve(
      options.reserve ?? {
        status: "ok",
        conversation: summary,
        exchangeId: "exchange-1",
        usageId: "usage-1",
      },
    ),
  );
  const repository: ChatRepositoryPort = {
    findConversation: (id) => Promise.resolve(id === summary.id ? summary : null),
    reserve,
    answeredExchanges: () => Promise.resolve(options.history ?? []),
    recordCall: (_id, call) => {
      recorded.push(call);
      return Promise.resolve();
    },
    settle: (input) => {
      settled.push(input);
      return Promise.resolve(true);
    },
    getConversation: () =>
      Promise.resolve({
        summary,
        exchanges: [exchange()],
        estimatedCostUsd: "0.01",
        lastModelOptionId: null,
      }),
    quota: () => Promise.resolve({ used: 1, cap: 300 }),
  };
  const deps: AskChatDeps = {
    db: null as unknown as Database,
    repository,
    readSubject: (subject) =>
      Promise.resolve(
        options.subjectKnown === false
          ? null
          : {
              subject: { ...subject, underlying: subject.ticker },
              newestClose: session(options.newestClose ?? "2026-12-21"),
            },
      ),
    openModel: () =>
      Promise.resolve(
        options.modelStatus
          ? { status: options.modelStatus }
          : {
              status: "ok",
              client: {
                open(request) {
                  requests.push(request);
                  return {
                    next(input) {
                      inputs.push(input);
                      const step = steps.shift();
                      if (!step) throw new Error("the script ran out of steps");
                      return Promise.resolve(typeof step === "function" ? step() : step);
                    },
                  };
                },
              },
            },
      ),
    tools: options.tools ?? [readAsset],
    now: options.clock ?? (() => NOW),
    logToolFailure: (name) => logged.push(name),
  };
  const ask = (body: Partial<AskChatBody> = {}) =>
    askChat(
      deps,
      {
        conversationId: null,
        subject: { kind: "asset", ticker: "PETR4" },
        question: "Como está a PETR4?",
        modelId: "anthropic:sonnet",
        ...body,
      },
      (event) => events.push(event),
    );
  const outcome = () => {
    const [only] = settled;
    if (!only || settled.length !== 1) throw new Error("expected exactly one settle");
    return only;
  };
  return { ask, requests, inputs, events, recorded, logged, settled, outcome, reserve };
}

const past = (overrides: Partial<PastAnsweredExchange> = {}): PastAnsweredExchange => ({
  question: "Como fechou?",
  reply: "Fechou a R$ 38,42. Talvez chegue a R$ 41,00.",
  newestClose: session("2026-12-21"),
  reads: [{ tool: "read_asset", ticker: "PETR4", facts: { close: "R$ 38,42" } }],
  ...overrides,
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("askChat: a checked answer", () => {
  it("runs the tools, accepts a reply quoting them and settles it with what was read", async () => {
    const run = setup({
      steps: [
        callTools(["read_asset", { ticker: "PETR4" }]),
        reply("A PETR4 fechou a R$ 38,42 em 21/12/2026."),
      ],
    });
    await expect(run.ask()).resolves.toEqual({ status: "settled" });

    expect(run.outcome()).toMatchObject({
      status: "answered",
      reply: "A PETR4 fechou a R$ 38,42 em 21/12/2026.",
      readMarketData: true,
      structure: null,
      facts: [{ tool: "read_asset", ticker: "PETR4" }],
    });
    expect(run.recorded).toHaveLength(2);
    expect(run.events.map((event) => event.type)).toEqual([
      "accepted",
      "progress",
      "progress",
      "progress",
      "settled",
    ]);
    expect(run.events.flatMap((event) => (event.type === "progress" ? [event] : []))).toEqual([
      { type: "progress", step: "thinking", ticker: null },
      { type: "progress", step: "read_asset", ticker: "PETR4" },
      { type: "progress", step: "checking", ticker: null },
    ]);
    expect(run.inputs[1]).toEqual({
      kind: "tool_results",
      finalAnswer: false,
      results: [
        {
          callId: "call-0",
          content: '{"close":"R$ 38,42","session":"21/12/2026"}',
          isError: false,
        },
      ],
    });
  });

  it("writes today and the newest close in the context of the question", async () => {
    const run = setup({ steps: [reply("Hoje é 22/12/2026; o último pregão é 21/12/2026.")] });
    await run.ask();
    expect(run.requests[0]?.messages.at(-1)?.text).toContain(
      '"today":"22/12/2026","newestClose":"21/12/2026"',
    );
    expect(run.outcome().status).toBe("answered");
  });

  it("answers a second question from the facts replayed with the first", async () => {
    const run = setup({
      history: [past()],
      steps: [reply("Os R$ 38,42 de que falei continuam valendo.")],
    });
    await run.ask({ conversationId: "conversation-1", question: "E agora?" });

    const [first, second, third] = run.requests[0]?.messages ?? [];
    expect(first?.text).toContain("<facts_read>");
    expect(first?.text).toContain("Como fechou?");
    expect(second).toEqual({ role: "assistant", text: past().reply });
    expect(third?.text).toContain("E agora?");
    expect(run.outcome()).toMatchObject({ status: "answered", facts: [], readMarketData: false });
  });

  it("accepts a figure the user typed in this or an earlier question", async () => {
    const run = setup({
      history: [past({ question: "E se cair a R$ 30,00?" })],
      steps: [reply("Os R$ 30,00 e os R$ 29,50 são números seus.")],
    });
    await run.ask({ conversationId: "conversation-1", question: "E a R$ 29,50?" });
    expect(run.outcome().status).toBe("answered");
  });

  it("keeps the structure of the last structure priced", async () => {
    const structure: PricedStructure = { underlying: "PETR4", structureId: "stock", legs: [] };
    const run = setup({
      tools: [
        tool("price_structure", (input) =>
          read({ max: "R$ 1,00" }, (input as { n: number }).n === 1 ? null : structure),
        ),
      ],
      steps: [
        callTools(["price_structure", { n: 1 }], ["price_structure", { n: 2 }]),
        reply("Ok."),
      ],
    });
    await run.ask();
    expect(run.outcome()).toMatchObject({ structure });
  });
});

describe("askChat: the figure check", () => {
  it("corrects once, naming the figures, and accepts the rewrite", async () => {
    const run = setup({ steps: [reply("Vale R$ 99,00."), reply("Não sei o valor.")] });
    await run.ask();

    const correction = run.inputs[1];
    expect(correction).toMatchObject({ kind: "correction" });
    expect(correction?.kind === "correction" && correction.text).toContain("99,00");
    expect(run.events).toContainEqual({ type: "progress", step: "correcting", ticker: null });
    expect(run.outcome()).toMatchObject({ status: "answered", reply: "Não sei o valor." });
  });

  it("ends as unverified after a second failure, keeping the rejected text nowhere", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const run = setup({ steps: [reply("Vale R$ 99,00."), reply("Vale R$ 98,00.")] });
    await run.ask();

    expect(run.outcome()).toMatchObject({ status: "failed", reason: "unverified" });
    expect(JSON.stringify([run.settled, run.events, log.mock.calls])).not.toMatch(/9[89],00/);
  });

  it.each([
    ["a past reply", "Talvez chegue a R$ 41,00."],
    ["a tool input", "O alvo é R$ 77,00."],
    ["a tool error", "O limite é R$ 88,00."],
  ])("does not trust a figure from %s", async (_source, text) => {
    const run = setup({
      history: [past()],
      tools: [tool("read_asset", () => ({ ok: false, error: "erro 88,00" }))],
      steps: [callTools(["read_asset", { target: "77,00" }]), reply(text), reply(text)],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "unverified" });
  });

  it("drops the facts of an exchange once a newer close exists", async () => {
    const run = setup({
      history: [past()],
      newestClose: "2026-12-22",
      steps: [reply("Fechou a R$ 38,42."), reply("Fechou a R$ 38,42.")],
    });
    await run.ask({ conversationId: "conversation-1" });

    const [first] = run.requests[0]?.messages ?? [];
    expect(first?.text).toContain('"factsExpired":true');
    expect(first?.text).not.toContain("<facts_read>");
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "unverified" });
  });
});

describe("replayHistory", () => {
  const sized = (mark: string, length: number) =>
    past({
      question: mark,
      reads: [{ tool: "read_asset", ticker: "PETR4", facts: { text: "a".repeat(length) } }],
    });
  const replay = (history: PastAnsweredExchange[]) => replayHistory(history, session("2026-12-21"));
  const withFacts = (history: PastAnsweredExchange[]) =>
    replay(history)
      .messages.filter((message) => message.role === "user")
      .map((message) => message.text.includes("<facts_read>"));

  it("drops the oldest facts down to half the budget once it is passed", () => {
    const history = ["um", "dois", "três", "quatro", "cinco"].map((mark) => sized(mark, 25_000));
    expect(withFacts(history.slice(0, 4))).toEqual([true, true, true, true]);
    expect(withFacts(history)).toEqual([false, false, false, true, true]);
    const { messages, known } = replay(history);
    expect(messages.reduce((sum, message) => sum + message.text.length, 0)).toBeLessThanOrEqual(
      MAX_REPLAY_CHARS / 2,
    );
    expect(known.filter((entry) => Array.isArray(entry))).toHaveLength(2);
  });

  it("keeps the earlier messages identical as the conversation grows, except at a drop", () => {
    const history = Array.from({ length: 30 }, (_, index) => sized(String(index), 11_000));
    const changedAt: number[] = [];
    for (let length = 1; length < history.length; length += 1) {
      const before = replay(history.slice(0, length)).messages;
      const after = replay(history.slice(0, length + 1)).messages.slice(0, before.length);
      if (JSON.stringify(after) !== JSON.stringify(before)) changedAt.push(length + 1);
    }
    expect(changedAt).toEqual([11, 17, 23, 29]);
  });
});

describe("askChat: failures", () => {
  it.each([
    ["refusal", { kind: "refusal", usage }, "refusal", 1],
    ["truncation", { kind: "truncated", usage }, "truncated", 1],
    ["an unusable reply", { kind: "unusable", usage }, "provider_error", 1],
    ["an empty reply", reply("  "), "provider_error", 1],
    ["an overlong reply", reply("a".repeat(6001)), "provider_error", 1],
    ["a rejected key", { kind: "error", reason: "key_rejected" }, "key_rejected", 0],
    ["a busy provider", { kind: "error", reason: "busy" }, "provider_busy", 0],
    ["a call timeout", { kind: "error", reason: "timeout" }, "timeout", 0],
    ["another error", { kind: "error", reason: "other" }, "provider_error", 0],
  ] as const)("settles %s with its reason", async (_name, step, reason, billed) => {
    const run = setup({ steps: [step] });
    await run.ask();
    expect(run.outcome()).toMatchObject({ status: "failed", reason });
    expect(run.recorded).toHaveLength(billed);
    expect(run.events.at(-1)?.type).toBe("settled");
  });

  it("stops at the overall deadline, keeping what was billed", async () => {
    let elapsed = 0;
    const run = setup({
      clock: () => new Date(NOW.getTime() + elapsed),
      steps: [
        () => {
          elapsed = QUESTION_DEADLINE_MS;
          return callTools(["read_asset", {}]);
        },
      ],
    });
    await run.ask();
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "timeout" });
    expect(run.recorded).toHaveLength(1);
  });

  it("settles as provider_error when something throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const run = setup({
      steps: [
        () => {
          throw new Error("boom");
        },
      ],
    });
    await run.ask();
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "provider_error" });
  });

  it("can be asked again after a failure, which is not replayed", async () => {
    const run = setup({ steps: [{ kind: "error", reason: "busy" }] });
    await run.ask();
    const again = setup({ history: [], steps: [reply("Pronto.")] });
    await again.ask({ conversationId: "conversation-1" });
    expect(again.outcome().status).toBe("answered");
    expect(again.requests[0]?.messages).toHaveLength(1);
  });
});

describe("askChat: tool limits", () => {
  it("asks for the final answer after six rounds", async () => {
    const run = setup({
      steps: [...Array.from({ length: 6 }, () => callTools(["read_asset", {}])), reply("Ok.")],
    });
    await run.ask();
    expect(
      run.inputs.flatMap((input) => (input.kind === "tool_results" ? [input.finalAnswer] : [])),
    ).toEqual([false, false, false, false, false, true]);
    expect(run.outcome().status).toBe("answered");
  });

  it("gives up on a model that calls tools after being told to answer", async () => {
    const run = setup({
      steps: Array.from({ length: 7 }, () => callTools(["read_asset", {}])),
    });
    await run.ask();
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "provider_error" });
  });

  it("answers an error to the calls over sixteen, without running them", async () => {
    const spy = vi.fn(() => read({ close: "R$ 1,00" }));
    const run = setup({
      tools: [tool("read_asset", spy)],
      steps: [
        callTools(...Array.from({ length: 18 }, (): [string, unknown] => ["read_asset", {}])),
        reply("Ok."),
      ],
    });
    await run.ask();
    expect(spy).toHaveBeenCalledTimes(16);
    const results = run.inputs[1];
    expect(results).toMatchObject({ finalAnswer: true });
    expect(
      results?.kind === "tool_results" && results.results.filter((result) => result.isError),
    ).toHaveLength(2);
  });

  it("answers fixed errors for an unknown tool and one that throws, logging only its name", async () => {
    const run = setup({
      tools: [
        tool("read_asset", () => {
          throw new Error("secret detail");
        }),
      ],
      steps: [callTools(["buy_stock", {}], ["read_asset", {}]), reply("Ok.")],
    });
    await run.ask();
    const results = run.inputs[1];
    expect(results?.kind === "tool_results" && results.results).toEqual([
      { callId: "call-0", content: "Essa ferramenta não existe.", isError: true },
      { callId: "call-1", content: "Não foi possível ler esses dados agora.", isError: true },
    ]);
    expect(run.logged).toEqual(["read_asset"]);
  });

  it("runs the calls of one round in parallel", async () => {
    const started: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run = setup({
      tools: [
        tool("read_asset", async (input) => {
          started.push((input as { id: string }).id);
          if (started.length === 2) release();
          await gate;
          return read({});
        }),
      ],
      steps: [callTools(["read_asset", { id: "a" }], ["read_asset", { id: "b" }]), reply("Ok.")],
    });
    await run.ask();
    expect(started).toEqual(["a", "b"]);
  });
});

describe("askChat: refusals", () => {
  it.each([
    ["an unknown conversation", {}, { conversationId: "someone-else" }, "not_found"],
    ["an unknown ticker", { subjectKnown: false }, {}, "not_found"],
    ["a missing key", { modelStatus: "own_key_missing" }, {}, "own_key_missing"],
    ["an unreadable key", { modelStatus: "own_key_unreadable" }, {}, "own_key_unreadable"],
    ["a model not offered", { modelStatus: "model_unavailable" }, {}, "model_unavailable"],
    ["the monthly cap", { reserve: { status: "cap_reached" } }, {}, "cap_reached"],
    ["a question in flight", { reserve: { status: "busy" } }, {}, "busy"],
    ["a full conversation", { reserve: { status: "conversation_full" } }, {}, "conversation_full"],
  ] as const)("refuses %s without asking anything", async (_name, options, body, code) => {
    const run = setup(options);
    await expect(run.ask(body)).resolves.toEqual({ status: "refused", code });
    expect(run.events).toEqual([]);
    expect(run.requests).toEqual([]);
    expect(run.settled).toEqual([]);
  });
});
