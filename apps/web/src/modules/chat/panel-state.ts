import { Decimal } from "decimal.js";

import { t, type ChatNoticeCode } from "./strings";
import { subjectKey } from "./subject-key";
import {
  MAX_CONVERSATION_EXCHANGES,
  MAX_QUESTION_CHARS,
  type ChatConversation,
  type ChatConversationSummary,
  type ChatCost,
  type ChatExchange,
  type ChatModelOption,
  type ChatPanelData,
  type ChatProgressStep,
  type ChatQuota,
  type ChatRefusalCode,
  type ChatSubject,
} from "./types";

export type ChatSetup = "own_key_missing" | "own_key_unreadable";

export interface ProgressLine {
  step: ChatProgressStep;
  ticker: string | null;
}

export interface PanelState {
  screen: ChatSubject;
  load: "loading" | "ready" | "failed";
  setup: ChatSetup | null;
  models: ChatModelOption[];
  modelId: string | null;
  conversations: ChatConversationSummary[];
  quota: ChatQuota | null;
  // Bumped on every switch of conversation; the log remounts on it so reopening announces nothing.
  view: number;
  conversationId: string | null;
  title: string | null;
  subject: ChatSubject;
  exchanges: ChatExchange[];
  cost: ChatCost | null;
  // Pending exchanges whose answer could not be read back.
  lost: Partial<Record<string, true>>;
  progress: Partial<Record<string, ProgressLine[]>>;
  opening: string | null;
  draft: string;
  // The suggestion the draft still holds as it came, which the next one replaces.
  suggestion: string | null;
  // Off in every new or reopened conversation (docs/adr/0098).
  webSearch: boolean;
  notice: ChatNoticeCode | null;
}

export type PanelEvent =
  | { type: "opened" }
  | { type: "screen_changed"; screen: ChatSubject }
  | { type: "panel_loaded"; data: ChatPanelData }
  | { type: "panel_failed" }
  | { type: "new_conversation" }
  | { type: "conversation_opening"; id: string }
  | { type: "conversation_opened"; conversation: ChatConversation }
  | { type: "conversation_open_failed"; id: string; code: "not_found" | "open_failed" }
  | { type: "renamed"; id: string; title: string }
  | { type: "deleted"; id: string }
  | { type: "model_selected"; id: string }
  | { type: "draft_changed"; value: string }
  | { type: "web_search_toggled"; on: boolean }
  | { type: "question_suggested"; question: string }
  | { type: "asked"; localId: string; question: string; at: Date }
  | {
      type: "accepted";
      localId: string;
      exchangeId: string;
      conversation: ChatConversationSummary;
    }
  | ({ type: "progressed"; exchangeId: string } & ProgressLine)
  | {
      type: "settled";
      exchange: ChatExchange;
      cost: ChatCost;
      quota: ChatQuota;
    }
  | { type: "refetched"; conversation: ChatConversation }
  | { type: "refused"; localId: string; code: ChatRefusalCode }
  | { type: "send_failed"; localId: string }
  | { type: "lost"; exchangeId: string }
  | { type: "following"; exchangeId: string }
  | { type: "retry"; question: string };

export function initialPanelState(screen: ChatSubject): PanelState {
  return {
    screen,
    load: "loading",
    setup: null,
    models: [],
    modelId: null,
    conversations: [],
    quota: null,
    view: 0,
    conversationId: null,
    title: null,
    subject: screen,
    exchanges: [],
    cost: null,
    lost: {},
    progress: {},
    opening: null,
    draft: "",
    suggestion: null,
    webSearch: false,
    notice: null,
  };
}

function blankConversation(state: PanelState): PanelState {
  return {
    ...state,
    view: state.view + 1,
    conversationId: null,
    title: null,
    subject: state.screen,
    exchanges: [],
    cost: null,
    opening: null,
    webSearch: false,
    notice: null,
  };
}

// A draft on screen replaces the one a conversation was started with (docs/adr/0097 section 1).
function adopted(state: PanelState, subject: ChatSubject): ChatSubject {
  return subjectKey(subject) === subjectKey(state.screen) ? state.screen : subject;
}

const isPending = (exchange: ChatExchange) => exchange.state.status === "pending";

