import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

process.env.REGISTRATION_MODE = "open";

let currentHeaders = new Headers();
let background: Promise<unknown>[] = [];
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(currentHeaders) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (work: Promise<unknown>) => background.push(work),
}));

import { GET as getConversation } from "@/app/api/chat/conversations/[id]/route";
import { GET as getPanel } from "@/app/api/chat/panel/route";
import { POST } from "@/app/api/chat/questions/route";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { seedStockOperation } from "@/db/test/held-operation";
import { readBetterAuthSecret } from "@/lib/secret-box";
import { AiSettingsRepository } from "@/modules/ai-models/ai-settings-repository";
import { AccessLogRepository } from "@/modules/audit";
import { openVerificationLink } from "@/modules/auth/registration-test-support";
import { user } from "@/modules/auth/schema";
import { signUp } from "@/modules/auth/service";
import { CURRENT_TERMS_VERSION } from "@/modules/auth/terms";
import { testRequestHeaders, uniqueTestIp } from "@/modules/auth/test-support";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { latestIngestedSession } from "@/modules/market-data";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { candles, ingestionRuns } from "@/modules/market-data/schema";
import { OperationsRepository } from "@/modules/portfolio";

import { deleteChatConversationAction, renameChatConversationAction } from "./actions";
import { ChatRepository } from "./chat-repository";
import { chatExchanges } from "./schema";
import type { AskChatBody, ChatStreamEvent, ChatSubject } from "./types";

let marketSession = "";
const TICKER = tickerSchema.parse(`ZCH${crypto.randomUUID().slice(0, 5).toUpperCase()}3`);
const subject = { kind: "asset", ticker: TICKER } as const;
const createdEmails: string[] = [];

// Replayed facts only stand when read at the market's newest ingested session, so the candle is
// seeded on whichever that is in this database, or on one of its own when there is none.
let seededRun: string | null = null;
beforeAll(async () => {
  const ingested = await latestIngestedSession(getDb());
  marketSession = ingested ?? "2026-12-21";
  if (ingested === null) {
    const [run] = await getDb()
      .insert(ingestionRuns)
      .values({
        source: "cotahist",
        session: marketSession,
        status: "succeeded",
        startedAt: new Date(),
      })
      .returning({ id: ingestionRuns.id });
    seededRun = run?.id ?? null;
  }
  await upsertDailyCandles(getDb(), marketSession, new Date(`${marketSession}T20:00:00.000Z`), [
    cotahistStockRowSchema.parse({
      kind: "stock",
      session: marketSession,
      ticker: TICKER,
      open: "38.00",
      high: "39.00",
      low: "37.50",
      average: "38.10",
      close: "38.42",
      trades: 10,
      tradedQuantity: 1000,
    }),
  ]);
});

afterAll(async () => {
  await getDb().delete(candles).where(eq(candles.ticker, TICKER));
  if (seededRun) await getDb().delete(ingestionRuns).where(eq(ingestionRuns.id, seededRun));
});

beforeEach(() => {
  currentHeaders = new Headers();
  background = [];
  vi.spyOn(Anthropic.Models.prototype, "list").mockImplementation(() => {
    throw new Error("no listing in tests");
  });
});

afterEach(async () => {
  await Promise.all(background);
  vi.restoreAllMocks();
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(getDb(), email);
  }
});

