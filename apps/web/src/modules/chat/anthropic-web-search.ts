import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlock,
  BetaMessage,
  BetaMessageParam,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { sessionDateSchema } from "@fetha/contracts";
import { webSearchPrompt } from "@fetha/prompts";
import { Decimal } from "decimal.js";

import { estimateCostUsd, webSearchFeeUsd, withPinnedFallback } from "@/modules/ai-models";

import type { AnthropicMessagesApi } from "./anthropic-chat-client";
import type { ChatWebSearcher, FoundPage, WebSearchStep, WebSearchUsage } from "./model-client";
import { WEB_SOURCE_DOMAINS } from "./web-sources";

const MAX_OUTPUT_TOKENS = 4000;
const MAX_CONTINUATIONS = 2;

export interface AnthropicWebSearcherConfig {
  apiKey: string;
  model: string;
  onRejected?: (modelId: string) => void;
}

interface Spent {
  searches: number;
  // What the calls with a known price used; `unpriced` once one had none.
  tokens: Decimal;
  unpriced: boolean;
}

function add(spent: Spent, message: BetaMessage): void {
  const tokens = {
    uncachedInputTokens: message.usage.input_tokens,
    cachedInputTokens: message.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    cacheWrite1hTokens: message.usage.cache_creation?.ephemeral_1h_input_tokens ?? 0,
    outputTokens: message.usage.output_tokens,
  };
  const cost = estimateCostUsd(message.model, tokens);
  spent.searches += message.usage.server_tool_use?.web_search_requests ?? 0;
  if (cost === null) spent.unpriced = true;
  else spent.tokens = spent.tokens.plus(cost);
}

