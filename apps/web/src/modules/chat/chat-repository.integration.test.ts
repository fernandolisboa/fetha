import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";

let sessionUser: { id: string; email: string; emailVerified: boolean } | null = null;
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock("@/modules/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/auth/session")>()),
  forCurrentUser: <T>(db: unknown, Repository: new (db: unknown, user: unknown) => T) =>
    Promise.resolve(new Repository(db, sessionUser)),
}));

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";

import {
  ChatRepository,
  MONTHLY_QUESTION_CAP,
  PENDING_TTL_MS,
  type ReserveQuestionInput,
  type ReserveQuestionResult,
} from "./chat-repository";
import { ChatDataExport } from "./data-export";
import { getMyChatStructureLot } from "./queries";
import { chatConversations, chatExchanges, chatUsage } from "./schema";

const NOW = new Date("2026-12-22T15:00:00Z");
const SESSION = sessionDateSchema.parse("2026-12-21");
const STRUCTURE = { underlying: "PETR4", structureId: "stock", name: "Ação", legs: [] };
const createdEmails: string[] = [];
const ASSUMED = {
  ticker: "PETR4",
  price: decimalStringSchema.parse("38.2"),
  origin: "typed" as const,
  close: { price: decimalStringSchema.parse("37.5"), session: SESSION },
};

afterEach(async () => {
  sessionUser = null;
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(getDb(), email);
  }
});

async function insertUser() {
  const email = `fetha-chat-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const id = crypto.randomUUID();
  await getDb().insert(user).values({
    id,
    name: "Chat",
    email,
    emailVerified: true,
    termsVersion: "2026-12-22.1",
    termsAcceptedAt: new Date(),
  });
  return { id, email, emailVerified: true };
}

async function repositoryOfNewUser() {
  const owner = await insertUser();
  return { owner, repository: new ChatRepository(getDb(), owner) };
}

function question(overrides: Partial<ReserveQuestionInput> = {}): ReserveQuestionInput {
  return {
    conversationId: null,
    subject: { kind: "asset", ticker: "PETR4" },
    question: "Como está?",
    newestClose: sessionDateSchema.parse("2026-12-21"),
    subjectState: null,
    promptVersion: "chat@1",
    modelOptionId: "anthropic:sonnet",
    effort: "medium",
    now: NOW,
    ...overrides,
  };
}

function ok(result: ReserveQuestionResult) {
  if (result.status !== "ok") throw new Error(`reserve answered ${result.status}`);
  return result;
}

const call = (estimatedCostUsd: string | null) => ({
  model: "claude-sonnet-5-6",
  uncachedInputTokens: 10,
  cachedInputTokens: 20,
  cacheWriteTokens: 30,
  outputTokens: 5,
  estimatedCostUsd,
});

async function answer(
  repository: ChatRepository,
  reserved: ReturnType<typeof ok>,
  cost: string | null = "0.01",
) {
  await repository.recordCall(reserved.usageId, call(cost));
  return repository.settle({
    exchangeId: reserved.exchangeId,
    usageId: reserved.usageId,
    facts: [
      {
        tool: "read_asset",
        ticker: "PETR4",
        sessions: [{ ticker: "PETR4", session: SESSION }],
        facts: { close: "R$ 1,00" },
        assumedPrices: [ASSUMED],
      },
    ],
    sessions: [{ ticker: "PETR4", session: SESSION }],
    assumedPrices: [ASSUMED],
    now: NOW,
    status: "answered",
    reply: "Resposta.",
    structure: STRUCTURE,
    webSearches: [],
  });
}

const webSource = (id: string) => ({
  id,
  url: `https://www.b3.com.br/${id}`,
  site: "b3.com.br",
  title: `Fonte ${id}`,
  updatedAt: null,
  passages: ["Um trecho."],
  notes: [],
});

async function answerWithWeb(
  repository: ChatRepository,
  reserved: ReturnType<typeof ok>,
  reply: string,
  webSearches: { query: string; sources: ReturnType<typeof webSource>[] }[],
) {
  await repository.recordCall(reserved.usageId, call("0.01"));
  return repository.settle({
    exchangeId: reserved.exchangeId,
    usageId: reserved.usageId,
    facts: [],
    sessions: [],
    assumedPrices: [],
    now: NOW,
    status: "answered",
    reply,
    structure: null,
    webSearches,
  });
}