async function signedInUser({ withKey = true } = {}) {
  const email = `fetha-chat-route-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const outcome = await signUp(
    { name: "Chat", email, termsAccepted: true, privacyAccepted: true },
    testRequestHeaders(uniqueTestIp()),
  );
  if (outcome.status !== "ok") throw new Error(`sign-up failed: ${outcome.status}`);
  currentHeaders = await openVerificationLink(email);
  const [row] = await getDb().select({ id: user.id }).from(user).where(eq(user.email, email));
  if (!row) throw new Error("no user");
  await getDb()
    .update(user)
    .set({ termsVersion: CURRENT_TERMS_VERSION, termsAcceptedAt: new Date() })
    .where(eq(user.id, row.id));
  if (withKey) {
    await new AiSettingsRepository(getDb(), row).saveApiKey(
      `sk-ant-api03-${crypto.randomUUID()}`,
      readBetterAuthSecret(),
    );
  }
  return { id: row.id, email, headers: currentHeaders };
}

function message(content: unknown[], stopReason: string): BetaMessage {
  return {
    model: "claude-sonnet-5-6",
    stop_reason: stopReason,
    content,
    usage: { input_tokens: 1000, output_tokens: 100 },
  } as BetaMessage;
}

const said = (text: string) => message([{ type: "text", text }], "end_turn");

// Reads the asset on the first question and quotes what the tool answered; on a later one, quotes
// the close from the facts replayed with the first.
function fakeModel() {
  const sent: MessageCreateParamsNonStreaming[] = [];
  vi.spyOn(Anthropic.Beta.Messages.prototype, "create").mockImplementation(((
    params: MessageCreateParamsNonStreaming,
  ) => {
    sent.push(structuredClone(params));
    const last = params.messages.at(-1)?.content;
    if (params.messages.length === 1) {
      return Promise.resolve(
        message(
          [{ type: "tool_use", id: "tu_1", name: "read_asset", input: { ticker: TICKER } }],
          "tool_use",
        ),
      );
    }
    const answeringTool = Array.isArray(last) && last.some((block) => block.type === "tool_result");
    const source = JSON.stringify(answeringTool ? last : params.messages[0]);
    const close = /R\$\s38,42/.exec(source)?.[0] ?? "nada";
    return Promise.resolve(said(`O fechamento foi ${close}.`));
  }) as never);
  return sent;
}

function post(body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  return POST(
    new Request("http://localhost:3000/api/chat/questions", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

function readPanel(headers: Record<string, string> = {}): Promise<Response> {
  return getPanel(new Request("http://localhost:3000/api/chat/panel", { headers }));
}

function readConversation(id: string, headers: Record<string, string> = {}): Promise<Response> {
  return getConversation(
    new Request(`http://localhost:3000/api/chat/conversations/${id}`, { headers }),
    { params: Promise.resolve({ id }) },
  );
}

function body(overrides: Partial<AskChatBody> = {}): AskChatBody {
  return {
    conversationId: null,
    subject,
    question: "Como fechou?",
    modelId: "anthropic:sonnet",
    webSearch: false,
    effort: "medium",
    ...overrides,
  };
}

async function eventsOf(response: Response): Promise<ChatStreamEvent[]> {
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  return (await response.text())
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line) as ChatStreamEvent);
}

function settledOf(events: ChatStreamEvent[]) {
  const last = events.at(-1);
  if (last?.type !== "settled") throw new Error("the stream did not settle");
  return last;
}

