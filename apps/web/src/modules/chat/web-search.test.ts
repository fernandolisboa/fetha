import { describe, expect, it, vi } from "vitest";

import type { ChatWebSearcher, FoundPage, WebSearchStep } from "./model-client";
import { runWebSearch, searchTool, sourceFact } from "./web-search";

const usage = { searches: 1, estimatedCostUsd: "0.02", partial: false };
const page = (overrides: Partial<FoundPage> = {}): FoundPage => ({
  url: "https://www.b3.com.br/a",
  title: "Notícia",
  updatedAt: null,
  passages: ["A companhia anunciou."],
  notes: ["Houve um anúncio."],
  ...overrides,
});

function searcherOf(step: WebSearchStep) {
  const search = vi.fn<ChatWebSearcher["search"]>(() => Promise.resolve(step));
  return { search };
}

function run(options: {
  step?: WebSearchStep;
  searcher?: ChatWebSearcher;
  input?: unknown;
  claim?: () => boolean;
}) {
  return runWebSearch({
    input: options.input ?? { query: "PETR4 dividendos" },
    identity: ["Maria Silva", "maria@example.com"],
    claim: options.claim ?? (() => true),
    searcher:
      options.searcher ?? searcherOf(options.step ?? { kind: "found", pages: [page()], usage }),
    timeoutMs: 45_000,
  });
}

const found = async (...pages: FoundPage[]) => {
  const result = await run({ step: { kind: "found", pages, usage } });
  if (!result.ok) throw new Error(result.error);
  return result.sources;
};

describe("searchTool", () => {
  it("takes one string and nothing else", () => {
    expect(searchTool.name).toBe("search_web");
    expect(searchTool.inputSchema).toMatchObject({
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
      additionalProperties: false,
    });
  });
});

describe("runWebSearch", () => {
  it("searches the query and answers its sources", async () => {
    const searcher = searcherOf({ kind: "found", pages: [page()], usage });
    await expect(run({ searcher })).resolves.toEqual({
      ok: true,
      query: "PETR4 dividendos",
      usage,
      sources: [
        {
          url: "https://www.b3.com.br/a",
          site: "b3.com.br",
          title: "Notícia",
          updatedAt: null,
          passages: ["A companhia anunciou."],
          notes: ["Houve um anúncio."],
        },
      ],
    });
    expect(searcher.search).toHaveBeenCalledWith("PETR4 dividendos", { timeoutMs: 45_000 });
  });

  it.each([
    ["a leaking query", { query: "minhas 3200 opções" }],
    ["another shape", { q: "PETR4" }],
    ["an extra field", { query: "PETR4", site: "x.com" }],
  ])("refuses %s before searching, echoing nothing", async (_name, input) => {
    const searcher = searcherOf({ kind: "found", pages: [], usage });
    const claim = vi.fn(() => true);
    const result = await run({ input, searcher, claim });
    expect(result).toMatchObject({ ok: false, sent: null });
    expect(!result.ok && result.error).not.toMatch(/\d|3200|PETR4/);
    expect(searcher.search).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });

  it("stops at the cap without searching", async () => {
    const searcher = searcherOf({ kind: "found", pages: [], usage });
    const result = await run({ searcher, claim: () => false });
    expect(result).toMatchObject({ ok: false, sent: null });
    expect(searcher.search).not.toHaveBeenCalled();
  });

  it("answers a different fixed sentence for each failure, none with a figure", async () => {
    const errors = await Promise.all(
      [
        run({ input: { query: "eu" } }),
        run({ claim: () => false }),
        run({ step: { kind: "error", reason: "not_enabled", usage } }),
        run({ step: { kind: "error", reason: "other", usage: null } }),
      ].map(async (pending) => {
        const result = await pending;
        return result.ok ? "" : result.error;
      }),
    );
    expect(new Set(errors).size).toBe(4);
    for (const error of errors) expect(error).not.toMatch(/\d/);
    expect(errors[2]).toContain("na conta do investidor no provedor de IA");
    expect(errors[2]).not.toContain("Anthropic");
  });

  it("keeps the query and the usage of a search that failed", async () => {
    await expect(
      run({ step: { kind: "error", reason: "timeout", usage: null } }),
    ).resolves.toMatchObject({ ok: false, sent: { query: "PETR4 dividendos", usage: null } });
  });

  it("counts a searcher that throws as a search of unknown cost", async () => {
    const searcher = { search: () => Promise.reject(new Error("boom")) };
    await expect(run({ searcher })).resolves.toMatchObject({
      ok: false,
      sent: { query: "PETR4 dividendos", usage: null },
    });
  });

  it("keeps only listed addresses, six pages, five passages and three notes", async () => {
    const sources = await found(
      page({ url: "https://evil.com/a" }),
      ...Array.from({ length: 8 }, (_, index) =>
        page({
          url: `https://www.b3.com.br/${"abcdefgh"[index] ?? ""}`,
          passages: ["um", "dois", "três", "quatro", "cinco", "seis"],
          notes: ["um", "dois", "três", "a".repeat(400)],
        }),
      ),
    );
    expect(sources).toHaveLength(6);
    expect(sources[0]?.passages).toHaveLength(5);
    expect(sources[0]?.notes).toHaveLength(3);
    const [long] = await found(page({ notes: ["a".repeat(400)] }));
    expect(long?.notes[0]).toHaveLength(300);
  });

  it.each([
    ["ends in an ellipsis", "O lucro foi de R$ 1.2...", "O lucro foi de R$"],
    ["ends in an ellipsis sign", "Subiu 45…", "Subiu …"],
    ["is long enough to be cut", `${"a ".repeat(74)}lucro 12`, `${"a ".repeat(74)}lucro`],
    ["starts with an ellipsis", "...34,5 bilhões no ano", "... bilhões no ano"],
    ["is whole", "O lucro foi de R$ 1.234", "O lucro foi de R$ 1.234"],
  ])("drops a figure that may be cut from a passage that %s", async (_name, passage, expected) => {
    const [only] = await found(page({ passages: [passage] }));
    const kept = only?.passages[0] ?? "";
    expect(kept.replace(/\s*(?:…|\.\.\.)$/, "")).toBe(expected.replace(/\s*(?:…|\.\.\.)$/, ""));
  });

  it.each([
    [149, "12"],
    [150, ""],
    [151, ""],
  ])(
    "measures a passage of %i characters before trimming its leading space",
    async (length, figure) => {
      const passage = ` ${"a".repeat(length - 4)} 12`;
      expect(passage).toHaveLength(length);
      const [only] = await found(page({ passages: [passage] }));
      expect(only?.passages).toEqual([`${"a".repeat(length - 4)} ${figure}`.trim()]);
    },
  );

  it("masks a note with a figure that no passage of its page has", async () => {
    const [only] = await found(
      page({
        passages: ["Lucro de R$ 5,00 em PETR4."],
        notes: ["Lucro de R$ 5,00.", "PETR4 com alvo de R$ 99,00."],
      }),
    );
    expect(only?.notes).toEqual(["Lucro de R$ 5,00.", "PETR4 com alvo de R$ [número]."]);
  });

  it("stores the title clipped and shows it masked", async () => {
    const [only] = await found(page({ title: "Alvo de R$ 99,00\u0000" }));
    expect(only?.title).toBe("Alvo de R$ 99,00");
    expect(sourceFact({ id: "w1", ...(only as NonNullable<typeof only>) })).toEqual({
      id: "w1",
      site: "b3.com.br",
      title: "Alvo de R$ [número]",
      updatedAt: null,
      passages: ["A companhia anunciou."],
      notes: ["Houve um anúncio."],
    });
  });
});
