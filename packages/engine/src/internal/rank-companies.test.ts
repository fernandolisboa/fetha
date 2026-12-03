import { describe, expect, it } from "vitest";
import type { CompanyFundamentals, CompanyRankingSpec } from "../api";
import { fundamentals } from "../test/company-fundamentals-fixture";
import { centavos, decimalString } from "../test/support";
import { rankCompanies } from "./rank-companies";

const spec: CompanyRankingSpec = {
  minAverageDailyTradedValue: centavos(100),
  excludeUtilities: true,
};

const liquid = { averageDailyTradedValue: centavos(100) };

function rank(companies: CompanyFundamentals[], over: Partial<CompanyRankingSpec> = {}) {
  const result = rankCompanies({ companies, spec: { ...spec, ...over } });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

const reasonOf = (company: CompanyFundamentals, over: Partial<CompanyRankingSpec> = {}) =>
  rank([company], over).excluded[0]?.reason ?? null;

describe("rankCompanies: exclusions", () => {
  it("ranks a computed, liquid company with positive EBIT, enterprise value and capital", () => {
    expect(reasonOf(fundamentals(liquid))).toBeNull();
  });

  it("gives every excluded company exactly one reason, the first that applies", () => {
    const allWrong = {
      ebit: centavos(-1),
      enterpriseValue: centavos(-1),
      capitalEmployed: centavos(-1),
      averageDailyTradedValue: centavos(0),
    };
    expect(reasonOf(fundamentals({ ...allWrong, status: "financial", sector: "utility" }))).toBe(
      "financial",
    );
    expect(reasonOf(fundamentals({ ...allWrong, status: "no_price", sector: "utility" }))).toBe(
      "utility",
    );
    for (const status of [
      "no_statement",
      "stale_statement",
      "incomplete_statement",
      "no_price",
      "no_share_count",
    ] as const) {
      expect(reasonOf(fundamentals({ ...allWrong, status }))).toBe(status);
    }
    expect(reasonOf(fundamentals(allWrong))).toBe("non_positive_ebit");
    expect(reasonOf(fundamentals({ ...allWrong, ebit: centavos(1), earningsYield: null }))).toBe(
      "non_positive_enterprise_value",
    );
    expect(
      reasonOf(
        fundamentals({
          ...allWrong,
          ebit: centavos(1),
          enterpriseValue: centavos(1),
          returnOnCapital: null,
        }),
      ),
    ).toBe("non_positive_capital");
    expect(
      reasonOf(
        fundamentals({
          ...allWrong,
          ebit: centavos(1),
          enterpriseValue: centavos(1),
          capitalEmployed: centavos(1),
        }),
      ),
    ).toBe("below_liquidity");
  });

  it("excludes a zero EBIT, enterprise value or capital as non-positive", () => {
    expect(reasonOf(fundamentals({ ...liquid, ebit: centavos(0) }))).toBe("non_positive_ebit");
    expect(reasonOf(fundamentals({ ...liquid, enterpriseValue: centavos(0) }))).toBe(
      "non_positive_enterprise_value",
    );
    expect(reasonOf(fundamentals({ ...liquid, capitalEmployed: centavos(0) }))).toBe(
      "non_positive_capital",
    );
  });

  it("reads a missing figure as not positive", () => {
    expect(reasonOf(fundamentals({ ...liquid, ebit: null }))).toBe("non_positive_ebit");
    expect(reasonOf(fundamentals({ ...liquid, enterpriseValue: null }))).toBe(
      "non_positive_enterprise_value",
    );
    expect(reasonOf(fundamentals({ ...liquid, earningsYield: null }))).toBe(
      "non_positive_enterprise_value",
    );
    expect(reasonOf(fundamentals({ ...liquid, capitalEmployed: null }))).toBe(
      "non_positive_capital",
    );
    expect(reasonOf(fundamentals({ ...liquid, returnOnCapital: null }))).toBe(
      "non_positive_capital",
    );
  });

  it("keeps utilities when the filter is off, financial companies never", () => {
    expect(
      reasonOf(fundamentals({ ...liquid, sector: "utility" }), { excludeUtilities: false }),
    ).toBeNull();
    expect(
      reasonOf(fundamentals({ ...liquid, status: "financial", sector: "financial" }), {
        excludeUtilities: false,
      }),
    ).toBe("financial");
  });

  it("keeps a company exactly at the liquidity floor", () => {
    expect(reasonOf(fundamentals({ averageDailyTradedValue: centavos(100) }))).toBeNull();
    expect(reasonOf(fundamentals({ averageDailyTradedValue: centavos(99) }))).toBe(
      "below_liquidity",
    );
  });

  it("orders the excluded companies by id", () => {
    const ranking = rank([
      fundamentals({ company: "b", status: "no_price" }),
      fundamentals({ company: "a", status: "financial" }),
    ]);
    expect(ranking.excluded).toEqual([
      { company: "a", reason: "financial" },
      { company: "b", reason: "no_price" },
    ]);
  });
});

describe("rankCompanies: ranks", () => {
  const company = (id: string, earningsYield: string, returnOnCapital: string) =>
    fundamentals({
      ...liquid,
      company: id,
      earningsYield: decimalString(earningsYield),
      returnOnCapital: decimalString(returnOnCapital),
    });

  it("sorts each metric descending by decimal value, not by string", () => {
    const ranking = rank([
      company("a", "9.000000", "10.000000"),
      company("b", "10.000000", "9.000000"),
      company("c", "0.100000", "0.123456"),
    ]);
    expect(ranking.ranked).toEqual([
      { company: "b", rank: 1, earningsYieldRank: 1, returnOnCapitalRank: 2 },
      { company: "a", rank: 2, earningsYieldRank: 2, returnOnCapitalRank: 1 },
      { company: "c", rank: 3, earningsYieldRank: 3, returnOnCapitalRank: 3 },
    ]);
  });

  it("breaks a metric tie by company id", () => {
    const ranking = rank([company("b", "0.1", "0.1"), company("a", "0.1", "0.1")]);
    expect(ranking.ranked).toEqual([
      { company: "a", rank: 1, earningsYieldRank: 1, returnOnCapitalRank: 1 },
      { company: "b", rank: 2, earningsYieldRank: 2, returnOnCapitalRank: 2 },
    ]);
  });

  it("breaks a rank-sum tie by earnings yield, then by company id", () => {
    // a: EY 1, ROC 3 (sum 4); b: EY 2, ROC 2 (4); c: EY 3, ROC 1 (4).
    const ranking = rank([
      company("c", "0.1", "0.9"),
      company("b", "0.2", "0.5"),
      company("a", "0.3", "0.1"),
    ]);
    expect(ranking.ranked.map((r) => r.company)).toEqual(["a", "b", "c"]);
    const tied = rank([company("b", "0.2", "0.1"), company("a", "0.1", "0.2")]);
    // a: EY 2, ROC 1; b: EY 1, ROC 2; equal sums, b has the higher earnings yield.
    expect(tied.ranked.map((r) => r.company)).toEqual(["b", "a"]);
    // Equal earnings yields: a ranks 1 on it by id, b ranks 1 on return; equal sums go by id.
    const even = rank([company("b", "0.1", "0.2"), company("a", "0.1", "0.1")]);
    expect(even.ranked.map((r) => r.company)).toEqual(["a", "b"]);
  });

  it("ranks nothing from nothing", () => {
    expect(rank([])).toEqual({ ranked: [], excluded: [] });
  });
});

describe("rankCompanies: invalid input", () => {
  it("rejects a duplicate company", () => {
    expect(rankCompanies({ companies: [fundamentals({}), fundamentals({})], spec })).toMatchObject({
      ok: false,
      error: { code: "invalid_input", path: "companies[1].company" },
    });
  });

  it("rejects a negative or fractional liquidity floor", () => {
    for (const floor of [-1, 0.5]) {
      expect(
        rankCompanies({
          companies: [],
          spec: { ...spec, minAverageDailyTradedValue: centavos(floor) },
        }),
      ).toMatchObject({
        ok: false,
        error: { code: "invalid_input", path: "spec.minAverageDailyTradedValue" },
      });
    }
  });
});