describe("POST /api/chat/questions", () => {
  it("answers two questions, the second using what the first read", async () => {
    await signedInUser();
    const sent = fakeModel();

    const first = await eventsOf(await post(body()));
    const accepted = first[0];
    if (accepted?.type !== "accepted") throw new Error("not accepted");
    const answered = settledOf(first).exchange.state;
    expect(answered).toMatchObject({
      status: "answered",
      sessions: [{ ticker: TICKER, session: marketSession }],
      model: "Claude Sonnet 5.6",
      reads: [{ tool: "read_asset", ticker: TICKER }],
    });
    expect(answered.status === "answered" && answered.reply).toMatch(/38,42/);

    const second = settledOf(
      await eventsOf(
        await post(body({ conversationId: accepted.conversation.id, question: "E agora?" })),
      ),
    );
    expect(second.exchange.state).toMatchObject({
      status: "answered",
      reads: [],
      sessions: [{ ticker: TICKER, session: marketSession }],
    });
    expect(second.exchange.state.status === "answered" && second.exchange.state.reply).toMatch(
      /38,42/,
    );
    expect(second.quota).toEqual({ used: 2, cap: 300 });
    expect(Number(second.cost.estimatedUsd)).toBeGreaterThan(0);
    expect(second.cost.partial).toBe(false);
    const replay = JSON.stringify(sent.at(-1)?.messages);
    expect(replay).toContain("Como fechou?");
    expect(replay).toContain("facts_read");

    const panel = await readPanel();
    expect(panel.headers.get("cache-control")).toBe("no-store");
    await expect(panel.json()).resolves.toMatchObject({
      status: "ready",
      defaultModelId: "anthropic:sonnet",
      quota: { used: 2, cap: 300 },
      conversations: [{ id: accepted.conversation.id, title: "Como fechou?" }],
    });
    const opened = await readConversation(accepted.conversation.id);
    expect(opened.status).toBe(200);
    expect(opened.headers.get("cache-control")).toBe("no-store");
    await expect(opened.json()).resolves.toMatchObject({
      modelOptionId: "anthropic:sonnet",
      exchanges: [{}, {}],
    });
    await expect(
      renameChatConversationAction(accepted.conversation.id, "  Novo nome "),
    ).resolves.toEqual({ status: "ok", title: "Novo nome" });
    await expect(renameChatConversationAction(accepted.conversation.id, "  ")).resolves.toEqual({
      status: "invalid",
    });

    const owner = currentHeaders;
    await signedInUser();
    expect((await readConversation(accepted.conversation.id)).status).toBe(404);
    await expect((await readPanel()).json()).resolves.toMatchObject({ conversations: [] });
    await expect(renameChatConversationAction(accepted.conversation.id, "x")).resolves.toEqual({
      status: "not_found",
    });
    await expect(deleteChatConversationAction(accepted.conversation.id)).resolves.toEqual({
      status: "not_found",
    });
    const foreign = await post(body({ conversationId: accepted.conversation.id }));
    expect(foreign.status).toBe(404);
    await expect(foreign.json()).resolves.toEqual({ code: "not_found" });

    currentHeaders = owner;
    await expect(deleteChatConversationAction(accepted.conversation.id)).resolves.toEqual({
      status: "ok",
    });
  });

  it("refuses the reads without a session, from another site or for a malformed id", async () => {
    expect((await readPanel()).status).toBe(401);
    expect((await readConversation(crypto.randomUUID())).status).toBe(401);
    await signedInUser();
    const crossSite = { "sec-fetch-site": "cross-site" };
    expect((await readPanel(crossSite)).status).toBe(403);
    expect((await readConversation(crypto.randomUUID(), crossSite)).status).toBe(403);
    expect((await readConversation("not-a-uuid")).status).toBe(404);
    expect((await readConversation(crypto.randomUUID())).status).toBe(404);
  });

  it("answers a bare 500 and never logs the question when the start fails", async () => {
    await signedInUser();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(ChatRepository.prototype, "reserve").mockRejectedValue(
      new Error("Failed query: insert params: minha pergunta secreta"),
    );
    const response = await post(body({ question: "minha pergunta secreta" }));
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({});
    expect(log).toHaveBeenCalledWith("chat question failed to start", "Error");
    expect(JSON.stringify(log.mock.calls)).not.toContain("secreta");
  });

  it("settles the question even when nobody reads the answer", async () => {
    const { id } = await signedInUser();
    fakeModel();
    const response = await post(body());
    await response.body?.cancel();
    await Promise.all(background);
    const [exchange] = await getDb()
      .select()
      .from(chatExchanges)
      .where(eq(chatExchanges.userId, id));
    expect(exchange?.status).toBe("answered");
  });

  it.each([
    ["no session", () => Promise.resolve(), body(), {}, 401, "unauthenticated"],
    ["another site", signedInUser, body(), { "sec-fetch-site": "cross-site" }, 403, "invalid"],
    ["a body that is not JSON", signedInUser, "{", {}, 400, "invalid"],
    ["an unknown key", signedInUser, { ...body(), userId: "x" }, {}, 400, "invalid"],
    ["an empty question", signedInUser, body({ question: "  " }), {}, 400, "invalid"],
    ["a long question", signedInUser, body({ question: "a".repeat(2001) }), {}, 400, "invalid"],
    [
      "a conversation id that is no uuid",
      signedInUser,
      body({ conversationId: "abc" }),
      {},
      400,
      "invalid",
    ],
    ["an oversized body", signedInUser, "a".repeat(17 * 1024), {}, 413, "invalid"],
    [
      "an unknown ticker",
      signedInUser,
      body({ subject: { kind: "asset", ticker: tickerSchema.parse("ZZZZ99") } }),
      {},
      404,
      "not_found",
    ],
    ["no own key", () => signedInUser({ withKey: false }), body(), {}, 409, "own_key_missing"],
    ["a model not offered", signedInUser, body({ modelId: "x" }), {}, 409, "model_unavailable"],
  ])("refuses %s", async (_name, arrange, sentBody, headers, status, code) => {
    await arrange();
    const response = await post(sentBody, headers);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ code });
  });

  it("refuses an account that has not accepted the current terms", async () => {
    const { id } = await signedInUser();
    await getDb().update(user).set({ termsVersion: "2026-12-03.1" }).where(eq(user.id, id));
    const response = await post(body());
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ code: "terms_required" });
  });

  it("limits an account to ten questions a minute", async () => {
    await signedInUser({ withKey: false });
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await post(body())).status);
    expect(statuses).toEqual([...Array.from({ length: 10 }, () => 409), 429]);
  });
});

