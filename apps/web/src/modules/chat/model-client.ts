import type { ChatEffort } from "./types";

// The seam between the chat and a model provider (docs/adr/0095 section 2). Nothing here, and
// nothing stored, may take a shape only one provider reads: #453 and #458 add adapters behind it.
export interface ChatTool {
  name: string;
  description: string;
  // JSON Schema of the input object.
  inputSchema: Record<string, unknown>;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

export interface ChatModelRequest {
  system: string;
  tools: readonly ChatTool[];
  // Past exchanges in order, then the question being asked.
  messages: readonly ChatMessage[];
  // Offered for this question only: an adapter keeps them out of the prefix shared with other
  // questions (docs/adr/0098 section 5).
  questionTools: readonly ChatTool[];
  // How hard the model works on this question.
  effort: ChatEffort;
}

export interface ChatToolCall {
  id: string;
  name: string;
  input: unknown;
}

export interface ChatToolResult {
  callId: string;
  content: string;
  isError: boolean;
}

// What one billed call used, and what it cost by the provider's published prices; null when the
// model that answered has no known price.
export interface ChatCallUsage {
  model: string;
  // The three input counts are disjoint: what was neither read from the cache nor written to it.
  uncachedInputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  estimatedCostUsd: string | null;
}

export type ChatModelInput =
  | { kind: "start" }
  // `finalAnswer` withholds the tools for the rest of the turn, a correction included: the model
  // has to answer with what it read.
  | { kind: "tool_results"; results: readonly ChatToolResult[]; finalAnswer: boolean }
  | { kind: "correction"; text: string };

export type ChatModelErrorReason = "key_rejected" | "busy" | "timeout" | "other";

export type ChatModelStep =
  | { kind: "tool_calls"; calls: ChatToolCall[]; usage: ChatCallUsage }
  | { kind: "reply"; text: string; usage: ChatCallUsage }
  | { kind: "refusal"; usage: ChatCallUsage }
  | { kind: "truncated"; usage: ChatCallUsage }
  // A reply that came back unusable for any other reason; paid all the same.
  | { kind: "unusable"; usage: ChatCallUsage }
  // No reply came back. Nothing was billed, except perhaps for a `timeout`: the provider may have
  // kept generating, so it counts as a question asked, at an unknown cost.
  | { kind: "error"; reason: ChatModelErrorReason };

// One question's exchange with the model. Holds in memory whatever the provider needs back
// verbatim between calls; `next` is called once at a time, `start` first.
export interface ChatModelTurn {
  next(input: ChatModelInput, options: { timeoutMs: number }): Promise<ChatModelStep>;
}

export interface ChatModelClient {
  open(request: ChatModelRequest): ChatModelTurn;
}

export interface FoundPage {
  url: string;
  title: string;
  // dd/mm/yyyy.
  updatedAt: string | null;
  passages: string[];
  notes: string[];
}

export interface WebSearchUsage {
  searches: number;
  // Null when no part of the cost is known; `partial` when some of it is not.
  estimatedCostUsd: string | null;
  partial: boolean;
}

export type WebSearchStep =
  | { kind: "found"; pages: FoundPage[]; usage: WebSearchUsage }
  // A null usage: it may have been billed, and nothing says how much.
  | { kind: "error"; reason: "not_enabled" | "timeout" | "other"; usage: WebSearchUsage | null };

// One search on the provider, carrying the query and nothing else (docs/adr/0098 section 1).
export interface ChatWebSearcher {
  search(query: string, options: { timeoutMs: number }): Promise<WebSearchStep>;
}
