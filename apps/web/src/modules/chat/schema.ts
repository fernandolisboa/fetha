import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

import { user } from "../auth/schema";

import type { PricedStructure } from "./tools/tool";
import {
  chatEfforts,
  chatFailureReasons,
  chatStoredSubjectKinds,
  chatSubjectKinds,
  DEFAULT_CHAT_EFFORT,
  MAX_QUESTION_CHARS,
  MAX_TITLE_CHARS,
  type ChatAssumedPrice,
  type ChatEffort,
  type ChatOperationDraft,
  type ChatReadSession,
} from "./types";
import type { StoredRead } from "./stored-read";
import type { StoredWebSearch } from "./stored-web";

export const chatStatuses = ["pending", "answered", "failed"] as const;
export type ChatStatus = (typeof chatStatuses)[number];

const quoted = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

export const chatConversations = pgTable(
  "chat_conversations",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    subjectKind: text("subject_kind").notNull(),
    subjectTicker: text("subject_ticker").notNull(),
    // No foreign key: a closed or deleted operation must leave the conversation readable
    // (docs/adr/0097 section 8).
    subjectId: text("subject_id"),
    subjectDraft: jsonb("subject_draft").$type<ChatOperationDraft>(),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastAskedAt: timestamp("last_asked_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("chat_conversations_user_id_last_asked_at_idx").on(table.userId, table.lastAskedAt),
    uniqueIndex("chat_conversations_id_user_id_idx").on(table.id, table.userId),
    check(
      "chat_conversations_subject_kind_check",
      sql`${table.subjectKind} in (${quoted(chatSubjectKinds)})`,
    ),
    check(
      "chat_conversations_subject_id_check",
      sql`(${table.subjectKind} in (${quoted(chatStoredSubjectKinds)})) = (${table.subjectId} is not null)`,
    ),
    check(
      "chat_conversations_subject_draft_check",
      sql`(${table.subjectKind} = 'draft_operation') = (${table.subjectDraft} is not null)`,
    ),
    check(
      "chat_conversations_title_check",
      sql`length(trim(${table.title})) > 0 and char_length(${table.title}) <= ${sql.raw(String(MAX_TITLE_CHARS))}`,
    ),
  ],
);

// One row per question asked, with no text and no link to its conversation: what the monthly cap
// counts, so it has to outlive a deleted conversation (docs/adr/0095 section 9).
export const chatUsage = pgTable(
  "chat_usage",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    askedAt: timestamp("asked_at", { withTimezone: true }).defaultNow().notNull(),
    status: text("status").$type<ChatStatus>().notNull().default("pending"),
    model: text("model"),
    uncachedInputTokens: integer("uncached_input_tokens").notNull().default(0),
    cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    modelReplies: integer("model_replies").notNull().default(0),
    webSearches: integer("web_searches").notNull().default(0),
    estimatedCostUsd: numeric("estimated_cost_usd", { mode: "string" }),
    // A billed call is missing from the estimate: no known price, or no answer to read it from.
    costPartial: boolean("cost_partial").notNull().default(false),
  },
  (table) => [
    index("chat_usage_user_id_asked_at_idx").on(table.userId, table.askedAt),
    uniqueIndex("chat_usage_id_user_id_idx").on(table.id, table.userId),
    check("chat_usage_status_check", sql`${table.status} in (${quoted(chatStatuses)})`),
    check(
      "chat_usage_counts_check",
      sql`${table.uncachedInputTokens} >= 0 and ${table.cachedInputTokens} >= 0 and ${table.cacheWriteTokens} >= 0 and ${table.outputTokens} >= 0 and ${table.modelReplies} >= 0 and ${table.webSearches} >= 0`,
    ),
  ],
);

export const chatExchanges = pgTable(
  "chat_exchanges",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id").notNull(),
    usageId: text("usage_id").notNull(),
    position: integer("position").notNull(),
    question: text("question").notNull(),
    status: text("status").$type<ChatStatus>().notNull().default("pending"),
    facts: jsonb("facts").$type<StoredRead[]>().notNull().default([]),
    reply: text("reply"),
    webSearches: jsonb("web_searches").$type<StoredWebSearch[]>().notNull().default([]),
    failureReason: text("failure_reason"),
    // The newest session in the market when asked, and the sessions behind the reply.
    newestClose: date("newest_close", { mode: "string" }),
    // The subject's state when asked (`ChatSubjectData.state`); null for an asset or an option.
    subjectState: text("subject_state"),
    sessions: jsonb("sessions").$type<ChatReadSession[]>().notNull().default([]),
    assumedPrices: jsonb("assumed_prices").$type<ChatAssumedPrice[]>().notNull().default([]),
    promptVersion: text("prompt_version").notNull(),
    modelOptionId: text("model_option_id").notNull(),
    effort: text("effort").$type<ChatEffort>().notNull().default(DEFAULT_CHAT_EFFORT),
    structure: jsonb("structure").$type<PricedStructure | null>(),
    askedAt: timestamp("asked_at", { withTimezone: true }).defaultNow().notNull(),
    settledAt: timestamp("settled_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("chat_exchanges_conversation_id_position_idx").on(
      table.conversationId,
      table.position,
    ),
    index("chat_exchanges_user_id_conversation_id_idx").on(table.userId, table.conversationId),
    foreignKey({
      name: "chat_exchanges_conversation_id_user_id_fk",
      columns: [table.conversationId, table.userId],
      foreignColumns: [chatConversations.id, chatConversations.userId],
    }).onDelete("cascade"),
    foreignKey({
      name: "chat_exchanges_usage_id_user_id_fk",
      columns: [table.usageId, table.userId],
      foreignColumns: [chatUsage.id, chatUsage.userId],
    }),
    check("chat_exchanges_status_check", sql`${table.status} in (${quoted(chatStatuses)})`),
    check("chat_exchanges_effort_check", sql`${table.effort} in (${quoted(chatEfforts)})`),
    check("chat_exchanges_position_check", sql`${table.position} >= 0`),
    check(
      "chat_exchanges_question_check",
      sql`length(trim(${table.question})) > 0 and char_length(${table.question}) <= ${sql.raw(String(MAX_QUESTION_CHARS))}`,
    ),
    check(
      "chat_exchanges_failure_reason_check",
      sql`${table.failureReason} in (${quoted(chatFailureReasons)})`,
    ),
    check(
      "chat_exchanges_reply_iff_answered_check",
      sql`(${table.status} = 'answered') = (${table.reply} is not null)`,
    ),
    check(
      "chat_exchanges_reason_iff_failed_check",
      sql`(${table.status} = 'failed') = (${table.failureReason} is not null)`,
    ),
  ],
);