// Calls read_operation with `input` on each question, then says nothing with a figure.
function operationModel(input: () => unknown) {
  const results: string[] = [];
  vi.spyOn(Anthropic.Beta.Messages.prototype, "create").mockImplementation(((
    params: MessageCreateParamsNonStreaming,
  ) => {
    const last = params.messages.at(-1)?.content;
    const answered = Array.isArray(last)
      ? last.find((block) => block.type === "tool_result")
      : undefined;
    if (!answered) {
      return Promise.resolve(
        message(
          [{ type: "tool_use", id: "tu_op", name: "read_operation", input: input() }],
          "tool_use",
        ),
      );
    }
    results.push(JSON.stringify(answered));
    return Promise.resolve(said("Pronto."));
  }) as never);
  return results;
}

describe("POST /api/chat/questions on an operation", () => {
  async function ownerWithOperations() {
    const owner = await signedInUser();
    const held = await seedStockOperation(getDb(), owner, TICKER, [
      {
        side: "buy",
        quantity: 100,
        price: "30.00",
        session: sessionDateSchema.parse(marketSession),
      },
    ]);
    const contemplated = await new OperationsRepository(getDb(), owner).save({
      structureId: "stock",
      underlying: TICKER,
      legs: [{ role: "stock", side: "buy", ticker: TICKER, quantity: 100 }] as never,
      session: marketSession,
      netPremiumCentavos: -384_200 as never,
      maxLossCentavos: null,
      maxGainCentavos: null,
      breachedLimits: [],
    });
    const heldSubject = {
      kind: "held_operation" as const,
      ticker: TICKER,
      id: held.operationId,
    };
    const contemplatedSubject = {
      kind: "contemplated_operation" as const,
      ticker: TICKER,
      id: contemplated.id,
    };
    return { owner, heldSubject, contemplatedSubject };
  }

  const ask = async (overrides: Partial<AskChatBody>) =>
    settledOf(await eventsOf(await post(body(overrides))));

  const typed = () => ({ prices: [{ ticker: TICKER, price: "40.10" }] });
  const UNWRITTEN = "Only a price the investor wrote in this conversation can be used.";

  it("refuses user A a question about user B's operations", async () => {
    const b = await ownerWithOperations();
    const a = await signedInUser();
    currentHeaders = a.headers;
    const results = operationModel(() => ({}));

    for (const theirs of [b.heldSubject, b.contemplatedSubject]) {
      const response = await post(body({ subject: theirs }));
      expect(response.status).toBe(404);
      await expect(response.json()).resolves.toEqual({ code: "not_found" });
    }
    expect(results).toEqual([]);
    await expect(
      getDb().select().from(chatExchanges).where(eq(chatExchanges.userId, a.id)),
    ).resolves.toEqual([]);
  });

  it("takes a typed price in the conversation that wrote it, and refuses it in another", async () => {
    const mine = await ownerWithOperations();
    const results = operationModel(typed);

    const first = await ask({ subject: mine.heldSubject, question: `${TICKER} a 40,10, saio?` });
    expect(results.at(-1)).not.toContain(UNWRITTEN);
    expect(first.exchange.state).toMatchObject({
      status: "answered",
      assumedPrices: [{ ticker: TICKER, price: "40.1", origin: "typed" }],
    });

    await ask({ subject: mine.heldSubject, question: "E agora?" });
    expect(results.at(-1)).toContain(UNWRITTEN);
  });

  it("refuses a price written before the newest close", async () => {
    const mine = await ownerWithOperations();
    const results = operationModel(typed);
    const conversations = await eventsOf(
      await post(body({ subject: mine.heldSubject, question: `${TICKER} a 40,10` })),
    );
    const [accepted] = conversations;
    if (accepted?.type !== "accepted") throw new Error("the question was not accepted");
    const conversationId = accepted.conversation.id;

    await ask({ conversationId, subject: mine.heldSubject, question: "E agora?" });
    expect(results.at(-1)).not.toContain(UNWRITTEN);

    await getDb()
      .update(chatExchanges)
      .set({ newestClose: "2000-01-03" })
      .where(eq(chatExchanges.conversationId, conversationId));
    await ask({ conversationId, subject: mine.heldSubject, question: "E depois?" });
    expect(results.at(-1)).toContain(UNWRITTEN);
  });
});

