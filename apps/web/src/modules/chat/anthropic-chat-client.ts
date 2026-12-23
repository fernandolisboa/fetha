import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  BetaMessageParam,
  BetaTool,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { ModelFamily } from "@fetha/contracts";

import { estimateCostUsd, withPinnedFallback } from "@/modules/ai-models";

import type {
  ChatCallUsage,
  ChatModelClient,
  ChatModelErrorReason,
  ChatModelInput,
  ChatModelRequest,
  ChatModelStep,
  ChatModelTurn,
  ChatTool,
} from "./model-client";

// Thinking included.
const MAX_OUTPUT_TOKENS = 16_000;
// The top-level effort of every request: a change there invalidates the prompt cache, so another
// level goes in a system message after the question
// (https://platform.claude.com/docs/en/build-with-claude/effort-per-message).
const BASE_EFFORT = "medium";
const END_TURN_STOP_REASONS = new Set(["end_turn", "stop_sequence"]);

export interface AnthropicChatClientConfig {
  apiKey: string;
  model: string;
  family: ModelFamily;
  onRejected?: (modelId: string) => void;
}

export interface AnthropicMessagesApi {
  beta: {
    messages: {
      create(
        params: MessageCreateParamsNonStreaming,
        options: { timeout: number; maxRetries: number },
      ): PromiseLike<BetaMessage>;
    };
  };
}

function usageOf(message: BetaMessage): ChatCallUsage {
  const tokens = {
    uncachedInputTokens: message.usage.input_tokens,
    cachedInputTokens: message.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    outputTokens: message.usage.output_tokens,
  };
  // Without the breakdown every write is taken as a 5-minute one.
  const cacheWrite1hTokens = message.usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  return {
    model: message.model,
    ...tokens,
    estimatedCostUsd: estimateCostUsd(message.model, { ...tokens, cacheWrite1hTokens }),
  };
}

// The parts of a request that outlive a question (docs/adr/0095 section 12). The API requires
// them ahead of the 5-minute automatic breakpoint.
const STABLE = { type: "ephemeral", ttl: "1h" } as const;

// The last past reply carries the breakpoint: the question after it is rendered differently once
// it is itself history, so nothing from there on can be read by a later question.
function toMessages(
  history: ChatModelRequest["messages"],
  { markHistory }: { markHistory: boolean },
): BetaMessageParam[] {
  const lastPastReply = markHistory ? history.length - 2 : -1;
  return history.map(({ role, text }, index) => ({
    role,
    content: [
      {
        type: "text",
        text,
        ...(index === lastPastReply && role === "assistant" ? { cache_control: STABLE } : {}),
      },
    ],
  }));
}

function toTool(tool: ChatTool): BetaTool {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: { ...tool.inputSchema, type: "object" },
  };
}

// Appended after the question, a tool reaches the model without changing `tools`, which opens the
// cached prefix (docs/adr/0098 section 5).
function toolAdditions(tools: readonly ChatTool[]): BetaMessageParam {
  return {
    role: "system",
    content: tools.map((tool) => ({
      type: "tool_addition",
      tool: { type: "tool_definition", definition: toTool(tool) },
    })),
  };
}

function effortChange(effort: ChatModelRequest["effort"]): BetaMessageParam {
  return { role: "system", content: [], output_config: { effort } };
}

function stepFrom(message: BetaMessage): ChatModelStep {
  const usage = usageOf(message);
  if (message.stop_reason === "refusal") return { kind: "refusal", usage };
  if (message.stop_reason === "max_tokens") return { kind: "truncated", usage };
  if (message.stop_reason === "tool_use") {
    // Every tool_use block needs its result on the next call, wherever it sits.
    const calls = message.content.flatMap((block) =>
      block.type === "tool_use" ? [{ id: block.id, name: block.name, input: block.input }] : [],
    );
    return calls.length > 0 ? { kind: "tool_calls", calls, usage } : { kind: "unusable", usage };
  }
  if (message.stop_reason === null || !END_TURN_STOP_REASONS.has(message.stop_reason)) {
    return { kind: "unusable", usage };
  }
  // Only the text after the last fallback block is the answering model's own.
  const lastFallback = message.content.findLastIndex((block) => block.type === "fallback");
  const text = message.content
    .slice(lastFallback + 1)
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("");
  return text.trim().length > 0 ? { kind: "reply", text, usage } : { kind: "unusable", usage };
}

