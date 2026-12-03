import type { CompanyRanking } from "@fetha/engine";
import { describe, expect, it, vi } from "vitest";

import { parseSnapshot, parseSnapshotRow, rankingView } from "./ranking-view";
import type { StoredCompanyFundamentalsRow } from "./snapshot-repository";

const SESSION = "2026-12-02";

function reading(company: string, overrides: Record<string, unknown> = {}) {
  return {
    company,
    sector: "other",
    status: "computed",
    ticker: `${company}3`,
    statement: {
      form: "quarterly",
      periodEnd: "2026-09-30",
      version: 1,
      basis: "consolidated",
      asOf: "2026-11-13T03:00:00.000Z",
    },
    ebit: 100_000_00,
    marketCap: 900_000_00,
    enterpriseValue: 1_000_000_00,
    capitalEmployed: 500_000_00,
    earningsYield: "0.1",
    returnOnCapital: "0.2",
    evToEbit: "10",
    averageDailyTradedValue: 2_000_000_00,
    flags: [],
    ...overrides,
  };
}

function row(
  company: string,
  overrides: Partial<StoredCompanyFundamentalsRow> = {},
): StoredCompanyFundamentalsRow {
  return {
    cnpj: company,
    session: SESSION,
    companyName: `${company} S.A.`,
    tickers: [`${company}3`],
    reading: reading(company),
    documentUrl: null,
    ...overrides,
  };
}

describe("parseSnapshotRow", () => {
  it("keeps a row whose reading parses", () => {
    expect(parseSnapshotRow(row("AAAA"))?.reading.ticker).toBe("AAAA3");
  });

  it("drops a row whose reading no longer parses", () => {
    expect(parseSnapshotRow(row("AAAA", { reading: { company: "AAAA" } }))).toBeNull();
  });
});

describe("parseSnapshot", () => {
  it("is absent when no row parses", () => {
    expect(parseSnapshot([])).toBeNull();
    expect(parseSnapshot([row("AAAA", { reading: null })])).toBeNull();
  });

  it("reads the newest session among the rows that parse", () => {
    const snapshot = parseSnapshot([
      row("AAAA", { session: "2026-12-01" }),
      row("BBBB"),
      row("CCCC", { session: "2026-12-03", reading: "broken" }),
    ]);
    expect(snapshot?.session).toBe(SESSION);
    expect(snapshot?.companies.map((company) => company.reading.company)).toEqual(["AAAA", "BBBB"]);
  });

  it("logs the count of unreadable rows once, without their content", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      parseSnapshot([
        row("AAAA"),
        row("BBBB", { reading: "broken" }),
        row("CCCC", { reading: { secret: "leaked content" } }),
      ]);
      expect(error).toHaveBeenCalledTimes(1);
      expect(error.mock.calls[0]?.join(" ")).not.toContain("leaked content");
      expect(error.mock.calls[0]?.join(" ")).toContain("2");
    } finally {
      error.mockRestore();
    }
  });

  it("does not log when every row parses", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      parseSnapshot([row("AAAA"), row("BBBB")]);
      expect(error).not.toHaveBeenCalled();
    } finally {
      error.mockRestore();
    }
  });
});

const snapshot = parseSnapshot([
  row("AAAA", {
    reading: reading("AAAA", { flags: ["share_count_unconfirmed"], evToEbit: null }),
  }),
  row("BBBB"),
  row("CCCC", { companyName: null }),
  row("DDDD", { reading: reading("DDDD", { status: "financial", ticker: null }) }),
  row("EEEE"),
  row("FFFF", { companyName: "Alfa S.A.", reading: reading("FFFF", { ticker: null }) }),
]);

const ranking: CompanyRanking = {
  ranked: [
    { company: "BBBB", rank: 1, earningsYieldRank: 2, returnOnCapitalRank: 1 },
    { company: "AAAA", rank: 2, earningsYieldRank: 1, returnOnCapitalRank: 3 },
    { company: "CCCC", rank: 3, earningsYieldRank: 3, returnOnCapitalRank: 2 },
  ],
  excluded: [
    { company: "DDDD", reason: "financial" },
    { company: "EEEE", reason: "below_liquidity" },
    { company: "FFFF", reason: "below_liquidity" },
  ],
};

