import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { createMarketauxProvider, marketauxUrl, parseMarketauxBody } from "./provider";

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));
}

const now = new Date("2026-10-13T03:00:00Z");

describe("marketauxUrl", () => {
  it("asks for the last week of entity-filtered news on the B3 symbols", () => {
    const url = new URL(marketauxUrl(["PETR4"], "secret", now));
    expect(url.origin + url.pathname).toBe("https://api.marketaux.com/v1/news/all");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      symbols: "PETR4.SA",
      filter_entities: "true",
      must_have_entities: "true",
      language: "pt,en",
      published_after: "2026-10-06T03:00",
      limit: "3",
      api_token: "secret",
    });
  });
});

describe("parseMarketauxBody", () => {
  it("keeps one article per scored entity on a requested ticker", () => {
    const result = parseMarketauxBody(200, fixture("news-all.json"), ["PETR4"]);
    expect(result).toEqual({
      kind: "ok",
      articles: [
        {
          articleId: "6f2c1a90-3b7e-4c1d-9a55-0e1f2a3b4c5d",
          ticker: "PETR4",
          title: "Petrobras anuncia nova descoberta no pré-sal",
          url: "https://www.exemplo-noticias.com.br/petrobras-descoberta-pre-sal",
          source: "exemplo-noticias.com.br",
          publishedAt: new Date("2026-10-12T14:05:00Z"),
          sentiment: "0.6124",
        },
        {
          articleId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5e",
          ticker: "PETR4",
          title: "Petrobras faces lawsuit over fuel pricing",
          url: "https://www.example-news.com/petrobras-lawsuit",
          source: "example-news.com",
          publishedAt: new Date("2026-10-11T09:30:00Z"),
          sentiment: "-0.4519",
        },
      ],
    });
  });

  it.each([
    [402, fixture("usage-limit-reached.json"), "usage_limit_reached"],
    [429, null, "http_429"],
    [429, { error: { code: "Slow down, please" } }, "http_429"],
  ])("reads the plan's limits as rate limited, with a reason (%i)", (status, body, reason) => {
    expect(parseMarketauxBody(status, body, ["PETR4"])).toEqual({ kind: "rate_limited", reason });
  });

  it.each([
    [401, fixture("invalid-api-token.json"), "invalid_api_token"],
    [500, "oops", "http_500"],
    [500, { error: { code: "Internal error: token abc123 rejected" } }, "http_500"],
    [500, { error: { code: "a".repeat(41) } }, "http_500"],
  ])("never keeps the provider's free text as a reason (%i)", (status, body, reason) => {
    expect(parseMarketauxBody(status, body, ["PETR4"])).toEqual({ kind: "failed", reason });
  });

  it("rejects an article whose link is not https", () => {
    const news = fixture("news-all.json") as { data: { url: string }[] };
    const first = news.data[0];
    if (first) {
      first.url = "javascript:alert(1)";
    }
    expect(parseMarketauxBody(200, news, ["PETR4"])).toEqual({
      kind: "failed",
      reason: "unexpected_shape",
    });
  });
});

describe("createMarketauxProvider", () => {
  const timeout = () => new DOMException("timed out", "TimeoutError");
  const unreadable = (error: Error, status = 200) => {
    const response = new Response("{}", { status });
    response.json = () => Promise.reject(error);
    return response;
  };

  it.each([
    ["timeout", () => Promise.reject(timeout())],
    ["timeout", () => Promise.resolve(unreadable(timeout()))],
    ["network", () => Promise.reject(new TypeError("fetch failed"))],
    ["network", () => Promise.resolve(unreadable(new TypeError("terminated")))],
    ["not_json", () => Promise.resolve(new Response("<html>"))],
    ["http_502", () => Promise.resolve(new Response("<html>", { status: 502 }))],
  ])("fails without throwing, reason %s", async (reason, answer) => {
    const provider = createMarketauxProvider("secret", vi.fn<typeof fetch>(answer));
    expect(await provider.latestArticles(["PETR4"], now)).toEqual({ kind: "failed", reason });
  });

  it("gives every request a time limit", async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response("{}")));
    await createMarketauxProvider("secret", fetchImpl).latestArticles(["PETR4"], now);
    expect(fetchImpl.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
