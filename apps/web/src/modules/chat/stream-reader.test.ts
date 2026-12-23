import { describe, expect, it, vi } from "vitest";

import { askChatQuestion, readChatStream } from "./stream-reader";
import type { AskChatBody, ChatStreamEvent } from "./types";

const conversation = {
  id: "c1",
  title: "Como está PETR4?",
  subject: { kind: "asset", ticker: "PETR4" },
  lastAskedAt: "2026-12-22T13:00:00.000Z",
};

const settled = {
  type: "settled",
  exchange: {
    id: "e1",
    question: "Como está PETR4?",
    askedAt: "2026-12-22T13:00:00.000Z",
    state: {
      status: "answered",
      reply: "Fechou em R$ 38,42.",
      model: "claude-sonnet-5-6",
      effort: "high",
      reads: [{ tool: "read_asset", ticker: "PETR4" }],
      sessions: [{ ticker: "PETR4", session: "2026-12-21" }],
      web: {
        queries: ["PETR4 dividendos"],
        sources: [
          { id: "w1", url: "https://www.b3.com.br/a", site: "b3.com.br", title: "Dividendos" },
        ],
      },
      assumedPrices: [
        {
          ticker: "PETR4",
          price: "38.2",
          origin: "typed",
          close: { price: "37.5", session: "2026-12-21" },
        },
      ],
      builder: {
        href: "/carteira/nova-operacao?conversa=e1",
        structure: "Trava de alta com calls",
      },
    },
  },
  cost: { estimatedUsd: "0.030000", partial: true },
  quota: { used: 12, cap: 300 },
};

const lines = [
  JSON.stringify({ type: "accepted", conversation, exchangeId: "e1" }),
  "",
  JSON.stringify({ type: "progress", step: "read_asset", ticker: "PETR4" }),
  "   ",
  JSON.stringify(settled),
];

function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

function split(text: string, size: number): Uint8Array[] {
  const bytes = new TextEncoder().encode(text);
  const chunks: Uint8Array[] = [];
  for (let start = 0; start < bytes.length; start += size) {
    chunks.push(bytes.slice(start, start + size));
  }
  return chunks;
}

async function read(chunks: Uint8Array[]): Promise<ChatStreamEvent[]> {
  const events: ChatStreamEvent[] = [];
  await readChatStream(streamOf(chunks), (event) => events.push(event));
  return events;
}