async function seedUsage(userId: string, count: number, askedAt: Date, modelReplies = 1) {
  await getDb()
    .insert(chatUsage)
    .values(
      Array.from({ length: count }, () => ({
        userId,
        askedAt,
        status: "failed" as const,
        modelReplies,
      })),
    );
}

describe("ChatRepository", () => {
  it("creates a conversation titled by its first question and reads the exchange back", async () => {
    const { repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question({ question: `a\n ${"b".repeat(200)}` })));
    expect(reserved.conversation.title).toBe(`a ${"b".repeat(78)}`);
    await answer(repository, reserved);

    const stored = await repository.getConversation(reserved.conversation.id, NOW);
    expect(stored?.cost).toEqual({ estimatedUsd: "0.01", partial: false });
    expect(stored?.lastModelOptionId).toBe("anthropic:sonnet");
    expect(stored?.exchanges[0]?.state).toEqual({
      status: "answered",
      reply: "Resposta.",
      model: "Claude Sonnet 5.6",
      effort: "medium",
      reads: [{ tool: "read_asset", ticker: "PETR4" }],
      sessions: [{ ticker: "PETR4", session: "2026-12-21" }],
      web: { queries: [], sources: [] },
      assumedPrices: [ASSUMED],
      builder: {
        href: `/carteira/nova-operacao?conversa=${reserved.exchangeId}`,
        structure: "Ação",
      },
    });
    expect(await repository.answeredExchanges(reserved.conversation.id)).toHaveLength(1);
  });

  it("renders the stored facts of a row the same way on every read", async () => {
    const { repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question()));
    await repository.settle({
      exchangeId: reserved.exchangeId,
      usageId: reserved.usageId,
      facts: [
        {
          tool: "read_asset",
          ticker: "PETR4",
          sessions: [{ ticker: "PETR4", session: SESSION }],
          facts: { session: "21/12/2026", close: "R$ 1,00", nested: { zz: "a", b: ["c"] } },
          assumedPrices: [],
        },
      ],
      sessions: [],
      assumedPrices: [],
      now: NOW,
      status: "answered",
      reply: "Resposta.",
      structure: null,
      webSearches: [],
    });
    const read = async () =>
      JSON.stringify(await repository.answeredExchanges(reserved.conversation.id));
    const first = await read();
    await expect(read()).resolves.toBe(first);
    expect(first).toContain(
      '"tool":"read_asset","ticker":"PETR4","sessions":[{"ticker":"PETR4","session":"2026-12-21"}],"facts":',
    );
  });

  it("stores the effort a question was asked at and reads it back", async () => {
    const { owner, repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question({ effort: "high" })));
    await answer(repository, reserved);

    const [row] = await getDb()
      .select({ effort: chatExchanges.effort })
      .from(chatExchanges)
      .where(eq(chatExchanges.userId, owner.id));
    expect(row?.effort).toBe("high");
    const stored = await repository.getConversation(reserved.conversation.id, NOW);
    expect(stored?.exchanges[0]?.state).toMatchObject({ status: "answered", effort: "high" });
  });

  it("settles an exchange only once", async () => {
    const { repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question()));
    await expect(answer(repository, reserved)).resolves.toBe(true);
    await expect(
      repository.settle({
        exchangeId: reserved.exchangeId,
        usageId: reserved.usageId,
        facts: [],
        sessions: [],
        assumedPrices: [],
        now: NOW,
        status: "failed",
        reason: "timeout",
        webSearches: [],
      }),
    ).resolves.toBe(false);
    const stored = await repository.getConversation(reserved.conversation.id, NOW);
    expect(stored?.exchanges[0]?.state.status).toBe("answered");
  });

  it("adds every billed call to the usage, keeping the known cost beside an unknown one", async () => {
    const { owner, repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question()));
    await repository.recordCall(reserved.usageId, call("0.02"));
    await repository.recordCall(reserved.usageId, call("0.03"));
    const read = async () =>
      (await getDb().select().from(chatUsage).where(eq(chatUsage.userId, owner.id)))[0];
    expect(await read()).toMatchObject({
      modelReplies: 2,
      uncachedInputTokens: 20,
      cachedInputTokens: 40,
      cacheWriteTokens: 60,
      outputTokens: 10,
      estimatedCostUsd: "0.05",
      costPartial: false,
    });
    await repository.recordCall(reserved.usageId, call(null));
    await repository.recordCall(reserved.usageId, call("0.01"));
    expect(await read()).toMatchObject({ estimatedCostUsd: "0.06", costPartial: true });
    const stored = await repository.getConversation(reserved.conversation.id, NOW);
    expect(stored?.cost).toEqual({ estimatedUsd: "0.06", partial: true });
  });

  it("keeps a question's searches and reads the marked sources of the whole conversation", async () => {
    const { repository } = await repositoryOfNewUser();
    const first = ok(await repository.reserve(question()));
    const conversationId = first.conversation.id;
    const searches = [{ query: "PETR4", sources: [webSource("w1"), webSource("w2")] }];
    await answerWithWeb(repository, first, "Um [w1].", searches);
    const second = ok(await repository.reserve(question({ conversationId })));
    await answerWithWeb(repository, second, "Outro [w2] e de novo [w1].", []);

    const stored = await repository.getConversation(conversationId, NOW);
    const web = stored?.exchanges.map((exchange) =>
      exchange.state.status === "answered" ? exchange.state.web : null,
    );
    expect(web).toEqual([
      {
        queries: ["PETR4"],
        sources: [
          { id: "w1", url: "https://www.b3.com.br/w1", site: "b3.com.br", title: "Fonte w1" },
        ],
      },
      {
        queries: [],
        sources: [
          { id: "w2", url: "https://www.b3.com.br/w2", site: "b3.com.br", title: "Fonte w2" },
          { id: "w1", url: "https://www.b3.com.br/w1", site: "b3.com.br", title: "Fonte w1" },
        ],
      },
    ]);
    const [past] = await repository.answeredExchanges(conversationId);
    expect(past?.webSearches).toEqual(searches);
  });

  it("keeps a failed question's searches, without lending its sources to a reply", async () => {
    const { repository } = await repositoryOfNewUser();
    const first = ok(await repository.reserve(question()));
    const conversationId = first.conversation.id;
    const failedSearches = [{ query: "PETR4", sources: [webSource("w1")] }];
    await repository.settle({
      exchangeId: first.exchangeId,
      usageId: first.usageId,
      facts: [],
      sessions: [],
      assumedPrices: [],
      now: NOW,
      status: "failed",
      reason: "unverified",
      webSearches: failedSearches,
    });
    const second = ok(await repository.reserve(question({ conversationId })));
    await answerWithWeb(repository, second, "Um [w1].", []);

    const stored = await repository.getConversation(conversationId, NOW);
    expect(stored?.exchanges.map((exchange) => exchange.state)).toMatchObject([
      { status: "failed", reason: "unverified", queries: ["PETR4"] },
      { status: "answered", web: { queries: [], sources: [] } },
    ]);
  });

  it("marks the cost partial while adding the part of it that is known", async () => {
    const { owner, repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question()));
    await repository.recordWebSearch(reserved.usageId, {
      searches: 1,
      estimatedCostUsd: "0.011",
      partial: true,
    });
    const [usage] = await getDb().select().from(chatUsage).where(eq(chatUsage.userId, owner.id));
    expect(usage).toMatchObject({ webSearches: 1, costPartial: true });
    expect(Number(usage?.estimatedCostUsd)).toBe(0.011);
  });

  it("adds the searches and their cost to the question, leaving the tokens alone", async () => {
    const { owner, repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question()));
    await repository.recordCall(reserved.usageId, call("0.02"));
    await repository.recordWebSearch(reserved.usageId, {
      searches: 1,
      estimatedCostUsd: "0.011",
      partial: false,
    });
    await repository.recordWebSearch(reserved.usageId, null);

    const [usage] = await getDb().select().from(chatUsage).where(eq(chatUsage.userId, owner.id));
    expect(usage).toMatchObject({
      webSearches: 1,
      modelReplies: 1,
      model: "claude-sonnet-5-6",
      uncachedInputTokens: 10,
      outputTokens: 5,
      costPartial: true,
    });
    expect(Number(usage?.estimatedCostUsd)).toBe(0.031);
  });

  it("counts a timed-out question, at an unknown cost", async () => {
    const { repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question()));
    await repository.recordTimeout(reserved.usageId);
    await repository.settle({
      exchangeId: reserved.exchangeId,
      usageId: reserved.usageId,
      facts: [],
      sessions: [],
      assumedPrices: [],
      now: NOW,
      status: "failed",
      reason: "timeout",
      webSearches: [],
    });
    await expect(repository.quota(NOW)).resolves.toMatchObject({ used: 1 });
    const stored = await repository.getConversation(reserved.conversation.id, NOW);
    expect(stored?.cost).toEqual({ estimatedUsd: null, partial: true });
  });

  it("refuses a fourth question in flight on the account, in whatever conversation", async () => {
    const { repository } = await repositoryOfNewUser();
    for (let i = 0; i < 3; i += 1) ok(await repository.reserve(question()));
    await expect(repository.reserve(question())).resolves.toEqual({ status: "busy" });
    const later = new Date(NOW.getTime() + PENDING_TTL_MS + 1000);
    ok(await repository.reserve(question({ now: later })));
  });

  it("refuses a second question while one is in flight, until it is ten minutes old", async () => {
    const { repository } = await repositoryOfNewUser();
    const first = ok(await repository.reserve(question()));
    const conversationId = first.conversation.id;
    await expect(repository.reserve(question({ conversationId }))).resolves.toEqual({
      status: "busy",
    });

    const later = new Date(NOW.getTime() + PENDING_TTL_MS + 1000);
    const stored = await repository.getConversation(conversationId, later);
    expect(stored?.exchanges[0]?.state).toEqual({
      status: "failed",
      reason: "interrupted",
      queries: [],
    });
    await expect(repository.quota(later)).resolves.toMatchObject({ used: 0 });
    ok(await repository.reserve(question({ conversationId, now: later })));
  });

  it("takes one of two questions sent at once to a conversation", async () => {
    const { repository } = await repositoryOfNewUser();
    const first = ok(await repository.reserve(question()));
    await answer(repository, first);
    const conversationId = first.conversation.id;
    const results = await Promise.all([
      repository.reserve(question({ conversationId })),
      repository.reserve(question({ conversationId })),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["busy", "ok"]);
  });

  it("refuses the thirty-first question of a conversation", async () => {
    const { repository } = await repositoryOfNewUser();
    let conversationId: string | null = null;
    for (let i = 0; i < 30; i += 1) {
      const reserved: ReturnType<typeof ok> = ok(
        await repository.reserve(question({ conversationId })),
      );
      await answer(repository, reserved);
      conversationId = reserved.conversation.id;
    }
    await expect(repository.reserve(question({ conversationId }))).resolves.toEqual({
      status: "conversation_full",
    });
  });

  it("lets only one of two concurrent questions take the last slot of the month", async () => {
    const { owner, repository } = await repositoryOfNewUser();
    await seedUsage(owner.id, MONTHLY_QUESTION_CAP - 1, NOW);
    const results = await Promise.all([
      repository.reserve(question()),
      repository.reserve(question()),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(["cap_reached", "ok"]);
  });

  it("counts the month of America/Sao_Paulo, and only questions the provider answered", async () => {
    const { owner, repository } = await repositoryOfNewUser();
    // 1 December 00:00 in Sao Paulo is 03:00 UTC.
    await seedUsage(owner.id, 2, new Date("2026-12-01T02:59:00Z"));
    await seedUsage(owner.id, 3, new Date("2026-12-01T03:01:00Z"));
    await seedUsage(owner.id, 4, NOW, 0);
    await expect(repository.quota(NOW)).resolves.toEqual({ used: 3, cap: 300 });
  });

  it("deletes a conversation's text and facts without giving its questions back", async () => {
    const { owner, repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question()));
    await answer(repository, reserved);
    await expect(repository.deleteConversation(reserved.conversation.id)).resolves.toBe(true);

    await expect(
      getDb().select().from(chatExchanges).where(eq(chatExchanges.userId, owner.id)),
    ).resolves.toEqual([]);
    await expect(repository.quota(NOW)).resolves.toMatchObject({ used: 1 });
  });
});

