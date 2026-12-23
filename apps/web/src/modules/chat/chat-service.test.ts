import {
  decimalStringSchema,
  sessionDateSchema,
  type AnalysisFact,
  type SessionDate,
} from "@fetha/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@/db/client";

import type { PastAnsweredExchange, ReserveQuestionResult } from "./chat-repository";
import {
  askChat,
  MAX_REPLAY_CHARS,
  CHAT_LIMITS,
  replayHistory,
  type AskChatDeps,
  type ChatRepositoryPort,
} from "./chat-service";
import type {
  ChatCallUsage,
  ChatModelInput,
  ChatModelRequest,
  ChatModelStep,
  WebSearchStep,
  WebSearchUsage,
} from "./model-client";
import type {
  ChatToolContext,
  ChatToolDefinition,
  ChatToolOutcome,
  PricedStructure,
} from "./tools/tool";
import type {
  AskChatBody,
  ChatAssumedPrice,
  ChatExchange,
  ChatStreamEvent,
  ChatSubject,
  ChatToolName,
} from "./types";

const session = (value: string): SessionDate => sessionDateSchema.parse(value);
const NOW = new Date("2026-12-22T15:00:00Z");

const usage: ChatCallUsage = {
  model: "claude-sonnet-5-6",
  uncachedInputTokens: 10,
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
  run: (input: unknown, context: ChatToolContext) => ChatToolOutcome | Promise<ChatToolOutcome>,
): ChatToolDefinition {
  return {
    name,
    description: name,
    inputSchema: { type: "object" },
    run: async (context, input) => run(input, context),
  };
}

const read = (
  facts: AnalysisFact,
  structure: PricedStructure | null = null,
  from = "2026-12-21",
  ticker = "PETR4",
): ChatToolOutcome => ({
  ok: true,
  ticker,
  facts,
  sessions: [{ ticker, session: session(from) }],
  assumedPrices: [],
  structure,
});

const at = (ticker: string, from: string) => ({ ticker, session: session(from) });

const readOf = (facts: AnalysisFact, ...sessions: ReturnType<typeof at>[]): ChatToolOutcome => ({
  ok: true,
  ticker: sessions[0]?.ticker ?? "PETR4",
  facts,
  sessions,
  assumedPrices: [],
  structure: null,
});

