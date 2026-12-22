import { chatPrompt } from "@fetha/prompts";
import { describe, expect, it } from "vitest";

import { createE2EReplayChatClient } from "./e2e-replay-client";
import { checkReply } from "./reply-check";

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