describe("chat tenant isolation", () => {
  it("user A cannot read, write, rename or delete anything of user B", async () => {
    const a = await repositoryOfNewUser();
    const b = await repositoryOfNewUser();
    const theirs = ok(await b.repository.reserve(question()));
    const conversationId = theirs.conversation.id;

    await expect(a.repository.listConversations()).resolves.toEqual([]);
    await expect(a.repository.findConversation(conversationId)).resolves.toBeNull();
    await expect(a.repository.getConversation(conversationId, NOW)).resolves.toBeNull();
    await expect(a.repository.answeredExchanges(conversationId)).resolves.toEqual([]);
    await expect(a.repository.reserve(question({ conversationId }))).resolves.toEqual({
      status: "not_found",
    });
    await a.repository.recordCall(theirs.usageId, call("9"));
    await a.repository.recordWebSearch(theirs.usageId, {
      searches: 3,
      estimatedCostUsd: "9",
      partial: false,
    });
    await expect(
      a.repository.settle({
        exchangeId: theirs.exchangeId,
        usageId: theirs.usageId,
        facts: [],
        sessions: [],
        assumedPrices: [],
        now: NOW,
        status: "answered",
        reply: "de outra pessoa",
        structure: null,
        webSearches: [{ query: "de outra pessoa", sources: [] }],
      }),
    ).resolves.toBe(false);
    await expect(a.repository.renameConversation(conversationId, "meu")).resolves.toBe(false);
    await expect(a.repository.deleteConversation(conversationId)).resolves.toBe(false);
    await expect(a.repository.quota(NOW)).resolves.toMatchObject({ used: 0 });

    const [usage] = await getDb().select().from(chatUsage).where(eq(chatUsage.userId, b.owner.id));
    expect(usage).toMatchObject({ status: "pending", modelReplies: 0, webSearches: 0 });
    const [exchange] = await getDb()
      .select()
      .from(chatExchanges)
      .where(eq(chatExchanges.userId, b.owner.id));
    expect(exchange?.webSearches).toEqual([]);
    const [conversation] = await getDb()
      .select()
      .from(chatConversations)
      .where(eq(chatConversations.userId, b.owner.id));
    expect(conversation?.title).toBe("Como está?");
  });

  it("getMyChatStructureLot answers only for the session user's exchange", async () => {
    const a = await repositoryOfNewUser();
    const b = await repositoryOfNewUser();
    const theirs = ok(await b.repository.reserve(question()));
    await answer(b.repository, theirs);

    sessionUser = a.owner;
    await expect(getMyChatStructureLot(theirs.exchangeId)).resolves.toBeNull();
    sessionUser = b.owner;
    await expect(getMyChatStructureLot(theirs.exchangeId)).resolves.toEqual({
      underlying: "PETR4",
      structureId: "stock",
      name: "Ação",
      legs: [],
    });
  });

  it("the database refuses an exchange of one user in another's conversation", async () => {
    const a = await repositoryOfNewUser();
    const b = await repositoryOfNewUser();
    const mine = ok(await a.repository.reserve(question()));
    const theirs = ok(await b.repository.reserve(question()));
    await expect(
      getDb().insert(chatExchanges).values({
        userId: a.owner.id,
        conversationId: theirs.conversation.id,
        usageId: mine.usageId,
        position: 5,
        question: "q",
        promptVersion: "chat@1",
        modelOptionId: "x",
      }),
    ).rejects.toThrow();
  });

  it("exports only the session user's chat", async () => {
    const a = await repositoryOfNewUser();
    const b = await repositoryOfNewUser();
    await b.repository.reserve(question());
    const mine = ok(await a.repository.reserve(question({ question: "minha" })));
    const tables = await new ChatDataExport(getDb(), a.owner).tables();
    expect(tables.chat_conversations).toMatchObject([{ id: mine.conversation.id }]);
    expect(tables.chat_exchanges).toMatchObject([{ question: "minha", webSearches: [] }]);
    expect(tables.chat_usage).toMatchObject([{ userId: a.owner.id, webSearches: 0 }]);
  });
});