function errorReason(error: unknown): ChatModelErrorReason {
  if (!(error instanceof Anthropic.APIError)) throw error;
  if (error instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
  const status: unknown = error.status;
  if (status === 401 || status === 403) return "key_rejected";
  if (status === 429 || status === 529) return "busy";
  return "other";
}

function userContent(input: Exclude<ChatModelInput, { kind: "start" }>): BetaMessageParam {
  if (input.kind === "correction") return { role: "user", content: input.text };
  return {
    role: "user",
    content: input.results.map((result) => ({
      type: "tool_result",
      tool_use_id: result.callId,
      content: result.content,
      ...(result.isError ? { is_error: true } : {}),
    })),
  };
}

export function createAnthropicChatClient(
  { apiKey, model, family, onRejected }: AnthropicChatClientConfig,
  anthropic: AnthropicMessagesApi = new Anthropic({ apiKey }),
): ChatModelClient {
  return {
    open(request: ChatModelRequest): ChatModelTurn {
      const messages = toMessages(request.messages, { markHistory: true });
      const changesEffort = request.effort !== BASE_EFFORT;
      if (changesEffort) messages.push(effortChange(request.effort));
      if (request.questionTools.length > 0) messages.push(toolAdditions(request.questionTools));
      const tools = request.tools.map(toTool);
      // Haiku has no server-side fallback (docs/adr/0068).
      const fallback = family !== "haiku";
      const betas = [
        ...(fallback ? ["server-side-fallback-2026-07-01"] : []),
        ...(changesEffort ? ["mid-conversation-output-config-2026-07-01"] : []),
        ...(request.questionTools.length > 0 ? ["inline-tools-2026-09-15"] : []),
      ];
      let toolsWithheld = false;
      let answeringModel: string | null = null;

      const create = (modelId: string, timeoutMs: number) =>
        anthropic.beta.messages.create(
          {
            model: modelId,
            max_tokens: MAX_OUTPUT_TOKENS,
            system: [{ type: "text", text: request.system, cache_control: STABLE }],
            cache_control: { type: "ephemeral" },
            tools,
            messages: [...messages],
            thinking: { type: "adaptive" },
            output_config: { effort: BASE_EFFORT },
            // Listed but not callable: dropping the tools would change the cached prefix.
            ...(toolsWithheld ? { tool_choice: { type: "none" as const } } : {}),
            ...(betas.length > 0 ? { betas } : {}),
            ...(fallback ? { fallbacks: "default" as const } : {}),
          },
          { timeout: timeoutMs, maxRetries: 0 },
        );

      return {
        async next(input, { timeoutMs }): Promise<ChatModelStep> {
          if (input.kind !== "start") messages.push(userContent(input));
          if (input.kind === "tool_results" && input.finalAnswer) {
            toolsWithheld = true;
            // A changed `tool_choice` leaves the messages uncached, so writing the history for
            // an hour here would be paid for and read by nobody.
            messages.splice(
              0,
              request.messages.length,
              ...toMessages(request.messages, { markHistory: false }),
            );
          }

          let message: BetaMessage;
          try {
            if (answeringModel === null) {
              let used = model;
              message = await withPinnedFallback(
                family,
                model,
                (candidate) => {
                  used = candidate;
                  return Promise.resolve(create(candidate, timeoutMs));
                },
                onRejected,
              );
              answeringModel = used;
            } else {
              message = await create(answeringModel, timeoutMs);
            }
          } catch (error) {
            return { kind: "error", reason: errorReason(error) };
          }
          // Back verbatim, thinking blocks included (docs/adr/0095 section 2).
          messages.push({ role: "assistant", content: message.content });
          return stepFrom(message);
        },
      };
    },
  };
}
