import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlock,
  BetaMessage,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { describe, expect, it, vi } from "vitest";

import {
  createAnthropicChatClient,
  type AnthropicChatClientConfig,
  type AnthropicMessagesApi,
} from "./anthropic-chat-client";
import type { ChatModelRequest } from "./model-client";

const request: ChatModelRequest = {
  system: "Você é o Fetha.",
  tools: [{ name: "read_asset", description: "reads", inputSchema: { properties: {} } }],
  messages: [
    { role: "user", text: "antes" },
    { role: "assistant", text: "resposta" },
    { role: "user", text: "agora" },
  ],
  questionTools: [],
  effort: "medium",
};

function message(overrides: {
  content?: unknown[];
  stop_reason?: string;
  model?: string;
  usage?: Record<string, unknown>;
}): BetaMessage {
  return {
    model: overrides.model ?? "claude-sonnet-5-6",
    stop_reason: overrides.stop_reason ?? "end_turn",
    content: (overrides.content ?? [{ type: "text", text: "Pronto." }]) as BetaContentBlock[],
    usage: overrides.usage ?? { input_tokens: 100, output_tokens: 10 },
  } as unknown as BetaMessage;
}

function stub(...replies: (BetaMessage | Error)[]) {
  const sent: { params: MessageCreateParamsNonStreaming; options: unknown }[] = [];
  const api: AnthropicMessagesApi = {
    beta: {
      messages: {
        create(params, options) {
          sent.push({ params: structuredClone(params), options });
          const next = replies.shift();
          if (!next) throw new Error("no reply left");
          return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
        },
      },
    },
  };
  return { api, sent };
}

function open(
  api: AnthropicMessagesApi,
  config: Partial<AnthropicChatClientConfig> = {},
  chatRequest = request,
) {
  return createAnthropicChatClient(
    { apiKey: "sk-test", model: "claude-sonnet-5-6", family: "sonnet", ...config },
    api,
  ).open(chatRequest);
}

const toolUse = { type: "tool_use", id: "tu_1", name: "read_asset", input: { ticker: "PETR4" } };
const thinking = { type: "thinking", thinking: "", signature: "sig" };
const wait = { timeoutMs: 240_000 };

