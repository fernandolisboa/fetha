import { and, asc, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { sessionDateSchema, type SessionDate } from "@fetha/contracts";
import { Decimal } from "decimal.js";

import type { Executor } from "@/db/client";
import { UserScopedRepository } from "@/lib/user-scoped-repository";
import { modelDisplayName } from "@/modules/ai-models/client";

import type { ChatCallUsage, WebSearchUsage } from "./model-client";
import { chatConversations, chatExchanges, chatUsage } from "./schema";
import {
  parseAssumedPrices,
  parseReadSessions,
  parseStoredReads,
  type StoredRead,
} from "./stored-read";
import { parseStoredWebSearches, type StoredWebSearch, type StoredWebSource } from "./stored-web";
import { subjectColumns, subjectOfRow } from "./subject-row";
import type { PricedStructure } from "./tools/tool";
import {
  chatFailureReasons,
  MAX_CONVERSATION_EXCHANGES,
  MAX_TITLE_CHARS,
  type ChatAssumedPrice,
  type ChatConversationSummary,
  type ChatCost,
  type ChatEffort,
  type ChatExchange,
  type ChatExchangeState,
  type ChatFailureReason,
  type ChatQuota,
  type ChatReadLabel,
  type ChatReadSession,
  type ChatSubject,
  type ChatWebSource,
} from "./types";
import { markedSourceIds } from "./web-sources";

export const MONTHLY_QUESTION_CAP = 300;
export const PENDING_TTL_MS = 10 * 60 * 1000;
export const MAX_PENDING_QUESTIONS = 3;
export const MAX_LISTED_CONVERSATIONS = 500;

export interface ReserveQuestionInput {
  // Null creates a conversation about `subject`; otherwise the stored subject stands, except that
  // a draft conversation takes the draft given.
  conversationId: string | null;
  subject: ChatSubject;
  question: string;
  newestClose: SessionDate | null;
  subjectState: string | null;
  promptVersion: string;
  modelOptionId: string;
  effort: ChatEffort;
  now: Date;
}

export type ReserveQuestionResult =
  | {
      status: "ok";
      conversation: ChatConversationSummary;
      exchangeId: string;
      usageId: string;
    }
  | { status: "not_found" | "busy" | "conversation_full" | "cap_reached" };

export type SettleQuestionInput = {
  exchangeId: string;
  usageId: string;
  facts: StoredRead[];
  sessions: ChatReadSession[];
  webSearches: StoredWebSearch[];
  assumedPrices: ChatAssumedPrice[];
  now: Date;
} & (
  | { status: "answered"; reply: string; structure: PricedStructure | null }
  | { status: "failed"; reason: ChatFailureReason }
);

export interface PastAnsweredExchange {
  question: string;
  reply: string;
  newestClose: SessionDate | null;
  subjectState: string | null;
  reads: StoredRead[];
  webSearches: StoredWebSearch[];
  assumedPrices: ChatAssumedPrice[];
}

export interface StoredConversation {
  summary: ChatConversationSummary;
  exchanges: ChatExchange[];
  cost: ChatCost;
  lastModelOptionId: string | null;
}

export function conversationTitle(question: string): string {
  const oneLine = question.replace(/\s+/g, " ").trim();
  return Array.from(oneLine).slice(0, MAX_TITLE_CHARS).join("").trim();
}

function toSummary(row: typeof chatConversations.$inferSelect): ChatConversationSummary {
  return {
    id: row.id,
    title: row.title,
    subject: subjectOfRow(row),
    lastAskedAt: row.lastAskedAt,
  };
}

function readLabels(reads: readonly StoredRead[]): ChatReadLabel[] {
  const labels = new Map(
    reads.map(({ tool, ticker }) => [`${tool}:${ticker}`, { tool, ticker }] as const),
  );
  return [...labels.values()];
}

// The queries of the exchange, and the sources its reply marks, found for it or an earlier one.
function queriesOf(row: typeof chatExchanges.$inferSelect): string[] {
  return parseStoredWebSearches(row.webSearches).map((search) => search.query);
}

function webOf(
  row: typeof chatExchanges.$inferSelect,
  sources: ReadonlyMap<string, StoredWebSource>,
): { queries: string[]; sources: ChatWebSource[] } {
  return {
    queries: queriesOf(row),
    sources: markedSourceIds(row.reply ?? "").flatMap((id) => {
      const source = sources.get(id);
      return source ? [{ id, url: source.url, site: source.site, title: source.title }] : [];
    }),
  };
}

function toState(
  row: typeof chatExchanges.$inferSelect,
  model: string | null,
  sources: ReadonlyMap<string, StoredWebSource>,
  now: Date,
): ChatExchangeState {
  switch (row.status) {
    case "pending":
      return now.getTime() - row.askedAt.getTime() > PENDING_TTL_MS
        ? { status: "failed", reason: "interrupted", queries: queriesOf(row) }
        : { status: "pending" };
    case "failed":
      return {
        status: "failed",
        reason:
          chatFailureReasons.find((reason) => reason === row.failureReason) ?? "provider_error",
        queries: queriesOf(row),
      };
    case "answered":
      return {
        status: "answered",
        reply: row.reply ?? "",
        model: modelDisplayName(model ?? ""),
        effort: row.effort,
        reads: readLabels(parseStoredReads(row.facts)),
        sessions: parseReadSessions(row.sessions),
        web: webOf(row, sources),
        assumedPrices: parseAssumedPrices(row.assumedPrices),
        builder: row.structure
          ? { href: `/carteira/nova-operacao?conversa=${row.id}`, structure: row.structure.name }
          : null,
      };
  }
}

export class ChatRepository extends UserScopedRepository {
  async listConversations(): Promise<ChatConversationSummary[]> {
    const rows = await this.db
      .select()
      .from(chatConversations)
      .where(eq(chatConversations.userId, this.userId))
      .orderBy(desc(chatConversations.lastAskedAt), desc(chatConversations.id))
      .limit(MAX_LISTED_CONVERSATIONS);
    return rows.map(toSummary);
  }

  async findConversation(
    id: string,
    executor: Executor = this.db,
  ): Promise<ChatConversationSummary | null> {
    const [row] = await executor
      .select()
      .from(chatConversations)
      .where(this.ownConversation(id))
      .limit(1);
    return row ? toSummary(row) : null;
  }

  async getConversation(id: string, now: Date): Promise<StoredConversation | null> {
    const summary = await this.findConversation(id);
    if (!summary) return null;
    const rows = await this.db
      .select({
        exchange: chatExchanges,
        model: chatUsage.model,
        estimatedCostUsd: chatUsage.estimatedCostUsd,
        costPartial: chatUsage.costPartial,
      })
      .from(chatExchanges)
      .innerJoin(
        chatUsage,
        and(eq(chatUsage.id, chatExchanges.usageId), eq(chatUsage.userId, this.userId)),
      )
      .where(and(eq(chatExchanges.userId, this.userId), eq(chatExchanges.conversationId, id)))
      .orderBy(asc(chatExchanges.position));
    const costs = rows.flatMap((row) =>
      row.estimatedCostUsd === null ? [] : [new Decimal(row.estimatedCostUsd)],
    );
    // A failed question's ids can be given again, so only answered rows name a source.
    const sources = new Map(
      rows
        .filter(({ exchange }) => exchange.status === "answered")
        .flatMap(({ exchange }) => parseStoredWebSearches(exchange.webSearches))
        .flatMap((search) => search.sources)
        .map((source) => [source.id, source]),
    );
    return {
      summary,
      exchanges: rows.map(({ exchange, model }) => ({
        id: exchange.id,
        question: exchange.question,
        askedAt: exchange.askedAt,
        state: toState(exchange, model, sources, now),
      })),
      cost: {
        estimatedUsd:
          costs.length === 0
            ? null
            : costs.reduce((sum, cost) => sum.plus(cost), new Decimal(0)).toFixed(),
        partial: rows.some((row) => row.costPartial),
      },
      lastModelOptionId: rows.at(-1)?.exchange.modelOptionId ?? null,
    };
  }

  async answeredExchanges(conversationId: string): Promise<PastAnsweredExchange[]> {
    const rows = await this.db
      .select()
      .from(chatExchanges)
      .where(
        and(
          eq(chatExchanges.userId, this.userId),
          eq(chatExchanges.conversationId, conversationId),
          eq(chatExchanges.status, "answered"),
        ),
      )
      .orderBy(asc(chatExchanges.position));
    return rows.map((row) => ({
      question: row.question,
      reply: row.reply ?? "",
      newestClose: row.newestClose === null ? null : sessionDateSchema.parse(row.newestClose),
      subjectState: row.subjectState,
      reads: parseStoredReads(row.facts),
      webSearches: parseStoredWebSearches(row.webSearches),
      assumedPrices: parseAssumedPrices(row.assumedPrices),
    }));
  }

  // Every question of the conversation asked while `newestClose` was the newest, answered or not.
  async questionsAskedUnder(
    conversationId: string,
    newestClose: SessionDate | null,
  ): Promise<string[]> {
    const rows = await this.db
      .select({ question: chatExchanges.question })
      .from(chatExchanges)
      .where(
        and(
          eq(chatExchanges.userId, this.userId),
          eq(chatExchanges.conversationId, conversationId),
          newestClose === null
            ? isNull(chatExchanges.newestClose)
            : eq(chatExchanges.newestClose, newestClose),
        ),
      );
    return rows.map((row) => row.question);
  }

  // The count-then-insert checks run under the user's advisory lock (ADR-0032), so two
  // questions at a cap, or in one conversation, cannot both pass.
  async reserve(input: ReserveQuestionInput): Promise<ReserveQuestionResult> {
    return this.db.transaction(async (tx) => {
      await this.lockUserScope(tx, "chat");
      let position = 0;
      let replacedDraft = {};
      const pendingSince = new Date(input.now.getTime() - PENDING_TTL_MS);
      if (input.conversationId !== null) {
        const found = await this.findConversation(input.conversationId, tx);
        if (!found) return { status: "not_found" };
        if (found.subject.kind === "draft_operation" && input.subject.kind === "draft_operation") {
          replacedDraft = { subjectDraft: input.subject.draft };
        }
        const [held] = await tx
          .select({
            count: sql<number>`count(*)::int`,
            next: sql<number>`coalesce(max(${chatExchanges.position}) + 1, 0)::int`,
            pending: sql<number>`count(*) filter (where ${chatExchanges.status} = 'pending'
              and ${chatExchanges.askedAt} > ${pendingSince.toISOString()}::timestamptz)::int`,
          })
          .from(chatExchanges)
          .where(
            and(
              eq(chatExchanges.userId, this.userId),
              eq(chatExchanges.conversationId, input.conversationId),
            ),
          );
        if ((held?.pending ?? 0) > 0) return { status: "busy" };
        if ((held?.count ?? 0) >= MAX_CONVERSATION_EXCHANGES) {
          return { status: "conversation_full" };
        }
        position = held?.next ?? 0;
      }
      const [inFlight] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(chatUsage)
        .where(
          and(
            eq(chatUsage.userId, this.userId),
            eq(chatUsage.status, "pending"),
            gt(chatUsage.askedAt, pendingSince),
          ),
        );
      if ((inFlight?.count ?? 0) >= MAX_PENDING_QUESTIONS) return { status: "busy" };
      const quota = await this.quota(input.now, tx);
      if (quota.used >= quota.cap) return { status: "cap_reached" };

      const [conversation] =
        input.conversationId === null
          ? await tx
              .insert(chatConversations)
              .values({
                userId: this.userId,
                ...subjectColumns(input.subject),
                title: conversationTitle(input.question),
                createdAt: input.now,
                lastAskedAt: input.now,
              })
              .returning()
          : await tx
              .update(chatConversations)
              .set({ lastAskedAt: input.now, ...replacedDraft })
              .where(this.ownConversation(input.conversationId))
              .returning();
      const [usage] = await tx
        .insert(chatUsage)
        .values({ userId: this.userId, askedAt: input.now })
        .returning({ id: chatUsage.id });
      if (!conversation || !usage) throw new Error("failed to reserve a chat question");
      const [exchange] = await tx
        .insert(chatExchanges)
        .values({
          userId: this.userId,
          conversationId: conversation.id,
          usageId: usage.id,
          position,
          question: input.question,
          newestClose: input.newestClose,
          subjectState: input.subjectState,
          promptVersion: input.promptVersion,
          modelOptionId: input.modelOptionId,
          effort: input.effort,
          askedAt: input.now,
        })
        .returning({ id: chatExchanges.id });
      if (!exchange) throw new Error("failed to reserve a chat question");
      return {
        status: "ok",
        conversation: toSummary(conversation),
        exchangeId: exchange.id,
        usageId: usage.id,
      };
    });
  }

  // Written as each billed call comes back, not at the end, so a question the platform kills
  // still counts and keeps its cost.
  async recordCall(usageId: string, call: ChatCallUsage): Promise<void> {
    const cost = call.estimatedCostUsd;
    await this.db
      .update(chatUsage)
      .set({
        model: call.model,
        uncachedInputTokens: sql`${chatUsage.uncachedInputTokens} + ${call.uncachedInputTokens}`,
        cachedInputTokens: sql`${chatUsage.cachedInputTokens} + ${call.cachedInputTokens}`,
        cacheWriteTokens: sql`${chatUsage.cacheWriteTokens} + ${call.cacheWriteTokens}`,
        outputTokens: sql`${chatUsage.outputTokens} + ${call.outputTokens}`,
        modelReplies: sql`${chatUsage.modelReplies} + 1`,
        ...(cost === null
          ? { costPartial: true }
          : {
              estimatedCostUsd: sql`coalesce(${chatUsage.estimatedCostUsd}, 0) + ${cost}::numeric`,
            }),
      })
      .where(this.ownUsage(usageId));
  }

  // The separate call of a search: its tokens stay out of the token columns, which measure the
  // conversation's cache (docs/adr/0098 section 8).
  async recordWebSearch(usageId: string, usage: WebSearchUsage | null): Promise<void> {
    const cost = usage?.estimatedCostUsd ?? null;
    await this.db
      .update(chatUsage)
      .set({
        webSearches: sql`${chatUsage.webSearches} + ${usage?.searches ?? 0}`,
        ...(cost === null || usage?.partial ? { costPartial: true } : {}),
        ...(cost === null
          ? {}
          : {
              estimatedCostUsd: sql`coalesce(${chatUsage.estimatedCostUsd}, 0) + ${cost}::numeric`,
            }),
      })
      .where(this.ownUsage(usageId));
  }

  // A call that timed out may have been billed: the question counts, at an unknown cost.
  async recordTimeout(usageId: string): Promise<void> {
    await this.db
      .update(chatUsage)
      .set({ modelReplies: sql`${chatUsage.modelReplies} + 1`, costPartial: true })
      .where(this.ownUsage(usageId));
  }

  // Once: both updates only touch a row still pending.
  async settle(input: SettleQuestionInput): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      await tx
        .update(chatUsage)
        .set({ status: input.status })
        .where(
          and(
            eq(chatUsage.id, input.usageId),
            eq(chatUsage.userId, this.userId),
            eq(chatUsage.status, "pending"),
          ),
        );
      const settled = await tx
        .update(chatExchanges)
        .set({
          status: input.status,
          facts: input.facts,
          sessions: input.sessions,
          webSearches: input.webSearches,
          assumedPrices: input.assumedPrices,
          settledAt: input.now,
          ...(input.status === "answered"
            ? { reply: input.reply, structure: input.structure }
            : { failureReason: input.reason }),
        })
        .where(
          and(
            eq(chatExchanges.id, input.exchangeId),
            eq(chatExchanges.userId, this.userId),
            eq(chatExchanges.status, "pending"),
          ),
        )
        .returning({ id: chatExchanges.id });
      return settled.length > 0;
    });
  }

  async quota(now: Date, executor: Executor = this.db): Promise<ChatQuota> {
    const month = (value: ReturnType<typeof sql>) =>
      sql`date_trunc('month', ${value} at time zone 'America/Sao_Paulo')`;
    const [row] = await executor
      .select({ count: sql<number>`count(*)::int` })
      .from(chatUsage)
      .where(
        and(
          eq(chatUsage.userId, this.userId),
          sql`${month(sql`${chatUsage.askedAt}`)} = ${month(sql`${now.toISOString()}::timestamptz`)}`,
          or(
            gt(chatUsage.modelReplies, 0),
            and(
              eq(chatUsage.status, "pending"),
              gt(chatUsage.askedAt, new Date(now.getTime() - PENDING_TTL_MS)),
            ),
          ),
        ),
      );
    return { used: row?.count ?? 0, cap: MONTHLY_QUESTION_CAP };
  }

  async renameConversation(id: string, title: string): Promise<boolean> {
    const renamed = await this.db
      .update(chatConversations)
      .set({ title })
      .where(this.ownConversation(id))
      .returning({ id: chatConversations.id });
    return renamed.length > 0;
  }

  async deleteConversation(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(chatConversations)
      .where(this.ownConversation(id))
      .returning({ id: chatConversations.id });
    return deleted.length > 0;
  }

  async pricedStructureOf(exchangeId: string): Promise<PricedStructure | null> {
    const [row] = await this.db
      .select({ structure: chatExchanges.structure })
      .from(chatExchanges)
      .where(
        and(
          eq(chatExchanges.id, exchangeId),
          eq(chatExchanges.userId, this.userId),
          eq(chatExchanges.status, "answered"),
        ),
      )
      .limit(1);
    return row?.structure ?? null;
  }

  private ownUsage(id: string) {
    return and(eq(chatUsage.id, id), eq(chatUsage.userId, this.userId));
  }

  private ownConversation(id: string) {
    return and(eq(chatConversations.id, id), eq(chatConversations.userId, this.userId));
  }
}