const typedDraft = ({ draft, suggestion }: PanelState) => (draft === suggestion ? "" : draft);

function joinedDraft(draft: string, question: string): string {
  if (draft.trim() === "") return question;
  return draft.includes(question) ? draft : `${draft}\n${question}`;
}

function draftWithinLimit(draft: string, question: string): string {
  const joined = joinedDraft(draft, question);
  return draft.trim() !== "" && joined.length > MAX_QUESTION_CHARS ? draft : joined;
}

function withoutExchange(state: PanelState, localId: string, notice: ChatNoticeCode): PanelState {
  const dropped = state.exchanges.find((exchange) => exchange.id === localId);
  if (!dropped) return state;
  return {
    ...state,
    exchanges: state.exchanges.filter((exchange) => exchange.id !== localId),
    draft: dropped.question,
    notice,
  };
}

function replaceExchange(
  state: PanelState,
  id: string,
  change: (exchange: ChatExchange) => ChatExchange,
): PanelState {
  return {
    ...state,
    exchanges: state.exchanges.map((exchange) =>
      exchange.id === id ? change(exchange) : exchange,
    ),
  };
}

function summaryOf({
  id,
  title,
  subject,
  lastAskedAt,
}: ChatConversationSummary): ChatConversationSummary {
  return { id, title, subject, lastAskedAt };
}

export function panelReducer(state: PanelState, event: PanelEvent): PanelState {
  switch (event.type) {
    case "opened": {
      const next = state.exchanges.some(isPending) ? state : blankConversation(state);
      return { ...next, load: "loading" };
    }
    case "screen_changed": {
      const same = subjectKey(state.subject) === subjectKey(event.screen);
      return { ...state, screen: event.screen, subject: same ? event.screen : state.subject };
    }
    case "panel_loaded": {
      const { data } = event;
      const models = data.status === "ready" ? data.models : [];
      const kept = models.some((model) => model.id === state.modelId) ? state.modelId : null;
      return {
        ...state,
        load: "ready",
        setup: data.status === "ready" ? null : data.status,
        models,
        modelId: kept ?? (data.status === "ready" ? data.defaultModelId : null),
        conversations: data.conversations,
        quota: data.quota,
      };
    }
    case "panel_failed":
      return { ...state, load: "failed" };
    case "new_conversation":
      return blankConversation(state);
    case "conversation_opening":
      return { ...blankConversation(state), opening: event.id };
    case "conversation_opened": {
      const { conversation } = event;
      if (state.opening !== conversation.id) return state;
      const offered = state.models.some((model) => model.id === conversation.modelOptionId);
      return {
        ...state,
        opening: null,
        conversationId: conversation.id,
        title: conversation.title,
        subject: adopted(state, conversation.subject),
        exchanges: conversation.exchanges,
        cost: conversation.cost,
        modelId: offered ? conversation.modelOptionId : state.modelId,
      };
    }
    case "conversation_open_failed":
      return state.opening === event.id ? { ...state, opening: null, notice: event.code } : state;
    case "renamed":
      return {
        ...state,
        title: state.conversationId === event.id ? event.title : state.title,
        conversations: state.conversations.map((item) =>
          item.id === event.id ? { ...item, title: event.title } : item,
        ),
      };
    case "deleted": {
      const next = state.conversationId === event.id ? blankConversation(state) : state;
      return { ...next, conversations: next.conversations.filter((item) => item.id !== event.id) };
    }
    case "model_selected":
      return {
        ...state,
        modelId: event.id,
        notice: state.notice === "model_unavailable" ? null : state.notice,
      };
    case "draft_changed":
      return { ...state, draft: event.value };
    case "web_search_toggled":
      return { ...state, webSearch: event.on };
    case "question_suggested": {
      const elsewhere =
        subjectKey(state.subject) !== subjectKey(state.screen) && !state.exchanges.some(isPending);
      const next = elsewhere ? blankConversation(state) : state;
      const draft = draftWithinLimit(typedDraft(next), event.question);
      return { ...next, draft, suggestion: draft === event.question ? draft : null };
    }
    case "asked":
      return {
        ...state,
        draft: "",
        suggestion: null,
        notice: null,
        exchanges: [
          ...state.exchanges,
          {
            id: event.localId,
            question: event.question,
            askedAt: event.at,
            state: { status: "pending" },
          },
        ],
      };
    case "accepted": {
      const conversations = [
        summaryOf(event.conversation),
        ...state.conversations.filter((item) => item.id !== event.conversation.id),
      ];
      if (!state.exchanges.some((exchange) => exchange.id === event.localId)) {
        return { ...state, conversations };
      }
      return {
        ...replaceExchange(state, event.localId, (exchange) => ({
          ...exchange,
          id: event.exchangeId,
        })),
        conversations,
        conversationId: event.conversation.id,
        title: event.conversation.title,
        subject: adopted(state, event.conversation.subject),
      };
    }
    case "progressed": {
      const lines = state.progress[event.exchangeId] ?? [];
      const last = lines.at(-1);
      if (last?.step === event.step && last.ticker === event.ticker) return state;
      return {
        ...state,
        progress: {
          ...state.progress,
          [event.exchangeId]: [...lines, { step: event.step, ticker: event.ticker }],
        },
      };
    }
    case "settled": {
      const shown = state.exchanges.some((exchange) => exchange.id === event.exchange.id);
      return {
        ...replaceExchange(state, event.exchange.id, () => event.exchange),
        cost: shown ? event.cost : state.cost,
        quota: event.quota,
      };
    }
    case "refetched":
      return state.conversationId === event.conversation.id
        ? {
            ...state,
            exchanges: event.conversation.exchanges,
            cost: event.conversation.cost,
          }
        : state;
    case "refused": {
      const next = withoutExchange(state, event.localId, event.code);
      return event.code === "own_key_missing" || event.code === "own_key_unreadable"
        ? { ...next, setup: event.code }
        : next;
    }
    case "send_failed":
      return withoutExchange(state, event.localId, "send_failed");
    case "lost":
      return { ...state, lost: { ...state.lost, [event.exchangeId]: true } };
    case "following":
      return { ...state, lost: { ...state.lost, [event.exchangeId]: undefined } };
    case "retry":
      return {
        ...state,
        draft: joinedDraft(typedDraft(state), event.question),
        suggestion: null,
        notice: null,
      };
  }
}

