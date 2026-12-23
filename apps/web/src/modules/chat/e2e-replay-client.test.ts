import { chatPrompt } from "@fetha/prompts";
import { describe, expect, it } from "vitest";

import { createE2EReplayChatClient } from "./e2e-replay-client";
import type { ChatModelStep } from "./model-client";
import { checkReply } from "./reply-check";

const question = (kind: string, text: string) =>
  `<context>\n{"subject":{"kind":"${kind}","ticker":null,"underlying":"PETR4"},"today":"22/12/2026","newestClose":"21/12/2026"}\n</context>\n\n${text}`;

function turnFor(text: string, kind = "held_operation") {
  return createE2EReplayChatClient().open({
    system: "s",
    tools: [],
    questionTools: [],
    effort: "medium",
    messages: [{ role: "user", text: question(kind, text) }],
  });
}

const start = (text: string, kind?: string) =>
  turnFor(text, kind).next({ kind: "start" }, { timeoutMs: 1 });

async function callOf(text: string, kind?: string) {
  const step: ChatModelStep = await start(text, kind);
  if (step.kind !== "tool_calls") throw new Error(step.kind);
  return step.calls.map(({ name, input }) => ({ name, input }));
}

async function replyTo(text: string, facts: unknown): Promise<string> {
  const step = await turnFor(text).next(
    {
      kind: "tool_results",
      finalAnswer: false,
      results: [{ callId: "replay-read", content: JSON.stringify(facts), isError: false }],
    },
    { timeoutMs: 1 },
  );
  if (step.kind !== "reply") throw new Error(step.kind);
  return step.text;
}

const price = (origin: string) => ({
  ticker: "PETR4",
  price: "R$ 38,20",
  origin,
  lastClose: "R$ 37,50",
  lastCloseSession: "21/12/2026",
});

describe("the scripted model on an operation", () => {
  it.each(["held_operation", "contemplated_operation", "suggestion", "draft_operation"])(
    "reads a %s",
    async (kind) => {
      await expect(callOf("Vale a pena sair?", kind)).resolves.toEqual([
        { name: "read_operation", input: {} },
      ]);
    },
  );

  it("passes the prices the question wrote", async () => {
    await expect(callOf("E com PETR4 a 38,20 e PETRA40 a R$ 1,15?")).resolves.toEqual([
      {
        name: "read_operation",
        input: {
          prices: [
            { ticker: "PETR4", price: "38,20" },
            { ticker: "PETRA40", price: "1,15" },
          ],
        },
      },
    ]);
  });

  it("passes a price written with a verb before it", async () => {
    await expect(callOf("PETR4 está a 38,20, saio?")).resolves.toEqual([
      { name: "read_operation", input: { prices: [{ ticker: "PETR4", price: "38,20" }] } },
    ]);
  });

  it("compares a variation written in the question", async () => {
    await expect(
      callOf("Que variação? E se fosse compra 100 PETRX123 e venda 100 PETR4?"),
    ).resolves.toEqual([
      {
        name: "compare_operation",
        input: {
          legs: [
            { side: "buy", ticker: "PETRX123", quantity: 100 },
            { side: "sell", ticker: "PETR4", quantity: 100 },
          ],
        },
      },
    ]);
  });

  it("quotes the typed price of the underlying, its last close and the max loss", async () => {
    await expect(
      replyTo("PETR4 a 38,20?", { prices: [price("typed")], pricing: { maxLoss: "R$ 85,00" } }),
    ).resolves.toBe(
      "Com a PETR4 a R$ 38,20, que você digitou (último fechamento: R$ 37,50), a perda máxima é de R$ 85,00.",
    );
  });

  it("quotes the close when nothing was typed", async () => {
    await expect(
      replyTo("Sair?", { prices: [price("close")], pricing: { maxLoss: "R$ 85,00" } }),
    ).resolves.toBe("No fechamento, a PETR4 vale R$ 38,20 e a perda máxima é de R$ 85,00.");
  });

  it("quotes both sides of a comparison", async () => {
    await expect(
      replyTo("variação compra 100 PETRX123", {
        current: { pricing: { maxLoss: "R$ 85,00" } },
        variation: { pricing: { maxLoss: "R$ 40,00" } },
      }),
    ).resolves.toBe("Na variação a perda máxima é de R$ 40,00; na operação atual, R$ 85,00.");
  });
});

const source = {
  id: "w1",
  url: "https://www.b3.com.br/a",
  site: "b3.com.br",
  title: "Dividendos",
  updatedAt: null,
  passages: ["Dividendo de R$ 1,23 por ação."],
  notes: [],
};
const facts = [
  { tool: "read_asset", ticker: "PETR4", facts: { close: "R$ 38,42", session: "21/12/2026" } },
];

describe("createE2EReplayChatClient", () => {
  it("answers a follow-up in a conversation with web sources so that it passes the check", async () => {
    const turn = createE2EReplayChatClient().open({
      system: "",
      tools: [],
      questionTools: [],
      effort: "medium",
      messages: [
        {
          role: "user",
          text: chatPrompt.renderPastQuestion({
            question: "O que saiu na web?",
            reply: "",
            newestClose: "21/12/2026",
            facts,
            web: [{ id: "w1" }],
          }),
        },
        { role: "assistant", text: "Dividendo de R$ 1,23 [w1]." },
        { role: "user", text: "E agora?" },
      ],
    });
    const step = await turn.next({ kind: "start" }, { timeoutMs: 1000 });
    if (step.kind !== "reply") throw new Error(step.kind);

    const check = checkReply({
      reply: step.text,
      trusted: { known: [], replayed: [facts], read: [] },
      sources: [source],
    });
    expect(check).toMatchObject({ ok: true });
    expect(check.ok && check.reply).not.toContain("[sem web]");
  });
});
