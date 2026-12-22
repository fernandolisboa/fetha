import Anthropic from "@anthropic-ai/sdk";
import type {
  BetaMessage,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { tickerSchema } from "@fetha/contracts";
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

import { POST } from "@/app/api/chat/questions/route";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { readBetterAuthSecret } from "@/lib/secret-box";
import { AiSettingsRepository } from "@/modules/ai-models/ai-settings-repository";
import { openVerificationLink } from "@/modules/auth/registration-test-support";
import { user } from "@/modules/auth/schema";
import { signUp } from "@/modules/auth/service";
import { CURRENT_TERMS_VERSION } from "@/modules/auth/terms";
import { testRequestHeaders, uniqueTestIp } from "@/modules/auth/test-support";
import { cotahistStockRowSchema } from "@/modules/market-data/adapters/cotahist/schema";
import { latestIngestedSession } from "@/modules/market-data";
import { upsertDailyCandles } from "@/modules/market-data/repositories/candle-repository";
import { candles, ingestionRuns } from "@/modules/market-data/schema";

import {
  deleteChatConversationAction,
  loadChatPanelAction,
  openChatConversationAction,
  renameChatConversationAction,
} from "./actions";
import { ChatRepository } from "./chat-repository";
import { chatExchanges } from "./schema";
import type { AskChatBody, ChatStreamEvent } from "./types";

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

function body(overrides: Partial<AskChatBody> = {}): AskChatBody {
  return {
    conversationId: null,
    subject,
    question: "Como fechou?",
    modelId: "anthropic:sonnet",
    webSearch: false,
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

    const panel = await loadChatPanelAction();
    expect(panel).toMatchObject({
      status: "ready",
      defaultModelId: "anthropic:sonnet",
      quota: { used: 2, cap: 300 },
      conversations: [{ id: accepted.conversation.id, title: "Como fechou?" }],
    });
    await expect(openChatConversationAction(accepted.conversation.id)).resolves.toMatchObject({
      status: "ok",
      conversation: { modelOptionId: "anthropic:sonnet", exchanges: [{}, {}] },
    });
    await expect(
      renameChatConversationAction(accepted.conversation.id, "  Novo nome "),
    ).resolves.toEqual({ status: "ok", title: "Novo nome" });
    await expect(renameChatConversationAction(accepted.conversation.id, "  ")).resolves.toEqual({
      status: "invalid",
    });

    const owner = currentHeaders;
    await signedInUser();
    await expect(openChatConversationAction(accepted.conversation.id)).resolves.toEqual({
      status: "not_found",
    });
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
