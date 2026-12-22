import { sessionDateSchema } from "@fetha/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ChatReadSession, ChatWebSource } from "../types";
import { AnswerFooter } from "./answer-footer";

const session = (ticker: string, date: string): ChatReadSession => ({
  ticker,
  session: sessionDateSchema.parse(date),
});

function render(
  sessions: ChatReadSession[],
  builder: { href: string; structure: string } | null = null,
  web: { queries: string[]; sources: ChatWebSource[] } = { queries: [], sources: [] },
): string {
  return renderToStaticMarkup(
    createElement(AnswerFooter, {
      state: {
        status: "answered",
        reply: "ok",
        model: "claude-sonnet-5-6",
        reads: [],
        sessions,
        web,
        builder,
      },
    }),
  );
}

describe("AnswerFooter", () => {
  it("states one session once when every read is from it", () => {
    const html = render([session("PETR4", "2026-12-21"), session("VALE3", "2026-12-21")]);

    expect(html).toContain("Dados do pregão de 21/12/2026");
    expect(html).not.toContain("PETR4:");
  });

  it("names the session of each ticker when they differ", () => {
    const html = render([
      session("PETR4", "2026-12-21"),
      session("PETR4", "2026-12-21"),
      session("XPTO3", "2026-08-03"),
    ]);

    expect(html).toContain("PETR4: pregão de 21/12/2026 · XPTO3: pregão de 03/08/2026");
    expect(html).not.toContain("Dados do pregão");
  });

  it("states no session when the reply used no market data", () => {
    expect(render([])).not.toContain("pregão");
  });

  it("names the structure the builder button opens", () => {
    const html = render([], {
      href: "/carteira/nova-operacao?conversa=e1",
      structure: "Trava de alta com calls",
    });

    expect(html).toContain("Montar no simulador: trava de alta com calls");
    expect(html).toContain('href="/carteira/nova-operacao?conversa=e1"');
  });

  const source: ChatWebSource = {
    id: "w1",
    url: "https://valor.globo.com/empresas/petr4",
    site: "valor.globo.com",
    title: "Petrobras aprova dividendos",
  };

  it("says nothing about the web when it was not searched", () => {
    expect(render([])).not.toContain("web");
  });

  it("prints the queries that were searched and links the sources as outside data", () => {
    const html = render([], null, {
      queries: ["PETR4 dividendos", "Petrobras 2026"],
      sources: [source],
    });

    expect(html).toContain("Buscou na web: “PETR4 dividendos”, “Petrobras 2026”");
    expect(html).toContain("Fontes da web (fora dos dados do Fetha)");
    expect(html).toContain("Petrobras aprova dividendos");
    expect(html).toContain("valor.globo.com");
    expect(html).toContain('href="https://valor.globo.com/empresas/petr4"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("não usou nada");
  });

  it("says the answer used nothing from a search with no source cited", () => {
    const html = render([], null, { queries: ["PETR4 dividendos"], sources: [] });

    expect(html).toContain("A resposta não usou nada do que a busca encontrou.");
    expect(html).not.toContain("Fontes da web");
  });

  it("lists a source found for an earlier question without claiming a search", () => {
    const html = render([], null, { queries: [], sources: [source] });

    expect(html).toContain("Fontes da web");
    expect(html).not.toContain("Buscou na web");
  });
});