const structureOf = (name: string, ...options: string[]): PricedStructure => ({
  underlying: "PETR4",
  structureId: name,
  name,
  legs: options.map((ticker) => ({ role: "call", side: "buy", ticker, quantity: 100 })) as never,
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
  failingSettles?: number;
  search?: (query: string, timeoutMs: number) => WebSearchStep | Promise<WebSearchStep>;
  // The subject the conversation was stored with.
  stored?: ChatSubject;
  asked?: string[];
  // What `readSubject` says the tools would read about the subject now.
  state?: string;
}

function setup(options: Setup = {}) {
  const requests: ChatModelRequest[] = [];
  const inputs: ChatModelInput[] = [];
  const events: ChatStreamEvent[] = [];
  const recorded: ChatCallUsage[] = [];
  const logged: string[] = [];
  const settled: Parameters<ChatRepositoryPort["settle"]>[0][] = [];
  const timeouts: number[] = [];
  const queries: { query: string; timeoutMs: number }[] = [];
  const searchUsage: (WebSearchUsage | null)[] = [];
  const allowed: number[] = [];
  const askedUnder: Parameters<ChatRepositoryPort["questionsAskedUnder"]>[] = [];
  const read: ChatSubject[] = [];
  const steps = [...(options.steps ?? [reply("Tudo certo.")])];
  const summary = {
    id: "conversation-1",
    title: "t",
    subject: options.stored ?? { kind: "asset" as const, ticker: "PETR4" },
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
    questionsAskedUnder: (...args) => {
      askedUnder.push(args);
      return Promise.resolve(options.asked ?? []);
    },
    recordCall: (_id, call) => {
      recorded.push(call);
      return Promise.resolve();
    },
    recordWebSearch: (_id, usage) => {
      searchUsage.push(usage);
      return Promise.resolve();
    },
    recordTimeout: () => {
      timeouts.push(1);
      return Promise.resolve();
    },
    settle: (input) => {
      settled.push(input);
      return settled.length <= (options.failingSettles ?? 0)
        ? Promise.reject(new Error("jsonb refused the facts"))
        : Promise.resolve(true);
    },
    getConversation: () =>
      Promise.resolve({
        summary,
        exchanges: [exchange()],
        cost: { estimatedUsd: "0.01", partial: false },
        lastModelOptionId: null,
      }),
    quota: () => Promise.resolve({ used: 1, cap: 300 }),
  };
  const deps: AskChatDeps = {
    db: null as unknown as Database,
    repository,
    readSubject: (subject) => {
      read.push(subject);
      return Promise.resolve(
        options.subjectKnown === false
          ? null
          : {
              subject,
              facts: {
                kind: subject.kind,
                ticker:
                  subject.kind === "asset" || subject.kind === "option" ? subject.ticker : null,
                underlying: subject.ticker,
              },
              state: options.state ?? null,
              newestClose: session(options.newestClose ?? "2026-12-21"),
            },
      );
    },
    openModel: () =>
      Promise.resolve(
        options.modelStatus
          ? { status: options.modelStatus }
          : {
              status: "ok",
              webSearcher: {
                search: async (query, { timeoutMs }) => {
                  queries.push({ query, timeoutMs });
                  if (!options.search) throw new Error("no search scripted");
                  return options.search(query, timeoutMs);
                },
              },
              client: {
                open(request) {
                  requests.push(request);
                  return {
                    next(input, { timeoutMs }) {
                      inputs.push(input);
                      allowed.push(timeoutMs);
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
    identity: ["Maria Silva", "maria@example.com"],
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
        webSearch: false,
        effort: "medium",
        ...body,
      },
      (event) => events.push(event),
    );
  const outcome = () => {
    const [only] = settled;
    if (!only || settled.length !== 1) throw new Error("expected exactly one settle");
    return only;
  };
  return {
    ask,
    requests,
    inputs,
    events,
    recorded,
    logged,
    settled,
    outcome,
    reserve,
    timeouts,
    allowed,
    queries,
    searchUsage,
    askedUnder,
    read,
  };
}

const past = (overrides: Partial<PastAnsweredExchange> = {}): PastAnsweredExchange => ({
  question: "Como fechou?",
  reply: "Fechou a R$ 38,42. Talvez chegue a R$ 41,00.",
  newestClose: session("2026-12-21"),
  reads: [
    {
      tool: "read_asset",
      ticker: "PETR4",
      sessions: [at("PETR4", "2026-12-21")],
      facts: { close: "R$ 38,42" },
      assumedPrices: [],
    },
  ],
  webSearches: [],
  assumedPrices: [],
  subjectState: null,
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
      sessions: [{ ticker: "PETR4", session: "2026-12-21" }],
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
    expect(run.outcome()).toMatchObject({
      status: "answered",
      facts: [],
      sessions: [{ ticker: "PETR4", session: "2026-12-21" }],
    });
  });

  it("claims no replayed session for a reply with its own read that did not need them", async () => {
    const run = setup({
      history: [past()],
      tools: [tool("read_asset", () => read({ close: "R$ 9,00" }, null, "2026-08-03", "XPTO3"))],
      steps: [callTools(["read_asset", {}]), reply("A XPTO3 fechou a R$ 9,00.")],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome()).toMatchObject({ sessions: [at("XPTO3", "2026-08-03")] });
  });

  it("states the replayed sessions when the reply reads no market data and needs no figure", async () => {
    const run = setup({
      history: [past()],
      tools: [tool("read_filings_and_news", () => readOf({ news: [] }))],
      steps: [callTools(["read_filings_and_news", {}]), reply("Segue a mesma tendência.")],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome()).toMatchObject({ sessions: [at("PETR4", "2026-12-21")] });
  });

  const chain = readOf(
    {},
    at("PETR4", "2026-12-21"),
    at("PETRA30", "2026-08-03"),
    at("PETRA32", "2026-12-18"),
  );

  it.each([
    ["names one series", "A PETRA30 é pouco negociada.", [at("PETRA30", "2026-08-03")]],
    [
      "names two of them",
      "PETRA32 contra PETR4.",
      [at("PETR4", "2026-12-21"), at("PETRA32", "2026-12-18")],
    ],
    ["names none", "Há poucas séries.", [at("PETR4", "2026-12-21")]],
    ["only names a longer ticker", "Veja PETRA300.", [at("PETR4", "2026-12-21")]],
  ])("states the sessions of what a reply %s", async (_name, text, expected) => {
    const run = setup({
      tools: [tool("list_options", () => chain)],
      steps: [callTools(["list_options", {}]), reply(text), reply("Sem números.")],
    });
    await run.ask();
    const settled = run.outcome();
    expect(settled.sessions).toEqual(expected);
  });

  it("keeps the newest date of a ticker among this question's reads, and over a replayed one", async () => {
    const dates = ["2026-12-18", "2026-08-03"];
    const run = setup({
      history: [past()],
      tools: [
        tool("read_asset", (input) =>
          read({ close: "R$ 9,00" }, null, dates[(input as { n: number }).n]),
        ),
      ],
      steps: [
        callTools(["read_asset", { n: 1 }], ["read_asset", { n: 0 }]),
        reply("A PETR4 foi de R$ 38,42 a R$ 9,00."),
      ],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome().sessions).toEqual([at("PETR4", "2026-12-18")]);
  });

  it.each([
    ["names the first one's series", "Prefiro PETRA30 com PETRA32.", "alta"],
    ["names neither", "Prefiro a primeira.", "baixa"],
    ["names a longer ticker only", "Veja PETRA300 e PETRA320.", "baixa"],
  ])("stores the structure priced when the reply %s", async (_name, text, expected) => {
    const priced = [
      structureOf("alta", "PETRA30", "PETRA32"),
      structureOf("baixa", "PETRM30", "PETRM28"),
    ];
    const run = setup({
      tools: [tool("price_structure", (input) => read({}, priced[(input as { n: number }).n]))],
      steps: [
        callTools(["price_structure", { n: 0 }], ["price_structure", { n: 1 }]),
        reply(text.replace(/(\d{3})\b/g, "$1")),
        reply("Sem números."),
      ],
    });
    await run.ask();
    const settled = run.outcome();
    expect(settled.status === "answered" && settled.structure?.structureId).toBe(expected);
  });

  it.each([
    ["before", [0, 1]],
    ["after", [1, 0]],
  ])("prefers a structure with options to a stock-only one priced %s it", async (_when, order) => {
    const priced = [structureOf("alta", "PETRA30", "PETRA32"), structureOf("acao")];
    const run = setup({
      tools: [tool("price_structure", (input) => read({}, priced[(input as { n: number }).n]))],
      steps: [
        callTools(...order.map((n): [string, unknown] => ["price_structure", { n }])),
        reply("Fico com a primeira."),
      ],
    });
    await run.ask();
    const settled = run.outcome();
    expect(settled.status === "answered" && settled.structure?.structureId).toBe("alta");
  });

  it("keeps a stock-only structure when no other was priced", async () => {
    const run = setup({
      tools: [tool("price_structure", () => read({}, structureOf("acao")))],
      steps: [callTools(["price_structure", {}]), reply("Só a ação.")],
    });
    await run.ask();
    const settled = run.outcome();
    expect(settled.status === "answered" && settled.structure?.structureId).toBe("acao");
  });

  it("stores only well-formed facts, the ones the model was shown", async () => {
    const run = setup({
      tools: [tool("read_asset", () => read({ news: ["a\u0000b\ud800"] }))],
      steps: [callTools(["read_asset", {}]), reply("Ok\u0000.")],
    });
    await run.ask();
    expect(run.outcome()).toMatchObject({
      reply: "Ok.",
      facts: [{ facts: { news: ["ab\ufffd"] } }],
    });
    const sent = run.inputs[1];
    expect(sent?.kind === "tool_results" && sent.results[0]?.content).toBe('{"news":["ab\ufffd"]}');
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

  const staleRead = (ticker: string, from: string) => ({
    tool: "read_asset" as const,
    ticker,
    sessions: [at(ticker, from)],
    facts: { close: "R$ 9,00" },
  });

  it.each([
    ["the market closed again", {}, "2026-12-22"],
    ["a series had not traded", { reads: [...past().reads, staleRead("PETRA30", "2026-08-03")] }],
    ["another ticker was behind", { reads: [...past().reads, staleRead("XPTO3", "2026-12-18")] }],
    ["its close is unknown", { newestClose: null }],
  ] as const)(
    "leaves the facts out when %s",
    async (_name, overrides, market: string = "2026-12-21") => {
      const run = setup({
        history: [past(overrides as Partial<PastAnsweredExchange>)],
        newestClose: market,
        steps: [reply("Fechou a R$ 38,42."), reply("Fechou a R$ 38,42.")],
      });
      await run.ask({ conversationId: "conversation-1" });

      const [first] = run.requests[0]?.messages ?? [];
      expect(first?.text).toContain('"factsLeftOut":true');
      expect(first?.text).not.toContain("<facts_read>");
      expect(run.outcome()).toMatchObject({ status: "failed", reason: "unverified" });
    },
  );

  it("keeps the facts of an exchange that also read something with no session", async () => {
    const run = setup({
      history: [
        past({
          reads: [
            ...past().reads,
            {
              tool: "read_filings_and_news",
              ticker: "PETR4",
              sessions: [],
              facts: {},
              assumedPrices: [],
            },
          ],
        }),
      ],
      steps: [reply("Fechou a R$ 38,42.")],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome().status).toBe("answered");
  });

  it("keeps the facts of a read whose newest price is of that session, whatever else it lists", async () => {
    const run = setup({
      history: [
        past({
          reads: [
            {
              tool: "list_options",
              ticker: "PETR4",
              sessions: [at("PETR4", "2026-12-21"), at("PETRA30", "2026-08-03")],
              facts: { close: "R$ 38,42" },
              assumedPrices: [],
            },
          ],
        }),
      ],
      steps: [reply("Fechou a R$ 38,42.")],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome().status).toBe("answered");
  });

  it("stops telling the model to read in a correction once the tools are withheld", async () => {
    const texts = async (rounds: number) => {
      const run = setup({
        steps: [
          ...Array.from({ length: rounds }, () => callTools(["read_asset", {}])),
          reply("Vale R$ 99,00."),
          reply("Não sei."),
        ],
      });
      await run.ask();
      const correction = run.inputs.at(-1);
      return correction?.kind === "correction" ? correction.text : "";
    };
    expect(await texts(1)).toContain("Read the missing data with a tool");
    expect(await texts(6)).not.toContain("with a tool");
  });
});

describe("replayHistory", () => {
  const sized = (mark: string, length: number) =>
    past({
      question: mark,
      reads: [
        {
          tool: "read_asset",
          ticker: "PETR4",
          sessions: [at("PETR4", "2026-12-21")],
          facts: { text: "a".repeat(length) },
          assumedPrices: [],
        },
      ],
    });
  const replay = (history: PastAnsweredExchange[]) =>
    replayHistory(history, { newestClose: session("2026-12-21"), state: null });
  const withFacts = (history: PastAnsweredExchange[]) =>
    replay(history)
      .messages.filter((message) => message.role === "user")
      .map((message) => message.text.includes("<facts_read>"));

  it("drops the oldest facts down to half the budget once it is passed", () => {
    const history = ["um", "dois", "três", "quatro", "cinco"].map((mark) => sized(mark, 25_000));
    expect(withFacts(history.slice(0, 4))).toEqual([true, true, true, true]);
    expect(withFacts(history)).toEqual([false, false, false, true, true]);
    const { messages, facts } = replay(history);
    expect(messages.reduce((sum, message) => sum + message.text.length, 0)).toBeLessThanOrEqual(
      MAX_REPLAY_CHARS / 2,
    );
    expect(facts).toHaveLength(2);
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
          elapsed = CHAT_LIMITS.medium.questionDeadlineMs;
          return callTools(["read_asset", {}]);
        },
      ],
    });
    await run.ask();
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "timeout" });
    expect(run.recorded).toHaveLength(1);
  });

  it("counts a call that timed out, which may have been billed", async () => {
    const run = setup({ steps: [{ kind: "error", reason: "timeout" }] });
    await run.ask();
    expect(run.timeouts).toHaveLength(1);
    const busy = setup({ steps: [{ kind: "error", reason: "busy" }] });
    await busy.ask();
    expect(busy.timeouts).toHaveLength(0);
  });

  it.each([
    ["low", 100_000, 240_000],
    ["medium", 100_000, 240_000],
    ["high", 200_000, 480_000],
  ] as const)(
    "at %s effort gives each call at most %i ms of %i, and no more than what is left",
    async (effort, callTimeout, deadline) => {
      let elapsed = 0;
      const run = setup({
        clock: () => new Date(NOW.getTime() + elapsed),
        steps: [
          () => {
            elapsed = deadline - 5_000;
            return callTools(["read_asset", {}]);
          },
          reply("Ok."),
        ],
      });
      await run.ask({ effort });
      expect(run.allowed).toEqual([callTimeout, 5_000]);
    },
  );

  it("hands the effort to the model and keeps it with the question", async () => {
    const run = setup();
    await run.ask({ effort: "high" });
    expect(run.requests[0]?.effort).toBe("high");
    expect(run.reserve.mock.calls[0]?.[0].effort).toBe("high");
  });

  it("does not leave the exchange pending when storing the answer fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const run = setup({
      failingSettles: 1,
      steps: [callTools(["read_asset", {}]), reply("Fechou a R$ 38,42.")],
    });
    await expect(run.ask()).resolves.toEqual({ status: "settled" });
    expect(run.settled[1]).toMatchObject({
      status: "failed",
      reason: "provider_error",
      facts: [],
      sessions: [],
      webSearches: [],
    });
    expect(run.events.at(-1)?.type).toBe("settled");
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

const searched = (url = "https://www.b3.com.br/a"): WebSearchStep => ({
  kind: "found",
  usage: { searches: 1, estimatedCostUsd: "0.012", partial: false },
  pages: [
    {
      url,
      title: "Dividendos",
      updatedAt: null,
      passages: ["Dividendo de R$ 1,23 por ação."],
      notes: ["Houve anúncio."],
    },
  ],
});
const searchCall = (query: string): [string, unknown] => ["search_web", { query }];
const webOn = { webSearch: true };
const contentsOf = (input: ChatModelInput | undefined) =>
  input?.kind === "tool_results" ? input.results : [];

const storedSource = (id: string) => ({
  id,
  url: "https://www.b3.com.br/a",
  site: "b3.com.br",
  title: "Dividendos",
  updatedAt: null,
  passages: ["Dividendo de R$ 1,23 por ação."],
  notes: [],
});
const searchedBefore = (id = "w4") =>
  past({
    reply: `Dividendo de R$ 1,23 [${id}].`,
    webSearches: [{ query: "PETR4 dividendos", sources: [storedSource(id)] }],
  });

describe("askChat: web search", () => {
  it("offers no search and knows no such tool with the switch off", async () => {
    const run = setup({ steps: [callTools(searchCall("PETR4 dividendos")), reply("Ok.")] });
    await run.ask();
    expect(run.requests[0]?.questionTools).toEqual([]);
    expect(run.requests[0]?.tools.map((offered) => offered.name)).toEqual(["read_asset"]);
    expect(contentsOf(run.inputs[1])[0]).toMatchObject({
      content: "Essa ferramenta não existe.",
      isError: true,
    });
    expect(run.queries).toEqual([]);
  });

  it("searches with the switch on, and stores the query with the sources found", async () => {
    const run = setup({
      search: () => searched(),
      steps: [
        callTools(searchCall("PETR4 dividendos")),
        reply("Na web: dividendo de R$ 1,23 [w1]."),
      ],
    });
    await run.ask(webOn);

    expect(run.requests[0]?.questionTools.map((offered) => offered.name)).toEqual(["search_web"]);
    expect(run.queries).toEqual([{ query: "PETR4 dividendos", timeoutMs: 45_000 }]);
    expect(run.events).toContainEqual({ type: "progress", step: "searching_web", ticker: null });
    expect(run.searchUsage).toEqual([{ searches: 1, estimatedCostUsd: "0.012", partial: false }]);
    expect(contentsOf(run.inputs[1])[0]?.content).toContain('"id":"w1"');
    expect(contentsOf(run.inputs[1])[0]?.content).not.toContain("https://");
    expect(run.outcome()).toMatchObject({
      status: "answered",
      facts: [],
      webSearches: [{ query: "PETR4 dividendos", sources: [{ id: "w1" }] }],
    });
  });

  it("gives ids in the order asked, after the highest the conversation has", async () => {
    let release: () => void = () => undefined;
    const second = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run = setup({
      history: [searchedBefore("w4")],
      newestClose: "2026-12-22",
      search: async (query) => {
        if (query === "primeira") await second;
        else release();
        return searched(`https://www.b3.com.br/${query}`);
      },
      steps: [
        callTools(searchCall("primeira"), searchCall("segunda")),
        reply("Nada a destacar. [sem web]"),
      ],
    });
    await run.ask({ ...webOn, conversationId: "conversation-1" });
    expect(run.outcome()).toMatchObject({
      reply: "Nada a destacar.",
      webSearches: [
        { query: "primeira", sources: [{ id: "w5" }] },
        { query: "segunda", sources: [{ id: "w6" }] },
      ],
    });
  });

  it("refuses a leaking query without searching, and counts it as no search", async () => {
    const run = setup({
      search: () => searched(),
      steps: [
        callTools(searchCall("minhas 500 PETR4")),
        callTools(searchCall("alfa"), searchCall("beta"), searchCall("gama")),
        callTools(searchCall("delta")),
        reply("Nada. [sem web]"),
      ],
    });
    await run.ask(webOn);
    expect(run.queries.map(({ query }) => query)).toEqual(["alfa", "beta", "gama"]);
    expect(contentsOf(run.inputs[1])[0]).toMatchObject({ isError: true });
    expect(contentsOf(run.inputs[3])[0]?.content).toContain("Limite de buscas");
    const settled = run.outcome();
    expect(settled.status === "answered" && settled.webSearches.map(({ query }) => query)).toEqual([
      "alfa",
      "beta",
      "gama",
    ]);
  });

  it("bounds a search by what is left of the question", async () => {
    let elapsed = 0;
    const run = setup({
      clock: () => new Date(NOW.getTime() + elapsed),
      search: () => searched(),
      steps: [
        () => {
          elapsed = CHAT_LIMITS.medium.questionDeadlineMs - 3_000;
          return callTools(searchCall("PETR4"));
        },
        reply("Nada. [sem web]"),
      ],
    });
    await run.ask(webOn);
    expect(run.queries[0]?.timeoutMs).toBe(3_000);
  });

  it("records a failed search, keeping its query with no source", async () => {
    const run = setup({
      search: () => ({ kind: "error", reason: "timeout", usage: null }),
      steps: [callTools(searchCall("PETR4")), reply("Não consegui buscar.")],
    });
    await run.ask(webOn);
    expect(run.searchUsage).toEqual([null]);
    expect(run.outcome()).toMatchObject({ webSearches: [{ query: "PETR4", sources: [] }] });
  });

  it("corrects a web figure written without its source, then gives up", async () => {
    const run = setup({
      search: () => searched(),
      steps: [
        callTools(searchCall("PETR4")),
        reply("Dividendo de R$ 1,23."),
        reply("Dividendo de R$ 1,23."),
      ],
    });
    await run.ask(webOn);
    const correction = run.inputs[2];
    expect(correction?.kind === "correction" && correction.text).toContain("from the web");
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "unverified" });
  });

  it("does not let a web figure into a later line without its source", async () => {
    const run = setup({
      history: [searchedBefore()],
      steps: [reply("Dividendo de R$ 1,23."), reply("Dividendo de R$ 1,23 [w4].")],
    });
    await run.ask({ conversationId: "conversation-1" });
    const [first] = run.requests[0]?.messages ?? [];
    expect(first?.text).toContain("<web_read>");
    expect(run.outcome()).toMatchObject({
      status: "answered",
      reply: "Dividendo de R$ 1,23 [w4].",
      webSearches: [],
    });
  });

  it("leaves a past exchange's sources out with its facts", async () => {
    const run = setup({
      history: [searchedBefore()],
      newestClose: "2026-12-22",
      steps: [reply("Dividendo de R$ 1,23 [w4]."), reply("Dividendo de R$ 1,23 [w4].")],
    });
    await run.ask({ conversationId: "conversation-1" });
    const [first] = run.requests[0]?.messages ?? [];
    expect(first?.text).not.toContain("<web_read>");
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "unverified" });
  });

  it("keeps what a failed question searched", async () => {
    const run = setup({
      search: () => searched(),
      steps: [
        callTools(searchCall("PETR4")),
        reply("Dividendo de R$ 1,23."),
        reply("Dividendo de R$ 1,23."),
      ],
    });
    await run.ask(webOn);
    expect(run.outcome()).toMatchObject({
      status: "failed",
      reason: "unverified",
      webSearches: [{ query: "PETR4", sources: [{ id: "w1" }] }],
    });
  });

  it("keeps the searches of a question that throws after them", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const run = setup({
      search: () => searched(),
      steps: [
        callTools(searchCall("PETR4")),
        () => {
          throw new Error("boom");
        },
      ],
    });
    await run.ask(webOn);
    expect(run.outcome()).toMatchObject({
      status: "failed",
      reason: "provider_error",
      webSearches: [{ query: "PETR4" }],
    });
  });

  it("does not date or price a reply that speaks only from the web", async () => {
    const [read] = past().reads;
    const typed = assumed("PETR4", "38.2");
    const earlier = past({
      reads: read ? [{ ...read, assumedPrices: [typed] }] : [],
      assumedPrices: [typed],
    });
    const run = setup({
      history: [earlier],
      search: () => searched(),
      steps: [callTools(searchCall("PETR4 dividendos")), reply("Dividendo de R$ 1,23 [w1].")],
    });
    await run.ask({ conversationId: "conversation-1", ...webOn });
    expect(run.outcome()).toMatchObject({ status: "answered", sessions: [], assumedPrices: [] });
  });

  it("refuses a follow-up that restates a replayed web claim unmarked", async () => {
    const restated = reply("Houve anúncio de dividendo.");
    const run = setup({ history: [searchedBefore()], steps: [restated, restated] });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.inputs[1]).toMatchObject({ kind: "correction" });
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "unverified" });
  });

  it("accepts the same follow-up saying it used no source, without the tag", async () => {
    const run = setup({
      history: [searchedBefore()],
      steps: [reply("Houve anúncio de dividendo. [sem web]")],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome()).toMatchObject({
      status: "answered",
      reply: "Houve anúncio de dividendo.",
    });
  });

  it("fails a reply that is only the statement that nothing was used", async () => {
    const run = setup({ steps: [reply("[sem web]")] });
    await run.ask(webOn);
    expect(run.outcome()).toMatchObject({ status: "failed", reason: "provider_error" });
  });
});