describe("readChatStream", () => {
  it("reads the search step and the sources, refusing an address that is not https", async () => {
    const searching = { type: "progress", step: "searching_web", ticker: null };
    const events = await read(split([JSON.stringify(searching), lines.at(-1)].join("\n"), 64));
    expect(events[0]).toEqual(searching);
    expect(JSON.stringify(events[1])).toContain("https://www.b3.com.br/a");
    const unsafe = JSON.stringify(settled).replace(
      "https://www.b3.com.br/a",
      "javascript:alert(1)",
    );
    await expect(read(split(unsafe, 64))).rejects.toThrow();
  });

  it("reads the queries of a failed question", async () => {
    const state = { status: "failed", reason: "unverified", queries: ["PETR4 dividendos"] };
    const failed = { ...settled, exchange: { ...settled.exchange, state } };
    const [event] = await read(split(JSON.stringify(failed), 64));
    expect(event?.type === "settled" && event.exchange.state).toEqual(state);
  });

  it.each([1, 3, 7, 64, 100_000])(
    "reads every event with chunks of %i bytes, blank lines included",
    async (size) => {
      const events = await read(split(`${lines.join("\n")}\n`, size));

      expect(events.map((event) => event.type)).toEqual(["accepted", "progress", "settled"]);
    },
  );

  it("turns the ISO dates into Date objects", async () => {
    const events = await read(split(lines.join("\n"), 16));
    const [accepted, , last] = events;

    expect(accepted?.type === "accepted" && accepted.conversation.lastAskedAt).toEqual(
      new Date("2026-12-22T13:00:00.000Z"),
    );
    expect(last?.type === "settled" && last.exchange.askedAt).toEqual(
      new Date("2026-12-22T13:00:00.000Z"),
    );
  });

  it("keeps the sessions, the builder link and the cost of a settled question", async () => {
    const [event] = await read(split(JSON.stringify(settled), 32));

    expect(event).toEqual({
      ...settled,
      exchange: { ...settled.exchange, askedAt: new Date(settled.exchange.askedAt) },
    });
  });

  it.each([
    { kind: "held_operation", ticker: "PETR4", id: "op-1" },
    {
      kind: "draft_operation",
      ticker: "PETR4",
      draft: {
        legs: [{ role: "stock", side: "buy", ticker: "PETR4", quantity: 100 }],
        recipeId: null,
      },
    },
  ])("keeps what tells a $kind apart", async (subject) => {
    const line = { type: "accepted", conversation: { ...conversation, subject }, exchangeId: "e1" };
    const [event] = await read(split(JSON.stringify(line), 32));

    expect(event?.type === "accepted" && event.conversation.subject).toEqual(subject);
  });

  it("reads a last line that has no newline", async () => {
    const events = await read(split(JSON.stringify(settled), 5));

    expect(events).toHaveLength(1);
  });

  it.each([
    ["a line that is not JSON", "not json\n"],
    ["an unknown event", `${JSON.stringify({ type: "token", text: "R$ 1" })}\n`],
    ["a cut line at the end", JSON.stringify(settled).slice(0, 20)],
  ])("rejects %s", async (_name, text) => {
    await expect(read(split(text, 8))).rejects.toThrow();
  });
});

describe("askChatQuestion", () => {
  const body: AskChatBody = {
    conversationId: null,
    subject: { kind: "asset", ticker: "PETR4" },
    question: "Como está?",
    modelId: "anthropic:sonnet",
    webSearch: false,
    effort: "medium",
  };

  it("posts the question as JSON and hands back the stream", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("\n", { status: 200 }));

    const result = await askChatQuestion(body, fetcher);

    expect(result.kind).toBe("stream");
    expect(fetcher).toHaveBeenCalledWith(
      "/api/chat/questions",
      expect.objectContaining({ method: "POST", body: JSON.stringify(body) }),
    );
  });

  it("reads the refusal code of a 4xx", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ code: "cap_reached" }, { status: 429 }));

    await expect(askChatQuestion(body, fetcher)).resolves.toEqual({
      kind: "refused",
      code: "cap_reached",
    });
  });

  it.each([
    ["a 500", () => Promise.resolve(new Response("boom", { status: 500 }))],
    ["an unknown code", () => Promise.resolve(Response.json({ code: "other" }, { status: 400 }))],
    ["a network error", () => Promise.reject(new TypeError("offline"))],
  ])("reports %s as failed", async (_name, respond) => {
    await expect(askChatQuestion(body, vi.fn<typeof fetch>(respond))).resolves.toEqual({
      kind: "failed",
    });
  });
});

describe("readChatStream on an exchange rate", () => {
  it("reads the subject, the progress of its tool and the read behind the answer", async () => {
    const events: ChatStreamEvent[] = [];
    const sent = [
      {
        type: "accepted",
        conversation: { ...conversation, subject: { kind: "exchange_rate", ticker: "USDBRL" } },
        exchangeId: "e1",
      },
      { type: "progress", step: "read_exchange_rate", ticker: "USDBRL" },
      {
        ...settled,
        exchange: {
          ...settled.exchange,
          state: {
            ...settled.exchange.state,
            reads: [{ tool: "read_exchange_rate", ticker: "USDBRL" }],
          },
        },
      },
    ];
    await readChatStream(
      streamOf([new TextEncoder().encode(sent.map((line) => JSON.stringify(line)).join("\n"))]),
      (event) => events.push(event),
    );
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({
      conversation: { subject: { kind: "exchange_rate", ticker: "USDBRL" } },
    });
  });
});