describe("createAnthropicChatClient", () => {
  it("sends the cached system prompt, adaptive thinking and server-side fallback", async () => {
    const { api, sent } = stub(message({}));
    await open(api).next({ kind: "start" }, wait);
    expect(sent[0]).toEqual({
      options: { timeout: 240_000, maxRetries: 0 },
      params: {
        model: "claude-sonnet-5-6",
        max_tokens: 16_000,
        system: [
          {
            type: "text",
            text: "Você é o Fetha.",
            cache_control: { type: "ephemeral", ttl: "1h" },
          },
        ],
        cache_control: { type: "ephemeral" },
        tools: [
          {
            name: "read_asset",
            description: "reads",
            input_schema: { properties: {}, type: "object" },
          },
        ],
        messages: [
          { role: "user", content: [{ type: "text", text: "antes" }] },
          {
            role: "assistant",
            content: [
              { type: "text", text: "resposta", cache_control: { type: "ephemeral", ttl: "1h" } },
            ],
          },
          { role: "user", content: [{ type: "text", text: "agora" }] },
        ],
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      },
    });
  });

  it("asks Haiku for no fallback and uses the timeout it is given", async () => {
    const { api, sent } = stub(message({}));
    await open(api, { model: "claude-haiku-5-5", family: "haiku" }).next(
      { kind: "start" },
      { timeoutMs: 5_000 },
    );
    expect(sent[0]?.params).not.toHaveProperty("fallbacks");
    expect(sent[0]?.params).not.toHaveProperty("betas");
    expect(sent[0]?.options).toMatchObject({ timeout: 5_000 });
  });

  it("only appends between turns, with the assistant content unchanged", async () => {
    const first = [thinking, toolUse];
    const final = [thinking, { type: "text", text: "Fechou." }];
    const { api, sent } = stub(
      message({ content: first, stop_reason: "tool_use" }),
      message({ content: final }),
      message({}),
    );
    const turn = open(api);
    const calls = await turn.next({ kind: "start" }, wait);
    expect(calls).toMatchObject({
      kind: "tool_calls",
      calls: [{ id: "tu_1", name: "read_asset", input: { ticker: "PETR4" } }],
    });
    await turn.next(
      {
        kind: "tool_results",
        finalAnswer: true,
        results: [
          { callId: "tu_1", content: "{}", isError: false },
          { callId: "tu_2", content: "limite", isError: true },
        ],
      },
      wait,
    );
    await turn.next({ kind: "correction", text: "reescreva" }, wait);

    const [one, two, three] = sent.map((call) => call.params);
    const unmarked = structuredClone(one?.messages ?? []).map((message) => ({
      ...message,
      content: (message.content as { type: "text"; text: string }[]).map(({ type, text }) => ({
        type,
        text,
      })),
    }));
    expect(two?.messages).toEqual([
      ...unmarked,
      { role: "assistant", content: first },
      {
        role: "user",
        content: [
          { type: "tool_result", tool_use_id: "tu_1", content: "{}" },
          { type: "tool_result", tool_use_id: "tu_2", content: "limite", is_error: true },
        ],
      },
    ]);
    expect(three?.messages).toEqual([
      ...(two?.messages ?? []),
      { role: "assistant", content: final },
      { role: "user", content: "reescreva" },
    ]);
    expect(one).not.toHaveProperty("tool_choice");
    expect(two?.tool_choice).toEqual({ type: "none" });
    expect(three?.tool_choice).toEqual({ type: "none" });
    // With the messages uncached anyway, only the instructions are still written for an hour.
    expect(JSON.stringify(one?.messages)).toContain('"ttl":"1h"');
    expect(JSON.stringify(two?.messages)).not.toContain("cache_control");
    expect(JSON.stringify(three?.messages)).not.toContain("cache_control");
    for (const later of [two, three]) {
      expect(later?.tools).toEqual(one?.tools);
      expect(later?.system).toEqual(one?.system);
    }
  });

  it("keeps the three input counts apart and prices the model that answered", async () => {
    const { api } = stub(
      message({
        model: "claude-opus-5-5",
        content: [
          { type: "text", text: "recusado" },
          { type: "fallback" },
          { type: "text", text: "Respondi." },
        ],
        usage: {
          input_tokens: 1_000_000,
          cache_read_input_tokens: 1_000_000,
          cache_creation_input_tokens: 1_000_000,
          output_tokens: 1_000_000,
        },
      }),
    );
    expect(await open(api).next({ kind: "start" }, wait)).toEqual({
      kind: "reply",
      text: "Respondi.",
      usage: {
        model: "claude-opus-5-5",
        uncachedInputTokens: 1_000_000,
        cachedInputTokens: 1_000_000,
        cacheWriteTokens: 1_000_000,
        outputTokens: 1_000_000,
        estimatedCostUsd: "29.2",
      },
    });
  });

  it("marks no message on a first question", async () => {
    const { api, sent } = stub(message({}));
    await open(api, {}, { ...request, messages: [{ role: "user", text: "oi" }] }).next(
      { kind: "start" },
      wait,
    );
    expect(sent[0]?.params.messages).toEqual([
      { role: "user", content: [{ type: "text", text: "oi" }] },
    ]);
  });

  it("prices the 1-hour part of the cache writes apart, keeping one total", async () => {
    const { api } = stub(
      message({
        usage: {
          input_tokens: 0,
          output_tokens: 0,
          cache_creation_input_tokens: 3_000_000,
          cache_creation: {
            ephemeral_1h_input_tokens: 2_000_000,
            ephemeral_5m_input_tokens: 1_000_000,
          },
        },
      }),
    );
    expect(await open(api).next({ kind: "start" }, wait)).toMatchObject({
      usage: { cacheWriteTokens: 3_000_000, estimatedCostUsd: "10.5" },
    });
  });

  it.each([
    ["max_tokens", "truncated"],
    ["refusal", "refusal"],
    ["pause_turn", "unusable"],
    ["schema_enforcement_failed", "unusable"],
    ["tool_use", "unusable"],
  ])("maps a %s stop to %s", async (stopReason, kind) => {
    const { api } = stub(message({ stop_reason: stopReason }));
    expect(await open(api).next({ kind: "start" }, wait)).toMatchObject({ kind });
  });

  it("treats an empty reply as unusable", async () => {
    const { api } = stub(message({ content: [thinking] }));
    expect(await open(api).next({ kind: "start" }, wait)).toMatchObject({ kind: "unusable" });
  });

  it.each([
    [Anthropic.APIError.generate(401, {}, "no", new Headers()), "key_rejected"],
    [Anthropic.APIError.generate(403, {}, "no", new Headers()), "key_rejected"],
    [Anthropic.APIError.generate(429, {}, "slow", new Headers()), "busy"],
    [Anthropic.APIError.generate(529, {}, "full", new Headers()), "busy"],
    [new Anthropic.APIConnectionTimeoutError(), "timeout"],
    [Anthropic.APIError.generate(500, {}, "boom", new Headers()), "other"],
  ])("maps %s to an error with no usage", async (error, reason) => {
    const { api } = stub(error);
    expect(await open(api).next({ kind: "start" }, wait)).toEqual({ kind: "error", reason });
  });

  it("retries the first call on the family's retry model and keeps it for the question", async () => {
    const onRejected = vi.fn();
    const { api, sent } = stub(
      new Anthropic.NotFoundError(404, {}, "gone", new Headers()),
      message({ content: [toolUse], stop_reason: "tool_use" }),
      message({}),
    );
    const turn = open(api, { model: "claude-sonnet-6", onRejected });
    await turn.next({ kind: "start" }, wait);
    await turn.next({ kind: "tool_results", finalAnswer: false, results: [] }, wait);
    expect(sent.map((call) => call.params.model)).toEqual([
      "claude-sonnet-6",
      "claude-sonnet-5-5",
      "claude-sonnet-5-5",
    ]);
    expect(onRejected).toHaveBeenCalledWith("claude-sonnet-6");
  });
});