const held: ChatSubject = { kind: "held_operation", ticker: "PETR4", id: "operation-1" };
const draftOf = (ticker: string, quantity: number): ChatSubject => ({
  kind: "draft_operation",
  ticker,
  draft: {
    legs: [{ role: "stock", side: "buy", ticker, quantity }] as never,
    recipeId: null,
  },
});

const assumed = (
  ticker: string,
  price: string,
  origin: "typed" | "estimated" = "typed",
): ChatAssumedPrice => ({
  ticker,
  price: decimalStringSchema.parse(price),
  origin,
  close: { price: decimalStringSchema.parse("37.5"), session: session("2026-12-21") },
});

const operationRead = (...prices: ChatAssumedPrice[]): ChatToolOutcome => ({
  ok: true,
  ticker: "PETR4",
  facts: { underlying: "PETR4" },
  sessions: [at("PETR4", "2026-12-21")],
  assumedPrices: prices,
  structure: null,
});

describe("askChat: the subject of a conversation", () => {
  it("hands the tools the subject as the server read it", async () => {
    let seen: ChatSubject | undefined;
    const run = setup({
      tools: [
        tool("read_operation", (_input, context) => {
          seen = context.subject;
          return operationRead();
        }),
      ],
      steps: [callTools(["read_operation", {}]), reply("Pronto.")],
    });
    await run.ask({ subject: held });
    expect(seen).toEqual(held);
    expect(run.reserve.mock.calls[0]?.[0].subject).toEqual(held);
    expect(run.requests[0]?.messages.at(-1)?.text).toContain(
      '"subject":{"kind":"held_operation","ticker":null,"underlying":"PETR4"}',
    );
    expect(run.requests[0]?.messages.at(-1)?.text).not.toContain("operation-1");
  });

  it("names the underlying while an operation tool reads", async () => {
    const run = setup({
      tools: [tool("compare_operation", () => operationRead())],
      steps: [callTools(["compare_operation", { legs: [] }]), reply("Pronto.")],
    });
    await run.ask({ subject: held });
    expect(run.events).toContainEqual({
      type: "progress",
      step: "compare_operation",
      ticker: "PETR4",
    });
  });

  it("keeps the subject a conversation was started with", async () => {
    const run = setup({ stored: held });
    await run.ask({
      conversationId: "conversation-1",
      subject: { kind: "held_operation", ticker: "PETR4", id: "another" },
    });
    expect(run.read).toEqual([held]);
  });

  it("takes the draft on the screen for a draft on the same underlying", async () => {
    const run = setup({ stored: draftOf("PETR4", 100) });
    await run.ask({ conversationId: "conversation-1", subject: draftOf("PETR4", 200) });
    expect(run.read).toEqual([draftOf("PETR4", 200)]);
    expect(run.reserve.mock.calls[0]?.[0].subject).toEqual(draftOf("PETR4", 200));
  });

  it.each([
    ["a draft on another underlying", draftOf("VALE3", 100)],
    ["an asset", { kind: "asset", ticker: "PETR4" } as const],
  ])("keeps the stored draft when the screen shows %s", async (_name, subject) => {
    const run = setup({ stored: draftOf("PETR4", 100) });
    await run.ask({ conversationId: "conversation-1", subject });
    expect(run.read).toEqual([draftOf("PETR4", 100)]);
  });

  it("answers subject_gone for a conversation whose subject can no longer be read", async () => {
    const run = setup({ stored: held, subjectKnown: false });
    await expect(run.ask({ conversationId: "conversation-1" })).resolves.toEqual({
      status: "refused",
      code: "subject_gone",
    });
    expect(run.reserve).not.toHaveBeenCalled();
  });
});