const draftSubject = (quantity: number) => ({
  kind: "draft_operation" as const,
  ticker: "PETR4",
  draft: {
    legs: [{ role: "stock", side: "buy", ticker: "PETR4", quantity }] as never,
    recipeId: null,
  },
});

describe("ChatRepository: an exchange-rate subject", () => {
  const subject = { kind: "exchange_rate" as const, ticker: "USDBRL" };

  it("stores, lists, reopens, exports and deletes the conversation", async () => {
    const { owner, repository } = await repositoryOfNewUser();
    const first = ok(await repository.reserve(question({ subject })));
    await answer(repository, first);
    const conversationId = first.conversation.id;

    await expect(repository.listConversations()).resolves.toMatchObject([{ subject }]);
    await expect(repository.getConversation(conversationId, NOW)).resolves.toMatchObject({
      summary: { subject },
    });
    const tables = await new ChatDataExport(getDb(), owner).tables();
    expect(tables.chat_conversations).toMatchObject([
      { subjectKind: "exchange_rate", subjectTicker: "USDBRL" },
    ]);
    await expect(repository.deleteConversation(conversationId)).resolves.toBe(true);
    await expect(repository.listConversations()).resolves.toEqual([]);
  });

  it("user A cannot read or write user B's conversation on a pair", async () => {
    const a = await repositoryOfNewUser();
    const b = await repositoryOfNewUser();
    const { conversation } = ok(await b.repository.reserve(question({ subject })));

    await expect(a.repository.listConversations()).resolves.toEqual([]);
    await expect(a.repository.getConversation(conversation.id, NOW)).resolves.toBeNull();
    await expect(
      a.repository.reserve(question({ conversationId: conversation.id, subject })),
    ).resolves.toEqual({ status: "not_found" });
    await expect(a.repository.deleteConversation(conversation.id)).resolves.toBe(false);
    await expect(b.repository.listConversations()).resolves.toHaveLength(1);
  });
});

