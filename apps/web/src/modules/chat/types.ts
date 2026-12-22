import type { SessionDate } from "@fetha/contracts";

import type { StoredWebSource } from "./stored-web";

// Client-safe view types shared by the panel, the actions and the route (docs/adr/0095).

export const chatSubjectKinds = ["asset", "option"] as const;
export type ChatSubjectKind = (typeof chatSubjectKinds)[number];

export interface ChatSubject {
  kind: ChatSubjectKind;
  ticker: string;
}

export const chatToolNames = [
  "read_asset",
  "read_price_history",
  "compute_indicators",
  "list_options",
  "read_option",
  "price_structure",
  "read_filings_and_news",
  "read_fundamentals",
] as const;
export type ChatToolName = (typeof chatToolNames)[number];

export const MAX_QUESTION_CHARS = 2000;
export const MAX_TITLE_CHARS = 80;
export const MAX_CONVERSATION_EXCHANGES = 30;
export const MAX_WEB_SEARCHES = 3;

export interface ChatModelOption {
  // Opaque to the panel; the server resolves it to a provider, a key and a model.
  id: string;
  label: string;
}

export interface ChatQuota {
  used: number;
  cap: number;
}

export interface ChatConversationSummary {
  id: string;
  title: string;
  subject: ChatSubject;
  lastAskedAt: Date;
}

// Why a question that was asked has no answer. Stored, so it reads the same when reopened.
export const chatFailureReasons = [
  "refusal",
  "truncated",
  "timeout",
  "unverified",
  "key_rejected",
  "provider_busy",
  "provider_error",
  "interrupted",
] as const;
export type ChatFailureReason = (typeof chatFailureReasons)[number];

export interface ChatReadLabel {
  tool: ChatToolName;
  ticker: string;
}

export interface ChatReadSession {
  ticker: string;
  session: SessionDate;
}

// A page a reply cites with its id in brackets ("[w1]"), unique in the conversation.
export type ChatWebSource = Pick<StoredWebSource, "id" | "url" | "site" | "title">;

export type ChatExchangeState =
  | { status: "pending" }
  | {
      status: "answered";
      reply: string;
      model: string;
      reads: ChatReadLabel[];
      // The sessions of the market data behind the reply, what it read now and what it took from
      // earlier questions; empty when it used none.
      sessions: ChatReadSession[];
      // The queries searched for this question, and the sources its reply cites, which may have
      // been found for an earlier one.
      web: { queries: string[]; sources: ChatWebSource[] };
      // Opens the structure the reply priced, when it is a catalog structure.
      builder: { href: string; structure: string } | null;
    }
  | { status: "failed"; reason: ChatFailureReason; queries: string[] };

export interface ChatExchange {
  id: string;
  question: string;
  askedAt: Date;
  state: ChatExchangeState;
}

export interface ChatCost {
  // Decimal string in US$, null when no question has a known price.
  estimatedUsd: string | null;
  // Some billed call is not in it, for want of a known price or of an answer.
  partial: boolean;
}

export interface ChatConversation extends ChatConversationSummary {
  exchanges: ChatExchange[];
  cost: ChatCost;
  // The model option its last question used, when still offered.
  modelOptionId: string | null;
}

// What the panel loads when it opens.
export type ChatPanelData = {
  conversations: ChatConversationSummary[];
  quota: ChatQuota;
} & (
  | { status: "ready"; models: ChatModelOption[]; defaultModelId: string }
  | { status: "own_key_missing" }
  | { status: "own_key_unreadable" }
);

// Why a question was not even asked: nothing stored, nothing billed.
export const chatRefusalCodes = [
  "unauthenticated",
  "terms_required",
  "invalid",
  "not_found",
  "own_key_missing",
  "own_key_unreadable",
  "model_unavailable",
  "cap_reached",
  "rate_limited",
  "conversation_full",
  "busy",
] as const;
export type ChatRefusalCode = (typeof chatRefusalCodes)[number];

export interface AskChatBody {
  // Null starts a conversation about `subject`; otherwise the conversation keeps its own subject.
  conversationId: string | null;
  subject: ChatSubject;
  question: string;
  modelId: string;
  webSearch: boolean;
}

export type ChatProgressStep =
  "thinking" | "checking" | "correcting" | "searching_web" | ChatToolName;

// The lines of the route's NDJSON response, dates as ISO strings on the wire. A refusal is not a
// line: it answers a 4xx with `{ code: ChatRefusalCode }`.
export type ChatStreamEvent =
  | { type: "accepted"; conversation: ChatConversationSummary; exchangeId: string }
  | { type: "progress"; step: ChatProgressStep; ticker: string | null }
  | {
      type: "settled";
      exchange: ChatExchange;
      cost: ChatCost;
      quota: ChatQuota;
    };