describe("askChat: the prices the investor wrote", () => {
  const wroteFigure = async (options: Setup, body: Partial<AskChatBody>, value: string) => {
    let wrote: boolean | undefined;
    const run = setup({
      ...options,
      tools: [
        tool("read_operation", (_input, context) => {
          wrote = context.wroteFigure(decimalStringSchema.parse(value));
          return operationRead();
        }),
      ],
      steps: [callTools(["read_operation", {}]), reply("Pronto.")],
    });
    await run.ask({ subject: held, ...body });
    return { wrote, run };
  };

  it("accepts a price of this question", async () => {
    const { wrote } = await wroteFigure({}, { question: "PETR4 a 38,20, saio?" }, "38.2");
    expect(wrote).toBe(true);
  });

  it("accepts one from an earlier question under the same close, answered or not", async () => {
    const { wrote, run } = await wroteFigure(
      { stored: held, asked: ["PETR4 a 38,20"] },
      { conversationId: "conversation-1", question: "E agora?" },
      "38.2",
    );
    expect(wrote).toBe(true);
    expect(run.askedUnder).toEqual([["conversation-1", "2026-12-21"]]);
  });

  it("does not take a figure from an earlier reply or its facts", async () => {
    const { wrote } = await wroteFigure(
      { stored: held, history: [past()] },
      { conversationId: "conversation-1", question: "E agora?" },
      "38.42",
    );
    expect(wrote).toBe(false);
  });
});