describe("ChatRepository: operation subjects", () => {
  it.each([
    { kind: "held_operation" as const, ticker: "PETR4", id: "operation-1" },
    { kind: "suggestion" as const, ticker: "PETR4", id: "suggestion-1" },
    { kind: "option" as const, ticker: "PETRA40" },
    draftSubject(100),
  ])("stores a $kind and reads it back", async (subject) => {
    const { repository } = await repositoryOfNewUser();
    const { conversation } = ok(await repository.reserve(question({ subject })));
    expect(conversation.subject).toEqual(subject);
    await expect(repository.findConversation(conversation.id)).resolves.toMatchObject({
      subject,
    });
  });

  it("replaces a draft with the one of a later question, and nothing else", async () => {
    const { repository } = await repositoryOfNewUser();
    const first = ok(await repository.reserve(question({ subject: draftSubject(100) })));
    await answer(repository, first);
    const conversationId = first.conversation.id;
    const second = ok(
      await repository.reserve(question({ conversationId, subject: draftSubject(200) })),
    );
    expect(second.conversation.subject).toEqual(draftSubject(200));

    const held = { kind: "held_operation" as const, ticker: "PETR4", id: "operation-1" };
    const stored = ok(await repository.reserve(question({ subject: held })));
    await answer(repository, stored);
    const again = ok(
      await repository.reserve(
        question({ conversationId: stored.conversation.id, subject: draftSubject(200) }),
      ),
    );
    expect(again.conversation.subject).toEqual(held);
  });

  it("keeps the assumed prices of an answer and of its reads", async () => {
    const { repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question()));
    await answer(repository, reserved);
    const stored = await repository.getConversation(reserved.conversation.id, NOW);
    expect(stored?.exchanges[0]?.state).toMatchObject({ assumedPrices: [ASSUMED] });
    await expect(repository.answeredExchanges(reserved.conversation.id)).resolves.toMatchObject([
      { assumedPrices: [ASSUMED], reads: [{ assumedPrices: [ASSUMED] }] },
    ]);
  });

  it("keeps what was read about the subject when each question was asked", async () => {
    const { repository } = await repositoryOfNewUser();
    const reserved = ok(await repository.reserve(question({ subjectState: "digest" })));
    await answer(repository, reserved);
    await expect(repository.answeredExchanges(reserved.conversation.id)).resolves.toMatchObject([
      { subjectState: "digest" },
    ]);
  });

  it("lists the questions of one conversation asked under one close, answered or not", async () => {
    const a = await repositoryOfNewUser();
    const b = await repositoryOfNewUser();
    const older = sessionDateSchema.parse("2026-12-18");
    const first = ok(
      await a.repository.reserve(question({ question: "PETR4 a 30", newestClose: older })),
    );
    await answer(a.repository, first);
    const conversationId = first.conversation.id;
    const failed = ok(
      await a.repository.reserve(question({ conversationId, question: "PETR4 a 38,20" })),
    );
    await a.repository.settle({
      exchangeId: failed.exchangeId,
      usageId: failed.usageId,
      facts: [],
      sessions: [],
      webSearches: [],
      assumedPrices: [],
      now: NOW,
      status: "failed",
      reason: "timeout",
    });
    ok(await a.repository.reserve(question({ question: "outra conversa a 99" })));

    await expect(a.repository.questionsAskedUnder(conversationId, SESSION)).resolves.toEqual([
      "PETR4 a 38,20",
    ]);
    await expect(a.repository.questionsAskedUnder(conversationId, null)).resolves.toEqual([]);
    await expect(b.repository.questionsAskedUnder(conversationId, SESSION)).resolves.toEqual([]);
  });
});
