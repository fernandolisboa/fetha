import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { webSearchPrompt } from "@fetha/prompts";
import { describe, expect, it, vi } from "vitest";

import type { AnthropicMessagesApi } from "./anthropic-chat-client";
import { createAnthropicWebSearcher } from "./anthropic-web-search";
import { WEB_SOURCE_DOMAINS } from "./web-sources";

function message(content: unknown[], stopReason = "end_turn", searches = 1): BetaMessage {
  return {
    model: "claude-haiku-5-5",
    stop_reason: stopReason,
    content,
    usage: {
      input_tokens: 1000,
      output_tokens: 100,
      server_tool_use: { web_search_requests: searches, web_fetch_requests: 0 },
    },
  } as unknown as BetaMessage;
}

const result = (url: string, pageAge: string | null = "December 20, 2026") => ({
  type: "web_search_result",
  url,
  title: `título de ${url}`,
  page_age: pageAge,
  encrypted_content: "x",
});
const results = (...entries: unknown[]) => ({
  type: "web_search_tool_result",
  tool_use_id: "s1",
  content: entries,
});
const cited = (text: string, ...citations: [string, string][]) => ({
  type: "text",
  text,
  citations: citations.map(([url, cited_text]) => ({
    type: "web_search_result_location",
    url,
    title: "citado",
    encrypted_index: "i",
    cited_text,
  })),
});

const A = "https://www.b3.com.br/a";
const B = "https://valor.globo.com/b";

const badRequest = (text: string) =>
  Anthropic.APIError.generate(
    400,
    { type: "error", error: { type: "invalid_request_error", message: text } },
    undefined,
    new Headers(),
  );
const inaccessible = badRequest(
  "The following domains are not accessible to our user agent: ['gov.br', 'exame.com']. Read more: https://support.anthropic.com/en/articles/1",
);