describe("createAnthropicChatClient with a tool for the question", () => {
  const searchTool = {
    name: "search_web",
    description: "searches",
    inputSchema: { type: "object", properties: {} },
  };
  const offering = { ...request, questionTools: [searchTool] };
  const addition = {
    role: "system",
    content: [
      {
        type: "tool_addition",
        tool: {
          type: "tool_definition",
          definition: {
            name: "search_web",
            description: "searches",
            input_schema: { type: "object", properties: {} },
          },
        },
      },
    ],
  };

  it.each([
    ["sonnet", ["server-side-fallback-2026-07-01", "inline-tools-2026-09-15"]],
    ["haiku", ["inline-tools-2026-09-15"]],
  ] as const)("appends it after the question, with the beta, on %s", async (family, betas) => {
    const { api, sent } = stub(message({}));
    await open(api, { family }, offering).next({ kind: "start" }, wait);
    expect(sent[0]?.params.messages[3]).toEqual(addition);
    expect(sent[0]?.params.tools?.map((tool) => (tool as { name: string }).name)).toEqual([
      "read_asset",
    ]);
    expect(sent[0]?.params.betas).toEqual(betas);
  });

  it("keeps it in place when the tools are withheld", async () => {
    const { api, sent } = stub(
      message({ stop_reason: "tool_use", content: [toolUse] }),
      message({}),
    );
    const turn = open(api, {}, offering);
    await turn.next({ kind: "start" }, wait);
    await turn.next(
      {
        kind: "tool_results",
        results: [{ callId: "tu_1", content: "{}", isError: false }],
        finalAnswer: true,
      },
      wait,
    );
    expect(sent[1]?.params.messages[3]).toEqual(addition);
  });

  it("sends no beta on haiku without one", async () => {
    const { api, sent } = stub(message({}));
    await open(api, { family: "haiku" }).next({ kind: "start" }, wait);
    expect(sent[0]?.params).not.toHaveProperty("betas");
    expect(sent[0]?.params).not.toHaveProperty("fallbacks");
  });
});

describe("createAnthropicChatClient at another effort", () => {
  const high = { ...request, effort: "high" as const };
  const effortMessage = { role: "system", content: [], output_config: { effort: "high" } };
  const searching = {
    ...high,
    questionTools: [{ name: "search_web", description: "searches", inputSchema: {} }],
  };
  const beta = "mid-conversation-output-config-2026-07-01";

  it.each([
    ["sonnet", ["server-side-fallback-2026-07-01", beta]],
    ["haiku", [beta]],
  ] as const)(
    "sends it after the question, leaving the top level alone, on %s",
    async (family, betas) => {
      const { api, sent } = stub(message({}));
      await open(api, { family }, high).next({ kind: "start" }, wait);
      expect(sent[0]?.params.messages).toHaveLength(4);
      expect(sent[0]?.params.messages[3]).toEqual(effortMessage);
      expect(sent[0]?.params.output_config).toEqual({ effort: "medium" });
      expect(sent[0]?.params.betas).toEqual(betas);
    },
  );

  it("sends low the same way", async () => {
    const { api, sent } = stub(message({}));
    await open(api, {}, { ...request, effort: "low" }).next({ kind: "start" }, wait);
    expect(sent[0]?.params.messages[3]).toEqual({
      ...effortMessage,
      output_config: { effort: "low" },
    });
  });

  it("puts it before the tool added for web search", async () => {
    const { api, sent } = stub(message({}));
    await open(api, {}, searching).next({ kind: "start" }, wait);
    expect(sent[0]?.params.messages[3]).toEqual(effortMessage);
    expect(sent[0]?.params.messages[4]).toMatchObject({
      role: "system",
      content: [{ type: "tool_addition" }],
    });
    expect(sent[0]?.params.betas).toEqual([
      "server-side-fallback-2026-07-01",
      beta,
      "inline-tools-2026-09-15",
    ]);
  });

  it("keeps it over tool rounds, the final answer and a correction", async () => {
    const round = () => message({ stop_reason: "tool_use", content: [toolUse] });
    const { api, sent } = stub(round(), round(), message({}), message({}));
    const turn = open(api, {}, high);
    const results = [{ callId: "tu_1", content: "{}", isError: false }];
    await turn.next({ kind: "start" }, wait);
    await turn.next({ kind: "tool_results", results, finalAnswer: false }, wait);
    await turn.next({ kind: "tool_results", results, finalAnswer: true }, wait);
    await turn.next({ kind: "correction", text: "reescreva" }, wait);
    expect(sent).toHaveLength(4);
    for (const { params } of sent) {
      expect(params.messages[3]).toEqual(effortMessage);
      expect(params.messages.filter(({ role }) => role === "system")).toHaveLength(1);
      expect(params.output_config).toEqual({ effort: "medium" });
      expect(params.betas).toContain(beta);
    }
  });
});
