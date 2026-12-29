import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { providerNewsSentence, providerNewsState } from "./provider-news-state";
import type { NewsArticle } from "./repositories/news-repository";

const article: NewsArticle = {
  provider: "marketaux",
  articleId: "a",
  ticker: "PETR4",
  title: "Notícia",
  url: "https://example.com/a",
  source: "example.com",
  publishedAt: new Date("2026-12-20T12:00:00.000Z"),
  sentiment: "0.1000" as DecimalString,
};
// 01:00 UTC is still the previous day in São Paulo.
const attemptedAt = new Date("2026-12-28T01:00:00.000Z");
const succeededAt = new Date("2026-12-21T12:00:00.000Z");

function sentence(input: Parameters<typeof providerNewsState>[0]): string | null {
  return providerNewsSentence(providerNewsState(input));
}

describe("providerNewsState", () => {
  it("says an asset never asked about was never searched, and how it gets searched", () => {
    expect(sentence({ articles: [], lastAttempt: null, lastSuccessAt: null })).toBe(
      "Ainda não buscamos notícias deste ativo. A busca roda toda noite para os ativos que estão em alguma watchlist.",
    );
  });

  it("dates a search that found nothing by the São Paulo day", () => {
    expect(
      sentence({
        articles: [],
        lastAttempt: { status: "ok", at: attemptedAt },
        lastSuccessAt: attemptedAt,
      }),
    ).toBe("Buscamos em 27/12/2026 e não havia notícia recente deste ativo.");
  });

  it("dates the collection under the articles", () => {
    expect(
      sentence({
        articles: [article],
        lastAttempt: { status: "ok", at: attemptedAt },
        lastSuccessAt: attemptedAt,
      }),
    ).toBe("Última coleta em 27/12/2026.");
  });

  it("claims no collection date for articles with no recorded search", () => {
    expect(sentence({ articles: [article], lastAttempt: null, lastSuccessAt: null })).toBeNull();
  });

  const failure = "A última busca, em 27/12/2026, falhou; tentamos de novo na próxima noite.";

  it.each([
    ["failed", [article], succeededAt, "O que aparece aqui é da coleta de 21/12/2026."],
    ["failed", [], succeededAt, "Na coleta de 21/12/2026, não havia notícia recente."],
    ["failed", [article], null, "O que aparece aqui é de antes da falha."],
    ["failed", [], null, "Ainda não houve nenhuma coleta que desse certo."],
    ["rate_limited", [], null, "Ainda não houve nenhuma coleta que desse certo."],
  ] as const)(
    "after a %s attempt says what is shown is from (%#)",
    (status, articles, lastSuccessAt, earlier) => {
      expect(
        sentence({
          articles: [...articles],
          lastAttempt: { status, at: attemptedAt },
          lastSuccessAt,
        }),
      ).toBe(`${failure} ${earlier}`);
    },
  );
});