describe("GET /api/chat/conversations/[id] access log", () => {
  const origin = { "x-real-ip": "203.0.113.7", "user-agent": "fetha-test" };
  const ticker = "PETR4";
  const stored = (kind: "held_operation" | "contemplated_operation" | "suggestion") => ({
    kind,
    ticker,
    id: crypto.randomUUID(),
  });
  const draft: ChatSubject = {
    kind: "draft_operation",
    ticker,
    draft: { legs: [], recipeId: null },
  };

  async function conversationOf(owner: { id: string }, about: ChatSubject) {
    const reserved = await new ChatRepository(getDb(), owner).reserve({
      conversationId: null,
      subject: about,
      question: "Como está?",
      newestClose: null,
      subjectState: null,
      promptVersion: "test",
      modelOptionId: "anthropic:sonnet",
      effort: "medium",
      now: new Date(),
    });
    if (reserved.status !== "ok") throw new Error(reserved.status);
    return reserved.conversation.id;
  }

  const logOf = (owner: { id: string }) => new AccessLogRepository(getDb(), owner).listRecent(50);

  async function reopen(owner: { headers: Headers }, id: string) {
    currentHeaders = new Headers(owner.headers);
    for (const [name, value] of Object.entries(origin)) currentHeaders.set(name, value);
    return readConversation(id);
  }

  it.each([
    ["held_operation", stored("held_operation")],
    ["contemplated_operation", stored("contemplated_operation")],
    ["draft_operation", draft],
  ])("records a portfolio read on reopening a %s conversation", async (_kind, about) => {
    const owner = await signedInUser({ withKey: false });
    const id = await conversationOf(owner, about);
    const before = await logOf(owner);

    expect((await reopen(owner, id)).status).toBe(200);

    const after = await logOf(owner);
    expect(after).toHaveLength(before.length + 1);
    expect(after[0]).toMatchObject({
      event: "portfolio_read",
      ipAddress: origin["x-real-ip"],
      userAgent: origin["user-agent"],
    });
  });

  it.each<[string, ChatSubject]>([
    ["asset", { kind: "asset", ticker }],
    ["option", { kind: "option", ticker: "PETRA400" }],
    ["exchange_rate", { kind: "exchange_rate", ticker: "USDBRL" }],
    ["suggestion", stored("suggestion")],
  ])("records nothing on reopening a %s conversation", async (_kind, about) => {
    const owner = await signedInUser({ withKey: false });
    const id = await conversationOf(owner, about);
    const before = await logOf(owner);

    expect((await reopen(owner, id)).status).toBe(200);

    await expect(logOf(owner)).resolves.toEqual(before);
  });

  it("records nothing when user B opens user A's operation conversation", async () => {
    const a = await signedInUser({ withKey: false });
    const id = await conversationOf(a, stored("held_operation"));
    const b = await signedInUser({ withKey: false });
    const before = await Promise.all([logOf(a), logOf(b)]);

    expect((await reopen(b, id)).status).toBe(404);

    await expect(Promise.all([logOf(a), logOf(b)])).resolves.toEqual(before);
  });
});
