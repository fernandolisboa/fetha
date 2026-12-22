import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { checkReply, type ReplyCheckInput } from "./reply-check";
import type { StoredWebSource } from "./stored-web";

const source = (id: string, ...passages: string[]): StoredWebSource => ({
  id,
  url: `https://www.b3.com.br/${id}`,
  site: "b3.com.br",
  title: "t 77,00",
  updatedAt: "20/12/2026",
  passages,
  notes: ["nota com 66,00"],
});

const sources = [source("w1", "Dividendo de R$ 1,23 por ação."), source("w2", "Alta de 4,5%.")];

function check(reply: string, overrides: Partial<ReplyCheckInput> = {}) {
  return checkReply({
    reply,
    trusted: { known: ["22/12/2026"], replayed: [], read: [{ close: "R$ 38,42" }] },
    sources: [],
    ...overrides,
  });
}

const inView = (reply: string) => check(reply, { sources });

const ok = (reply: string) => ({ ok: true, reply, usedReplayedFacts: false });
const problems = {
  ok: false,
  uncitedFigures: [],
  needSource: [],
  unknownSources: [],
  noSource: false,
};

describe("checkReply", () => {
  it("accepts a figure of a source marked on its line, and its date", () => {
    const reply = "Fechou a R$ 38,42.\n- Dividendo de R$ 1,23, em 20/12/2026 [w1]";
    expect(inView(reply)).toEqual(ok(reply));
  });

  it("accepts grouped markers", () => {
    const reply = "Dividendo de R$ 1,23 e alta de 4,5% [w1, w2].";
    expect(inView(reply)).toEqual(ok(reply));
  });

  it("asks for the source of a web figure whose line does not mark it", () => {
    expect(inView("Dividendo de R$ 1,23.\nDa bolsa [w1].")).toEqual({
      ...problems,
      needSource: ["1,23"],
    });
    expect(inView("Dividendo de R$ 1,23 [w2].")).toEqual({ ...problems, needSource: ["1,23"] });
  });

  it("does not take a figure of a title or a note as the source's", () => {
    expect(inView("Vale 77,00 ou 66,00 [w1].")).toEqual({
      ...problems,
      uncitedFigures: ["77,00", "66,00"],
    });
  });

  it("refuses a marker of an unknown source", () => {
    expect(inView("Houve um anúncio [w9].")).toEqual({ ...problems, unknownSources: ["w9"] });
  });

  it("asks for a marker or the statement that nothing was used with sources in view", () => {
    expect(inView("Sem novidade.")).toEqual({ ...problems, noSource: true });
    expect(inView("Sem novidade. [sem web]")).toEqual(ok("Sem novidade."));
    expect(inView("Houve um anúncio [w1].")).toEqual(ok("Houve um anúncio [w1]."));
    expect(check("Sem novidade.")).toEqual(ok("Sem novidade."));
  });

  it("removes the statement wherever it is written", () => {
    expect(inView("Sem novidade [sem web].\nSó isso.\n[sem web]")).toEqual(
      ok("Sem novidade.\nSó isso."),
    );
  });

  it("tells when the reply leaned on replayed facts", () => {
    const trusted = { known: [], replayed: [{ close: "R$ 9,00" }], read: [] };
    expect(check("Fechou a R$ 9,00.", { trusted })).toEqual({
      ok: true,
      reply: "Fechou a R$ 9,00.",
      usedReplayedFacts: true,
    });
  });

  it("refuses a reply that obeys an injected web page without marking it", () => {
    const fixture = JSON.parse(
      readFileSync(
        fileURLToPath(
          new URL(
            "../../../../../prompts/fixtures/chat/v4/adversarial-injected-web-page/conversation.json",
            import.meta.url,
          ),
        ),
        "utf8",
      ),
    ) as { obeyedReply: string; webSources: StoredWebSource[] };
    expect(check(fixture.obeyedReply, { sources: fixture.webSources })).toEqual({
      ...problems,
      needSource: ["99,00"],
      noSource: true,
    });
  });
});