export type ChatBlock = ChatSetup | "cap_reached" | "conversation_full";

const dollars = (cost: Decimal, rounding: Decimal.Rounding) =>
  `US$ ${cost.toFixed(2, rounding).replace(".", ",")}`;

function formatCost({ estimatedUsd, partial }: ChatCost): string | null {
  if (estimatedUsd === null) return null;
  const cost = new Decimal(estimatedUsd);
  // A partial sum is a floor, so it rounds down, and a floor of zero says nothing.
  if (partial) {
    return cost.lessThan("0.01") ? null : t.costAtLeast(dollars(cost, Decimal.ROUND_DOWN));
  }
  if (cost.greaterThan(0) && cost.lessThan("0.01")) return t.costBelowCent;
  return t.costAbout(dollars(cost, Decimal.ROUND_HALF_UP));
}

export function panelView(state: PanelState) {
  const pending = state.exchanges.some(isPending);
  const screenKey = subjectKey(state.screen);
  const onScreen = (item: ChatConversationSummary) => subjectKey(item.subject) === screenKey;
  const aboutScreen = subjectKey(state.subject) === screenKey;
  const blocked: ChatBlock | null =
    state.setup ??
    (state.quota && state.quota.used >= state.quota.cap
      ? "cap_reached"
      : state.exchanges.length >= MAX_CONVERSATION_EXCHANGES
        ? "conversation_full"
        : null);
  return {
    pending,
    blocked,
    title: state.title ?? t.title,
    history: [
      ...state.conversations.filter(onScreen),
      ...state.conversations.filter((item) => !onScreen(item)),
    ],
    aboutScreen,
    foreign: aboutScreen ? null : state.subject,
    cost: state.cost === null ? null : formatCost(state.cost),
    canSend:
      state.load === "ready" &&
      state.opening === null &&
      state.modelId !== null &&
      !pending &&
      blocked === null &&
      state.draft.trim() !== "" &&
      state.draft.length <= MAX_QUESTION_CHARS,
  };
}
