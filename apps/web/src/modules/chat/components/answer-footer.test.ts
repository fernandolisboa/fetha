import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ChatAssumedPrice, ChatReadSession, ChatWebSource } from "../types";
import { AnswerFooter } from "./answer-footer";

const session = (ticker: string, date: string): ChatReadSession => ({
  ticker,
  session: sessionDateSchema.parse(date),
});

function render(
  sessions: ChatReadSession[],
  builder: { href: string; structure: string } | null = null,
  assumedPrices: ChatAssumedPrice[] = [],
  web: { queries: string[]; sources: ChatWebSource[] } = { queries: [], sources: [] },
): string {
  return renderToStaticMarkup(
    createElement(AnswerFooter, {
      state: {
        status: "answered",
        reply: "ok",
        model: "claude-sonnet-5-6",
        effort: "medium",
        reads: [],
        sessions,
        web,
        assumedPrices,
        builder,
      },
    }),
  );
}

const assumed = (
  ticker: string,
  price: string,
  origin: ChatAssumedPrice["origin"],
  close: string | null,
): ChatAssumedPrice => ({
  ticker,
  price: decimalStringSchema.parse(price),
  origin,
  close:
    close === null
      ? null
      : { price: decimalStringSchema.parse(close), session: sessionDateSchema.parse("2026-12-21") },
});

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
    const html = render([], null, [], {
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
    const html = render([], null, [], { queries: ["PETR4 dividendos"], sources: [] });

    expect(html).toContain("A resposta não usou nada do que a busca encontrou.");
    expect(html).not.toContain("Fontes da web");
  });

  it("lists a source found for an earlier question without claiming a search", () => {
    const html = render([], null, [], { queries: [], sources: [source] });

    expect(html).toContain("Fontes da web");
    expect(html).not.toContain("Buscou na web");
  });

  it("shows each typed price beside the close it stands in for, every scenario of a ticker", () => {
    const html = render([], null, [
      assumed("PETR4", "38.2", "typed", "37.5"),
      assumed("PETR4", "36", "typed", "37.5"),
    ]);

    expect(html).toContain(
      "Preços que você digitou: PETR4 R$\u00a038,20 (fechamento de 21/12/2026: R$\u00a037,50); PETR4 R$\u00a036,00 (fechamento de 21/12/2026: R$\u00a037,50)",
    );
    expect(html).not.toContain("estimado");
  });

  it("names an estimated price apart, keeps four decimals and says when there is no close", () => {
    const html = render([], null, [
      assumed("PETR4", "38.2", "typed", "37.5"),
      assumed("PETRA40", "1.0225", "estimated", null),
    ]);

    expect(html).toContain("Preço que você digitou: PETR4 R$\u00a038,20");
    expect(html).toContain(
      "Preço estimado pelo Fetha com a volatilidade do último fechamento: PETRA40 R$\u00a01,0225 (sem fechamento no Fetha)",
    );
  });

  it("does not repeat in the sessions line a ticker listed with its price", () => {
    const html = render([session("PETR4", "2026-12-21"), session("VALE3", "2026-08-03")], null, [
      assumed("PETR4", "38.2", "typed", "37.5"),
    ]);

    expect(html).toContain("Dados do pregão de 03/08/2026");
    expect(html).not.toContain("PETR4: pregão");
  });

  it("prints an index level in points, never in reais", () => {
    const html = render([], null, [assumed("IBOV11", "135000", "typed", "134210.55")]);

    expect(html).toContain(
      "IBOV11 135.000,00\u00a0pontos (fechamento de 21/12/2026: 134.210,55\u00a0pontos)",
    );
    expect(html).not.toContain("R$");
  });

  it("keeps each price on one line with its unit", () => {
    const html = render([], null, [assumed("PETR4", "38.2", "typed", "37.5")]);

    expect(html).not.toContain("R$ ");
  });
});

describe("AnswerFooter on a PTAX", () => {
  it("dates a PTAX as a PTAX, never as a trading session", () => {
    const html = render([session("USDBRL", "2026-12-21")]);

    expect(html).toContain("PTAX de 21/12/2026");
    expect(html).not.toContain("pregão");
  });

  it("states the date of two pairs once when they share it", () => {
    const html = render([session("USDBRL", "2026-12-21"), session("EURBRL", "2026-12-21")]);

    expect(html).toContain(">PTAX de 21/12/2026<");
  });

  it("names each pair when their dates differ", () => {
    const html = render([session("USDBRL", "2026-12-21"), session("EURBRL", "2026-12-18")]);

    expect(html).toContain("USD/BRL: PTAX de 21/12/2026 · EUR/BRL: PTAX de 18/12/2026");
  });

  it("keeps a ticker's session and a pair's PTAX apart even on the same date", () => {
    const html = render([session("PETR4", "2026-12-21"), session("USDBRL", "2026-12-21")]);

    expect(html).toContain("PETR4: pregão de 21/12/2026 · USD/BRL: PTAX de 21/12/2026");
  });
});

describe("AnswerFooter on the model", () => {
  it("names the effort beside it", () => {
    expect(render([])).toContain("Modelo: Claude Sonnet 5.6 · esforço médio");
  });
});