describe("rankingView", () => {
  if (!snapshot) throw new Error("fixture snapshot must parse");

  it("orders the Magic Formula by the combined rank, carrying every figure of the row", () => {
    const view = rankingView(snapshot, ranking, { order: "magic", limit: null });
    expect(view.session).toBe(SESSION);
    expect(view.rankedCount).toBe(3);
    expect(view.ranked.map((r) => [r.position, r.ticker])).toEqual([
      [1, "BBBB3"],
      [2, "AAAA3"],
      [3, "CCCC3"],
    ]);
    expect(view.ranked[1]).toEqual({
      company: "AAAA",
      position: 2,
      rank: 2,
      earningsYieldRank: 1,
      returnOnCapitalRank: 3,
      ticker: "AAAA3",
      companyName: "AAAA S.A.",
      earningsYield: "0.1",
      returnOnCapital: "0.2",
      evToEbit: null,
      enterpriseValue: 1_000_000_00,
      marketCap: 900_000_00,
      averageDailyTradedValue: 2_000_000_00,
      statement: { periodEnd: "2026-09-30", form: "quarterly" },
      flags: ["share_count_unconfirmed"],
    });
  });

  it("orders Valor by the earnings yield rank and Qualidade by the return on capital rank", () => {
    const valor = rankingView(snapshot, ranking, { order: "valor", limit: null });
    expect(valor.ranked.map((r) => [r.position, r.company])).toEqual([
      [1, "AAAA"],
      [2, "BBBB"],
      [3, "CCCC"],
    ]);
    const qualidade = rankingView(snapshot, ranking, { order: "qualidade", limit: null });
    expect(qualidade.ranked.map((r) => [r.position, r.company])).toEqual([
      [1, "BBBB"],
      [2, "CCCC"],
      [3, "AAAA"],
    ]);
  });

  it("cuts the table at the top N after sorting, still counting every ranked company", () => {
    const view = rankingView(snapshot, ranking, { order: "valor", limit: 2 });
    expect(view.ranked.map((r) => r.company)).toEqual(["AAAA", "BBBB"]);
    expect(view.rankedCount).toBe(3);
  });

  it("groups the excluded companies by reason in the engine's order, labelled by ticker or name", () => {
    const view = rankingView(snapshot, ranking, { order: "magic", limit: 30 });
    expect(view.excludedCount).toBe(3);
    expect(view.excluded).toEqual([
      {
        reason: "financial",
        companies: [{ company: "DDDD", ticker: null, companyName: "DDDD S.A." }],
      },
      {
        reason: "below_liquidity",
        companies: [
          { company: "FFFF", ticker: null, companyName: "Alfa S.A." },
          { company: "EEEE", ticker: "EEEE3", companyName: "EEEE S.A." },
        ],
      },
    ]);
  });

  it("sorts a company with neither ticker nor name by its masked CNPJ", () => {
    const cnpj = "55555555000199";
    const noNameSnapshot = parseSnapshot([
      row("AAAA"),
      row(cnpj, { companyName: null, reading: reading(cnpj, { ticker: null }) }),
    ]);
    if (!noNameSnapshot) throw new Error("fixture snapshot must parse");

    const view = rankingView(
      noNameSnapshot,
      {
        ranked: [],
        excluded: [
          { company: "AAAA", reason: "below_liquidity" },
          { company: cnpj, reason: "below_liquidity" },
        ],
      },
      { order: "magic", limit: null },
    );

    expect(view.excluded).toEqual([
      {
        reason: "below_liquidity",
        companies: [
          { company: cnpj, ticker: null, companyName: null },
          { company: "AAAA", ticker: "AAAA3", companyName: "AAAA S.A." },
        ],
      },
    ]);
  });
});