function usageOf({ searches, tokens, unpriced }: Spent): WebSearchUsage {
  const known = tokens.plus(webSearchFeeUsd(searches));
  return {
    searches,
    estimatedCostUsd: unpriced && known.isZero() ? null : known.toFixed(),
    partial: unpriced,
  };
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// Only a full date is kept: "3 days ago" says nothing once stored.
function fullDate(pageAge: string | null): string | null {
  if (pageAge === null) return null;
  const written = /^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/.exec(pageAge);
  const [, month = "", day = "", year = ""] = written ?? [];
  const iso = written
    ? `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`
    : /^\d{4}-\d{2}-\d{2}(?=$|T)/.exec(pageAge)?.[0];
  const parsed = sessionDateSchema.safeParse(iso);
  return parsed.success ? parsed.data.split("-").reverse().join("/") : null;
}

function pagesFrom(blocks: readonly BetaContentBlock[]): { pages: FoundPage[]; failed: boolean } {
  const results = new Map<string, { title: string; pageAge: string | null }>();
  const cited = new Map<string, { title: string; passages: Set<string>; notes: Set<string> }>();
  let failed = false;
  for (const block of blocks) {
    if (block.type === "web_search_tool_result") {
      if (!Array.isArray(block.content)) {
        failed = true;
        continue;
      }
      for (const { url, title, page_age } of block.content) {
        results.set(url, { title, pageAge: page_age });
      }
    }
    if (block.type !== "text") continue;
    for (const citation of block.citations ?? []) {
      if (citation.type !== "web_search_result_location") continue;
      const page = cited.get(citation.url) ?? {
        title: citation.title ?? "",
        passages: new Set<string>(),
        notes: new Set<string>(),
      };
      page.passages.add(citation.cited_text);
      page.notes.add(block.text.trim());
      cited.set(citation.url, page);
    }
  }
  return {
    failed,
    pages: [...cited].map(([url, page]) => ({
      url,
      title: results.get(url)?.title ?? page.title,
      updatedAt: fullDate(results.get(url)?.pageAge ?? null),
      passages: [...page.passages],
      notes: [...page.notes],
    })),
  };
}

// The provider names, in a 400, the listed domains its crawler may not read.
function unreachableDomains(error: unknown, domains: readonly string[]): string[] {
  if (!(error instanceof Anthropic.BadRequestError)) return [];
  const named = new Set([...error.message.matchAll(/'([^']+)'/g)].map(([, name]) => name));
  return domains.filter((domain) => named.has(domain));
}

function errorStep(error: unknown, spent: Spent, billed: boolean): WebSearchStep {
  if (!(error instanceof Anthropic.APIError)) throw error;
  const status: unknown = error.status;
  // A request the provider turned down was not billed; no answer at all leaves it unknown.
  const turnedDown = typeof status === "number" && status >= 400 && status < 500;
  const usage = turnedDown ? usageOf(spent) : billed ? { ...usageOf(spent), partial: true } : null;
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return { kind: "error", reason: "timeout", usage };
  }
  const notEnabled = status === 400 && /web search.*not enabled/i.test(error.message);
  return { kind: "error", reason: notEnabled ? "not_enabled" : "other", usage };
}

export function createAnthropicWebSearcher(
  { apiKey, model, onRejected }: AnthropicWebSearcherConfig,
  anthropic: AnthropicMessagesApi = new Anthropic({ apiKey }),
): ChatWebSearcher {
  return {
    async search(query, { timeoutMs }): Promise<WebSearchStep> {
      const deadline = Date.now() + timeoutMs;
      const messages: BetaMessageParam[] = [
        { role: "user", content: webSearchPrompt.render(query) },
      ];
      const blocks: BetaContentBlock[] = [];
      const spent: Spent = { searches: 0, tokens: new Decimal(0), unpriced: false };
      let domains = WEB_SOURCE_DOMAINS;

      const params = (modelId: string): MessageCreateParamsNonStreaming => ({
        model: modelId,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: webSearchPrompt.system,
        output_config: { effort: "low" },
        messages: [...messages],
        tools: [
          {
            type: "web_search_20260318",
            name: "web_search",
            max_uses: 1,
            allowed_callers: ["direct"],
            allowed_domains: [...domains],
            user_location: { type: "approximate", country: "BR", timezone: "America/Sao_Paulo" },
          },
        ],
      });
      const send = (modelId: string) =>
        anthropic.beta.messages.create(params(modelId), {
          timeout: Math.max(1, deadline - Date.now()),
          maxRetries: 0,
        });
      // Once without what the provider cannot reach, never with the list widened.
      const attempt = async (modelId: string) => {
        try {
          return await send(modelId);
        } catch (error) {
          const unreachable = unreachableDomains(error, domains);
          const reachable = domains.filter((domain) => !unreachable.includes(domain));
          const narrowed = domains !== WEB_SOURCE_DOMAINS;
          if (narrowed || unreachable.length === 0 || reachable.length === 0) throw error;
          domains = reachable;
          return send(modelId);
        }
      };

      let answeringModel = model;
      for (let call = 0; call <= MAX_CONTINUATIONS; call += 1) {
        let message: BetaMessage;
        try {
          message =
            call === 0
              ? await withPinnedFallback(
                  "haiku",
                  model,
                  (candidate) => {
                    answeringModel = candidate;
                    return Promise.resolve(attempt(candidate));
                  },
                  onRejected,
                )
              : await attempt(answeringModel);
        } catch (error) {
          return errorStep(error, spent, call > 0);
        }
        add(spent, message);
        blocks.push(...message.content);
        const paused = message.stop_reason === "pause_turn";
        // `max_uses` counts per request: continuing after a billed search would grant another.
        if (!paused || spent.searches > 0) {
          const { pages, failed } = pagesFrom(blocks);
          const usable = paused
            ? pages.length > 0
            : message.stop_reason === "end_turn" && !(failed && pages.length === 0);
          return usable
            ? { kind: "found", pages, usage: usageOf(spent) }
            : { kind: "error", reason: "other", usage: usageOf(spent) };
        }
        messages.push({ role: "assistant", content: message.content });
      }
      return { kind: "error", reason: "other", usage: usageOf(spent) };
    },
  };
}
