import type { SessionDate } from "@fetha/contracts";
import type { z } from "zod";

import type { chatDraftSchema } from "./request-schema";
import type { assumedPriceSchema } from "./stored-read";

import type { StoredWebSource } from "./stored-web";

// Client-safe view types shared by the panel, the actions and the route (docs/adr/0095).

// Named by ticker; an exchange rate's ticker is its pair ("USDBRL").
export const chatMarketSubjectKinds = ["asset", "option", "exchange_rate"] as const;
// Kept somewhere, and named by the id its own module gives it.
export const chatStoredSubjectKinds = [
  "held_operation",
  "contemplated_operation",
  "suggestion",
] as const;
export const chatSubjectKinds = [
  ...chatMarketSubjectKinds,
  ...chatStoredSubjectKinds,
  "draft_operation",
] as const;
export type ChatSubjectKind = (typeof chatSubjectKinds)[number];

// An operation on the screen that was not saved: the builder's or a plan's, with the recipe a plan
// came from, whose exit and roll rules go with it.
export type ChatOperationDraft = z.infer<typeof chatDraftSchema>;

// `ticker` is the underlying for every kind but "option". The server never trusts the one sent
// beside an id: it stores the one it reads.
export type ChatSubject =
  | { kind: (typeof chatMarketSubjectKinds)[number]; ticker: string }
  | { kind: (typeof chatStoredSubjectKinds)[number]; ticker: string; id: string }
  | { kind: "draft_operation"; ticker: string; draft: ChatOperationDraft };

export const chatToolNames = [
  "read_asset",
  "read_price_history",
  "compute_indicators",
  "list_options",
  "read_option",
  "price_structure",
  "read_filings_and_news",
  "read_fundamentals",
  "read_chart_readings",
  "read_operation",
  "compare_operation",
  "read_exchange_rate",
  "read_expected_range",
  "read_relative_strength",
] as const;
export type ChatToolName = (typeof chatToolNames)[number];

export const MAX_QUESTION_CHARS = 2000;
export const MAX_TITLE_CHARS = 80;
export const MAX_CONVERSATION_EXCHANGES = 30;
export const MAX_WEB_SEARCHES = 3;

export const chatEfforts = ["low", "medium", "high"] as const;
export type ChatEffort = (typeof chatEfforts)[number];
export const DEFAULT_CHAT_EFFORT: ChatEffort = "medium";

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
// A price behind a reply that is not a close: the investor's own, or the one the engine gives an
// option whose underlying the investor moved.
// `close` is the one it stands in for, null when Fetha holds none.
export type ChatAssumedPrice = z.infer<typeof assumedPriceSchema>;

export type ChatExchangeState =
  | { status: "pending" }
  | {
      status: "answered";
      reply: string;
      model: string;
      effort: ChatEffort;
      reads: ChatReadLabel[];
      // The sessions of the market data behind the reply, what it read now and what it took from
      // earlier questions; empty when it used none.
      sessions: ChatReadSession[];
      // The queries searched for this question, and the sources its reply cites, which may have
      // been found for an earlier one.
      web: { queries: string[]; sources: ChatWebSource[] };
      assumedPrices: ChatAssumedPrice[];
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

export type OpenChatConversationResult =
  { status: "ok"; conversation: ChatConversation } | { status: "not_found" };

// Why a question was not even asked: nothing stored, nothing billed.
export const chatRefusalCodes = [
  "unauthenticated",
  "terms_required",
  "invalid",
  "not_found",
  "subject_gone",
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
  // Null starts a conversation about `subject`; otherwise the conversation keeps its own subject,
  // except that a draft on the same underlying is replaced by the one on the screen.
  conversationId: string | null;
  subject: ChatSubject;
  question: string;
  modelId: string;
  webSearch: boolean;
  effort: ChatEffort;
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