describe("askChat: assumed prices", () => {
  const replayedTyped = past({
    assumedPrices: [assumed("PETR4", "38.2"), assumed("PETRA40", "1.02", "estimated")],
  });

  it("stores the distinct prices this question's reads assumed", async () => {
    const run = setup({
      tools: [
        tool("read_operation", () => operationRead(assumed("PETR4", "38.2"))),
        tool("compare_operation", () =>
          operationRead(assumed("PETR4", "38.2"), assumed("PETR4", "39")),
        ),
      ],
      steps: [callTools(["read_operation", {}], ["compare_operation", {}]), reply("Pronto.")],
    });
    await run.ask({ subject: held });
    expect(run.outcome()).toMatchObject({
      assumedPrices: [assumed("PETR4", "38.2"), assumed("PETR4", "39")],
    });
  });

  const exchangeAt = (close: string, ...prices: ChatAssumedPrice[]) =>
    past({
      reads: [
        {
          tool: "read_operation",
          ticker: "PETR4",
          sessions: [at("PETR4", "2026-12-21")],
          facts: { price: close },
          assumedPrices: prices,
        },
      ],
      assumedPrices: prices,
    });
  const typedThenReread = [
    exchangeAt("R$ 38,20", assumed("PETR4", "38.2")),
    exchangeAt("R$ 37,50"),
  ];
  const twoScenarios = [
    exchangeAt("R$ 38,20", assumed("PETR4", "38.2")),
    exchangeAt("R$ 39,00", assumed("PETR4", "39")),
  ];
  const [at382, at39] = [assumed("PETR4", "38.2"), assumed("PETR4", "39")];

  it.each([
    ["the reread close, after a typed price", typedThenReread, "A PETR4 fica em R$ 37,50.", []],
    ["the typed scenario before a reread", typedThenReread, "Fica em R$ 38,20.", [at382]],
    ["no figure, after a reread at the close", typedThenReread, "Nada muda na PETR4.", []],
    ["the older of two scenarios", twoScenarios, "Ali eram R$ 38,20.", [at382]],
    ["the newer of two scenarios", twoScenarios, "Ali eram R$ 39,00.", [at39]],
    ["both scenarios", twoScenarios, "De R$ 38,20 a R$ 39,00.", [at382, at39]],
    ["no figure, after two scenarios", twoScenarios, "Nada muda.", [at39]],
  ])("prints the prices behind a reply on %s", async (_name, history, text, expected) => {
    const run = setup({ stored: held, history, steps: [reply(text)] });
    await run.ask({ conversationId: "conversation-1", question: "E agora?" });
    expect(run.outcome()).toMatchObject({ status: "answered", assumedPrices: expected });
  });

  it("carries none for a reply that rests on its own reads", async () => {
    const run = setup({
      stored: held,
      history: [replayedTyped],
      tools: [tool("read_asset", () => read({ close: "R$ 9,00" }))],
      steps: [callTools(["read_asset", {}]), reply("A PETR4 fechou a R$ 9,00.")],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome()).toMatchObject({ assumedPrices: [] });
  });

  it("drops them with the facts once the market has closed again", async () => {
    const run = setup({
      stored: held,
      history: [replayedTyped],
      newestClose: "2026-12-22",
      steps: [reply("PETR4 segue.")],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome()).toMatchObject({ assumedPrices: [] });
  });
});

describe("askChat: an exchange rate", () => {
  const subject = { kind: "exchange_rate" as const, ticker: "USDBRL" };
  const readRate = tool("read_exchange_rate", () => ({
    ok: true,
    ticker: "USDBRL",
    facts: { latest: { date: "21/12/2026", rate: "R$ 5,4321" } },
    sessions: [at("USDBRL", "2026-12-21")],
    assumedPrices: [],
    structure: null,
  }));
  const before = past({
    subjectState: "2026-12-21|5.432100",
    reads: [
      {
        tool: "read_exchange_rate",
        ticker: "USDBRL",
        sessions: [at("USDBRL", "2026-12-21")],
        facts: { rate: "R$ 5,4321" },
        assumedPrices: [],
      },
    ],
  });

  it("names the pair in the progress line and dates the reply with the PTAX read", async () => {
    const run = setup({
      stored: subject,
      tools: [readRate],
      steps: [
        callTools(["read_exchange_rate", { pair: "USDBRL", period: "month_to_date" }]),
        reply("A PTAX de 21/12/2026 é R$ 5,4321."),
      ],
    });
    await run.ask({ subject });

    expect(run.events).toContainEqual({
      type: "progress",
      step: "read_exchange_rate",
      ticker: "USDBRL",
    });
    expect(run.outcome()).toMatchObject({
      status: "answered",
      sessions: [{ ticker: "USDBRL", session: "2026-12-21" }],
    });
  });

  it("leaves the facts out once the rate changed with the market's close standing", async () => {
    const run = setup({
      stored: subject,
      state: "2026-12-22|5.500000",
      history: [before],
      steps: [reply("Sem números.")],
    });
    await run.ask({ conversationId: "conversation-1", subject });

    expect(run.requests[0]?.messages[0]?.text).toContain('"factsLeftOut":true');
  });

  it("keeps the facts while the rate is the same", async () => {
    const run = setup({
      stored: subject,
      state: "2026-12-21|5.432100",
      history: [before],
      steps: [reply("A PTAX é R$ 5,4321.")],
    });
    await run.ask({ conversationId: "conversation-1", subject });

    expect(run.requests[0]?.messages[0]?.text).toContain("<facts_read>");
    expect(run.outcome()).toMatchObject({ status: "answered" });
  });
});

describe("askChat: facts of a subject that changed", () => {
  const draftSubject = draftOf("PETR4", 200);
  const before = past({
    subjectState: "before",
    reads: [
      {
        tool: "read_operation",
        ticker: "PETR4",
        sessions: [at("PETR4", "2026-12-21")],
        facts: { maxLoss: "R$ 85,00" },
        assumedPrices: [assumed("PETR4", "38.2")],
      },
    ],
    assumedPrices: [assumed("PETR4", "38.2")],
  });

  it.each([
    ["a draft whose legs changed on the screen", draftOf("PETR4", 100), draftSubject],
    ["a held operation partly closed in the session", held, held],
  ])("does not replay what was read for %s", async (_name, stored, onScreen) => {
    const run = setup({
      stored,
      state: "after",
      history: [before],
      steps: [reply("A perda máxima é de R$ 85,00."), reply("A perda máxima é de R$ 85,00.")],
    });
    await run.ask({ conversationId: "conversation-1", subject: onScreen });
    const [first] = run.requests[0]?.messages ?? [];
    expect(first?.text).toContain('"factsLeftOut":true');
    expect(first?.text).not.toContain("<facts_read>");
    expect(run.outcome()).toMatchObject({
      status: "failed",
      reason: "unverified",
      assumedPrices: [],
    });
  });

  it("keeps replaying while the subject is unchanged, and stores what it read", async () => {
    const run = setup({
      stored: held,
      state: "before",
      history: [before],
      steps: [reply("A perda máxima é de R$ 85,00.")],
    });
    await run.ask({ conversationId: "conversation-1" });
    expect(run.outcome()).toMatchObject({
      status: "answered",
      assumedPrices: [assumed("PETR4", "38.2")],
    });
    expect(run.reserve.mock.calls[0]?.[0].subjectState).toBe("before");
  });
});
