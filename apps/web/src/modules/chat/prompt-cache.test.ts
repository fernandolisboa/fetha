import type {
  BetaMessage,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { sessionDateSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import type { Database } from "@/db/client";

import { createAnthropicChatClient, type AnthropicMessagesApi } from "./anthropic-chat-client";
import type { PastAnsweredExchange } from "./chat-repository";
import { askChat, type AskChatDeps, type ChatRepositoryPort } from "./chat-service";
import type { ChatToolDefinition } from "./tools/tool";
import { chatTools } from "./tools";
import type { AskChatBody, ChatEffort, ChatSubject } from "./types";

// The provider's documented cache, replayed over the adapter's real request bodies: an entry is
// written only at a breakpoint, holds the exact prefix up to it, and is read by looking back at
// most 20 blocks from a later breakpoint. A change of `tool_choice` misses the messages.
const LOOKBACK_BLOCKS = 20;
const TTL_MS = { "5m": 5 * 60 * 1000, "1h": 60 * 60 * 1000 } as const;

interface Block {
  key: string;
  ttl: "5m" | "1h" | null;
}

function blocksOf(params: MessageCreateParamsNonStreaming): Block[] {
  // A change of the top-level effort misses everything; an effort-only system message, only what
  // comes after it.
  const topLevel = params.output_config?.effort ?? "";
  const block = (scope: string, value: object): Block => {
    const { cache_control, ...content } = value as { cache_control?: { ttl?: "5m" | "1h" } | null };
    return {
      key: `${topLevel}:${scope}:${JSON.stringify(content)}`,
      ttl: cache_control ? (cache_control.ttl ?? "5m") : null,
    };
  };
  const system = typeof params.system === "string" ? [] : (params.system ?? []);
  let inForce = topLevel;
  const messageBlocks = params.messages.flatMap(({ role, content, output_config }) => {
    inForce = output_config?.effort ?? inForce;
    return (typeof content === "string" ? [{ type: "text", text: content }] : content).map((part) =>
      block(`${role}:${inForce}:${JSON.stringify(params.tool_choice ?? null)}`, part),
    );
  });
  const blocks = [
    ...(params.tools ?? []).map((tool) => block("tool", tool)),
    ...system.map((part) => block("system", part)),
    ...messageBlocks,
  ];
  const last = blocks.at(-1);
  if (params.cache_control && last) last.ttl ??= params.cache_control.ttl ?? "5m";
  return blocks;
}

class PromptCache {
  private readonly entries = new Map<string, { expiresAt: number; ttlMs: number }>();

  // How many leading blocks this request reads; then writes its own breakpoints.
  send(blocks: readonly Block[], now: number): number {
    const prefix = (length: number) =>
      blocks
        .slice(0, length)
        .map((block) => block.key)
        .join("\n");
    let read = 0;
    blocks.forEach((block, index) => {
      if (block.ttl === null) return;
      for (let back = 0; back < LOOKBACK_BLOCKS && back <= index; back += 1) {
        const length = index + 1 - back;
        const entry = this.entries.get(prefix(length));
        if (entry && entry.expiresAt > now) {
          entry.expiresAt = now + entry.ttlMs;
          read = Math.max(read, length);
          return;
        }
      }
    });
    blocks.forEach((block, index) => {
      if (block.ttl === null) return;
      const ttlMs = TTL_MS[block.ttl];
      this.entries.set(prefix(index + 1), { expiresAt: now + ttlMs, ttlMs });
    });
    return read;
  }
}

const readAsset: ChatToolDefinition = {
  name: "read_asset",
  description: "reads",
  inputSchema: { type: "object" },
  run: () =>
    Promise.resolve({
      ok: true,
      ticker: "PETR4",
      facts: { close: "R$ 38,42" },
      sessions: [{ ticker: "PETR4", session: sessionDateSchema.parse("2026-12-21") }],
      assumedPrices: [],
      structure: null,
    }),
};

const usage = { input_tokens: 1, output_tokens: 1 };
const toolRound = {
  model: "claude-sonnet-5-6",
  stop_reason: "tool_use",
  usage,
  content: [
    { type: "thinking", thinking: "", signature: "sig" },
    { type: "tool_use", id: "tu_1", name: "read_asset", input: {} },
    { type: "tool_use", id: "tu_2", name: "read_asset", input: {} },
  ],
};
const answer = (text: string) => ({
  model: "claude-sonnet-5-6",
  stop_reason: "end_turn",
  usage,
  content: [{ type: "text", text }],
});

// Three questions ten minutes apart, each reading `rounds` times before it answers, with web
// search on for those in `web`.
async function conversation(
  rounds = [2, 2, 2],
  {
    subject = { kind: "asset", ticker: "PETR4" },
    tools = [readAsset],
    web = [false, false, false],
    efforts = [],
  }: {
    subject?: ChatSubject;
    tools?: readonly ChatToolDefinition[];
    web?: boolean[];
    efforts?: ChatEffort[];
  } = {},
) {
  const cache = new PromptCache();
  const calls: {
    question: number;
    blocks: Block[];
    read: number;
    params: MessageCreateParamsNonStreaming;
  }[] = [];
  const history: PastAnsweredExchange[] = [];
  let clock = Date.parse("2026-12-22T15:00:00Z");
  let question = 0;
  const replies = rounds.flatMap((count, index) => [
    ...Array.from({ length: count }, () => toolRound),
    answer(`Resposta ${"abc"[index] ?? ""}${count === 0 ? "" : ": R$ 38,42"}.`),
  ]);
  const api: AnthropicMessagesApi = {
    beta: {
      messages: {
        create(params) {
          clock += 1000;
          const blocks = blocksOf(params);
          calls.push({
            question,
            blocks,
            read: cache.send(blocks, clock),
            params: structuredClone(params),
          });
          return Promise.resolve(replies.shift() as unknown as BetaMessage);
        },
      },
    },
  };
  const summary = {
    id: "c",
    title: "t",
    subject,
    lastAskedAt: new Date(clock),
  };
  const newestClose = sessionDateSchema.parse("2026-12-21");
  let asked = "";
  const repository: ChatRepositoryPort = {
    findConversation: () => Promise.resolve(summary),
    reserve: (input) => {
      asked = input.question;
      return Promise.resolve({
        status: "ok",
        conversation: summary,
        exchangeId: "e",
        usageId: "u",
      });
    },
    answeredExchanges: () => Promise.resolve([...history]),
    questionsAskedUnder: () => Promise.resolve(history.map((past) => past.question)),
    recordCall: () => Promise.resolve(),
    recordTimeout: () => Promise.resolve(),
    recordWebSearch: () => Promise.resolve(),
    settle: (input) => {
      if (input.status !== "answered") throw new Error(`failed: ${input.reason}`);
      history.push({
        question: asked,
        reply: input.reply,
        newestClose,
        subjectState: null,
        reads: input.facts,
        webSearches: input.webSearches,
        assumedPrices: input.assumedPrices,
      });
      return Promise.resolve(true);
    },
    getConversation: () => Promise.resolve(null),
    quota: () => Promise.resolve({ used: 0, cap: 300 }),
  };
  const client = createAnthropicChatClient(
    { apiKey: "sk-test", model: "claude-sonnet-5-6", family: "sonnet" },
    api,
  );
  const deps: AskChatDeps = {
    db: null as unknown as Database,
    repository,
    readSubject: (subject) =>
      Promise.resolve({
        subject,
        facts: { kind: subject.kind, ticker: subject.ticker, underlying: "PETR4" },
        state: null,
        newestClose,
      }),
    openModel: () =>
      Promise.resolve({
        status: "ok",
        client,
        webSearcher: { search: () => Promise.reject(new Error("no search is scripted")) },
      }),
    tools,
    identity: [],
    now: () => new Date(clock),
  };
  const body: AskChatBody = {
    conversationId: "c",
    subject: summary.subject,
    question: "",
    modelId: "anthropic:sonnet",
    webSearch: false,
    effort: "medium",
  };
  for (const text of ["Como fechou?", "E agora?", "E o risco?"].slice(0, rounds.length)) {
    question += 1;
    const webSearch = web[question - 1] ?? false;
    const effort = efforts[question - 1] ?? "medium";
    await askChat(deps, { ...body, question: text, webSearch, effort }, () => undefined);
    clock += 10 * 60 * 1000;
  }
  return calls;
}

// Tools, then the system prompt.
const STABLE_BLOCKS = 2;

async function firstRequest(subject: ChatSubject): Promise<Block[]> {
  const [call] = await conversation([0], { subject, tools: chatTools });
  if (!call) throw new Error("no call was made");
  return call.blocks;
}

describe("prompt cache layout", () => {
  it("shares the tools and instructions between conversations on different subjects", async () => {
    const asset = await firstRequest({ kind: "asset", ticker: "PETR4" });
    const operation = await firstRequest({
      kind: "held_operation",
      ticker: "PETR4",
      id: "operation-1",
    });
    const stable = chatTools.length + 1;
    const exchangeRate = await firstRequest({ kind: "exchange_rate", ticker: "USDBRL" });
    expect(chatTools).toHaveLength(14);
    expect(exchangeRate.slice(0, stable)).toEqual(asset.slice(0, stable));
    expect(operation.slice(0, stable)).toEqual(asset.slice(0, stable));
    expect(operation[stable]).not.toEqual(asset[stable]);
  });

  it("reads the history a later question shares, and everything inside a question", async () => {
    const calls = await conversation();
    expect(calls.map((call) => call.question)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3]);
    for (const call of calls.slice(1)) {
      expect(call.read).toBeGreaterThanOrEqual(STABLE_BLOCKS);
    }
    const firstOf = (n: number) => calls.find((call) => call.question === n);
    expect(firstOf(2)?.read).toBe(STABLE_BLOCKS);
    // Question 1 and its reply, as history.
    expect(firstOf(3)?.read).toBe(STABLE_BLOCKS + 2);
    calls.forEach((call, index) => {
      const previous = calls[index - 1];
      if (previous?.question === call.question) {
        expect(call.read).toBe(previous.blocks.length);
      }
    });
  });

  it("does not write the history for an hour on a call with the tools withheld", async () => {
    const calls = await conversation([2, 6]);
    const last = calls.at(-1);
    expect(last?.blocks.flatMap((block) => (block.ttl === null ? [] : [block.ttl]))).toEqual([
      "1h",
      "5m",
    ]);
    expect(last?.read).toBe(STABLE_BLOCKS);
  });

  it("never puts a 1-hour breakpoint after a 5-minute one", async () => {
    for (const { blocks } of await conversation()) {
      const ttls = blocks.flatMap((block) => (block.ttl === null ? [] : [block.ttl]));
      expect(ttls.at(-1)).toBe("5m");
      expect(ttls.slice(0, -1).every((ttl) => ttl === "1h")).toBe(true);
      expect(ttls.length).toBeLessThanOrEqual(4);
    }
  });

  it("reads at the start of each question what it reads with web search never on", async () => {
    const off = await conversation();
    const toggled = await conversation([2, 2, 2], { web: [false, true, false] });
    const firstReads = (calls: typeof off) =>
      [1, 2, 3].map((n) => calls.find((call) => call.question === n)?.read);
    expect(firstReads(toggled)).toEqual(firstReads(off));
    expect(firstReads(off)).toEqual([0, STABLE_BLOCKS, STABLE_BLOCKS + 2]);
    // Inside the question with search on, each call still reads all the one before it wrote.
    toggled.forEach((call, index) => {
      const previous = toggled[index - 1];
      if (previous?.question === call.question) expect(call.read).toBe(previous.blocks.length);
    });
  });

  it("reads at the start of each question what it reads with the level never changed", async () => {
    const steady = await conversation();
    const alternating = await conversation([2, 2, 2], { efforts: ["high", "medium", "low"] });
    const firstReads = (calls: typeof steady) =>
      [1, 2, 3].map((n) => calls.find((call) => call.question === n)?.read);
    expect(firstReads(alternating)).toEqual(firstReads(steady));
    alternating.forEach((call, index) => {
      const previous = alternating[index - 1];
      if (previous?.question === call.question) expect(call.read).toBe(previous.blocks.length);
    });
    for (const call of alternating) {
      expect(call.params.output_config).toEqual({ effort: "medium" });
    }
  });

  it("declares the search tool only in the questions with web search on", async () => {
    const declared = (calls: Awaited<ReturnType<typeof conversation>>) =>
      calls.filter((call) =>
        JSON.stringify([call.params.tools, call.params.messages]).includes("search_web"),
      );
    expect(declared(await conversation())).toEqual([]);
    const toggled = await conversation([2, 2, 2], { web: [false, true, false] });
    // The instructions name the tool in every request, so only tools and messages count.
    const offering = toggled.filter((call) =>
      JSON.stringify([call.params.tools, call.params.messages]).includes("search_web"),
    );
    expect(offering.map((call) => call.question)).toEqual([2, 2, 2]);
    for (const call of offering) {
      expect(JSON.stringify(call.params.tools)).not.toContain("search_web");
      expect(call.params.betas).toContain("inline-tools-2026-09-15");
    }
  });
});