function stub(...replies: (BetaMessage | Error)[]) {
  const sent: { params: MessageCreateParamsNonStreaming; options: { timeout: number } }[] = [];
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

function search(api: AnthropicMessagesApi, onRejected?: (id: string) => void) {
  return createAnthropicWebSearcher(
    { apiKey: "sk-test", model: "claude-haiku-5-5", ...(onRejected ? { onRejected } : {}) },
    api,
  ).search("PETR4 dividendos", { timeoutMs: 45_000 });
}

const domainsOf = (params: MessageCreateParamsNonStreaming | undefined) =>
  (params?.tools?.[0] as { allowed_domains: string[] } | undefined)?.allowed_domains ?? [];

describe("createAnthropicWebSearcher", () => {
  it("sends only the query, one search, the listed domains and no cache mark", async () => {
    const { api, sent } = stub(message([results()]));
    await search(api);
    expect(sent[0]?.options.timeout).toBeLessThanOrEqual(45_000);
    expect(sent[0]?.options).toMatchObject({ maxRetries: 0 });
    expect(sent[0]?.params).toEqual({
      model: "claude-haiku-5-5",
      max_tokens: 4000,
      system: webSearchPrompt.system,
      output_config: { effort: "low" },
      messages: [{ role: "user", content: "PETR4 dividendos" }],
      tools: [
        {
          type: "web_search_20260318",
          name: "web_search",
          max_uses: 1,
          allowed_callers: ["direct"],
          allowed_domains: [...WEB_SOURCE_DOMAINS],
          user_location: { type: "approximate", country: "BR", timezone: "America/Sao_Paulo" },
        },
      ],
    });
  });

  it("groups the cited passages and texts by page, with the cost of the search", async () => {
    const { api } = stub(
      message([
        results(result(A), result(B, "3 days ago")),
        cited("Primeiro achado.", [A, "trecho um"]),
        cited(" Segundo achado. ", [A, "trecho um"], [A, "trecho dois"], [B, "trecho três"]),
        { type: "text", text: "Sem citação." },
      ]),
    );
    await expect(search(api)).resolves.toEqual({
      kind: "found",
      usage: { searches: 1, estimatedCostUsd: "0.01015", partial: false },
      pages: [
        {
          url: A,
          title: `título de ${A}`,
          updatedAt: "20/12/2026",
          passages: ["trecho um", "trecho dois"],
          notes: ["Primeiro achado.", "Segundo achado."],
        },
        {
          url: B,
          title: `título de ${B}`,
          updatedAt: null,
          passages: ["trecho três"],
          notes: ["Segundo achado."],
        },
      ],
    });
  });

  it.each([
    ["2026-12-19T10:00:00Z", "19/12/2026"],
    ["2026-13-40", null],
    ["last week", null],
    [null, null],
  ])("reads the page age %s as %s", async (age, expected) => {
    const { api } = stub(message([results(result(A, age)), cited("x", [A, "y"])]));
    await expect(search(api)).resolves.toMatchObject({ pages: [{ updatedAt: expected }] });
  });

  it("continues a paused turn at most twice, adding up what each call used", async () => {
    const paused = message([{ type: "server_tool_use", id: "s1" }], "pause_turn", 0);
    const { api, sent } = stub(paused, message([results(result(A)), cited("x", [A, "y"])]));
    await expect(search(api)).resolves.toMatchObject({ kind: "found", usage: { searches: 1 } });
    expect(sent[1]?.params.messages).toEqual([
      { role: "user", content: "PETR4 dividendos" },
      { role: "assistant", content: paused.content },
    ]);

    const stuck = stub(paused, paused, paused);
    await expect(search(stuck.api)).resolves.toMatchObject({ kind: "error", reason: "other" });
    expect(stuck.sent).toHaveLength(3);
  });

  it("does not continue a paused turn once a search was billed", async () => {
    const paused = message([results(result(A)), cited("x", [A, "y"])], "pause_turn");
    const { api, sent } = stub(paused);
    await expect(search(api)).resolves.toMatchObject({
      kind: "found",
      pages: [{ url: A, passages: ["y"] }],
      usage: { searches: 1, partial: false },
    });
    expect(sent).toHaveLength(1);

    const empty = stub(message([results(result(A))], "pause_turn"));
    await expect(search(empty.api)).resolves.toMatchObject({
      kind: "error",
      reason: "other",
      usage: { searches: 1 },
    });
    expect(empty.sent).toHaveLength(1);
  });

  it("reports the known cost as partial when a continuation dies without an answer", async () => {
    const paused = message([{ type: "server_tool_use", id: "s1" }], "pause_turn", 0);
    const { api } = stub(paused, new Anthropic.APIConnectionTimeoutError());
    await expect(search(api)).resolves.toEqual({
      kind: "error",
      reason: "timeout",
      usage: { searches: 0, estimatedCostUsd: "0.00015", partial: true },
    });
  });

  it("keeps the search fee, as partial, when the model has no known price", async () => {
    const unpriced = { ...message([results()]), model: "claude-unknown" };
    const { api } = stub(unpriced);
    await expect(search(api)).resolves.toMatchObject({
      usage: { searches: 1, estimatedCostUsd: "0.01", partial: true },
    });
  });

  it("repeats once without the domains the provider cannot reach", async () => {
    const { api, sent } = stub(inaccessible, message([results()]));
    await expect(search(api)).resolves.toMatchObject({ kind: "found", pages: [] });
    expect(sent).toHaveLength(2);
    expect(domainsOf(sent[1]?.params)).toEqual(
      WEB_SOURCE_DOMAINS.filter((domain) => domain !== "gov.br" && domain !== "exame.com"),
    );
  });

  it("does not repeat a second time", async () => {
    const { api, sent } = stub(inaccessible, inaccessible);
    await expect(search(api)).resolves.toMatchObject({ kind: "error", reason: "other" });
    expect(sent).toHaveLength(2);
  });

  it("tells that web search is turned off in the account, with nothing billed", async () => {
    const off = badRequest("Web search is not enabled for this organization.");
    const { api } = stub(off);
    await expect(search(api)).resolves.toEqual({
      kind: "error",
      reason: "not_enabled",
      usage: { searches: 0, estimatedCostUsd: "0", partial: false },
    });
  });

  it("leaves the usage unknown when no answer came", async () => {
    const { api } = stub(new Anthropic.APIConnectionTimeoutError());
    await expect(search(api)).resolves.toEqual({ kind: "error", reason: "timeout", usage: null });
  });

  it.each([
    ["a failed search", [results()], "end_turn"],
    ["a refusal", [], "refusal"],
    ["a cut reply", [], "max_tokens"],
  ])("answers an error with what it used after %s", async (name, content, stop) => {
    const blocks =
      name === "a failed search"
        ? [
            {
              type: "web_search_tool_result",
              tool_use_id: "s1",
              content: { type: "web_search_tool_result_error", error_code: "unavailable" },
            },
          ]
        : content;
    const { api } = stub(message(blocks, stop));
    await expect(search(api)).resolves.toMatchObject({
      kind: "error",
      reason: "other",
      usage: { searches: 1 },
    });
  });

  it("retries a stale model on the pinned one", async () => {
    const onRejected = vi.fn();
    const { api, sent } = stub(badRequest("model not found"), message([results()]));
    await createAnthropicWebSearcher(
      { apiKey: "sk-test", model: "claude-haiku-6-0", onRejected },
      api,
    ).search("q", { timeoutMs: 1000 });
    expect(sent.map((call) => call.params.model)).toEqual(["claude-haiku-6-0", "claude-haiku-5-5"]);
    expect(onRejected).toHaveBeenCalledWith("claude-haiku-6-0");
  });
});
