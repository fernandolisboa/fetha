import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { CompanyFundamentals, CompanyRankingSpec } from "../api";
import { companyFundamentalsStatuses, companySectors } from "../api";
import { assertDefined } from "../internal/invariant";
import { rankCompanies } from "../internal/rank-companies";
import { fundamentals } from "../test/company-fundamentals-fixture";
import { centavos, decimalString } from "../test/support";

// Values that differ only past the 17th significant digit, where a double cannot tell them apart.
const metricArbitrary = fc
  .tuple(fc.integer({ min: -3, max: 3 }), fc.integer({ min: 0, max: 99 }))
  .map(([whole, tail]) =>
    decimalString(`${String(whole)}.10000000000000000${String(tail).padStart(2, "0")}`),
  );

const money = fc.option(fc.integer({ min: -1000, max: 1000 }).map(centavos), {
  freq: 8,
  nil: null,
});

const companyArbitrary = (id: string): fc.Arbitrary<CompanyFundamentals> =>
  fc
    .record({
      sector: fc.constantFrom(...companySectors),
      status: fc.constantFrom(...companyFundamentalsStatuses, "computed", "computed", "computed"),
      ebit: money,
      enterpriseValue: money,
      capitalEmployed: money,
      earningsYield: fc.option(metricArbitrary, { freq: 8, nil: null }),
      returnOnCapital: fc.option(metricArbitrary, { freq: 8, nil: null }),
      averageDailyTradedValue: fc.integer({ min: 0, max: 1000 }).map(centavos),
    })
    .map((drawn) => fundamentals({ company: id, ...drawn }));

const universeArbitrary = fc
  .uniqueArray(fc.integer({ min: 0, max: 999 }), { maxLength: 25 })
  .chain((ids) =>
    fc.tuple(...ids.map((id) => companyArbitrary(`c${String(id).padStart(3, "0")}`))),
  );

const specArbitrary: fc.Arbitrary<CompanyRankingSpec> = fc.record({
  minAverageDailyTradedValue: fc.integer({ min: 0, max: 1000 }).map(centavos),
  excludeUtilities: fc.boolean(),
});

function rank(companies: CompanyFundamentals[], spec: CompanyRankingSpec) {
  const result = rankCompanies({ companies, spec });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

const isPermutation = (values: number[]): boolean =>
  [...values].sort((a, b) => a - b).every((value, index) => value === index + 1);

const shuffle = <T>(items: readonly T[], seed: number): T[] => {
  const copy = [...items];
  let s = seed;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    const a = assertDefined(copy[i], "shuffle");
    copy[i] = assertDefined(copy[j], "shuffle");
    copy[j] = a;
  }
  return copy;
};

describe("rankCompanies invariants", () => {
  it("places every company exactly once, ranked or excluded with one reason", () => {
    fc.assert(
      fc.property(universeArbitrary, specArbitrary, (companies, spec) => {
        const ranking = rank(companies, spec);
        const placed = [
          ...ranking.ranked.map((r) => r.company),
          ...ranking.excluded.map((e) => e.company),
        ].sort();
        expect(placed).toEqual(companies.map((c) => c.company).sort());
        for (const excluded of ranking.excluded) expect(typeof excluded.reason).toBe("string");
      }),
    );
  });

  it("numbers each of the three ranks 1..n, the rows in combined-rank order", () => {
    fc.assert(
      fc.property(universeArbitrary, specArbitrary, (companies, spec) => {
        const { ranked } = rank(companies, spec);
        expect(ranked.map((r) => r.rank)).toEqual(ranked.map((_, i) => i + 1));
        expect(isPermutation(ranked.map((r) => r.earningsYieldRank))).toBe(true);
        expect(isPermutation(ranked.map((r) => r.returnOnCapitalRank))).toBe(true);
      }),
    );
  });

  it("orders each metric by its exact decimal value, beyond what a double can tell apart", () => {
    fc.assert(
      fc.property(universeArbitrary, specArbitrary, (companies, spec) => {
        const { ranked } = rank(companies, spec);
        const byId = new Map(companies.map((c) => [c.company, c]));
        for (const a of ranked) {
          for (const b of ranked) {
            const ca = assertDefined(byId.get(a.company), "company");
            const cb = assertDefined(byId.get(b.company), "company");
            const ey = new Decimal(ca.earningsYield ?? 0).comparedTo(cb.earningsYield ?? 0);
            const roc = new Decimal(ca.returnOnCapital ?? 0).comparedTo(cb.returnOnCapital ?? 0);
            if (ey > 0) expect(a.earningsYieldRank).toBeLessThan(b.earningsYieldRank);
            if (roc > 0) expect(a.returnOnCapitalRank).toBeLessThan(b.returnOnCapitalRank);
          }
        }
      }),
    );
  });

  it("never reorders two companies on a metric when another company joins", () => {
    fc.assert(
      fc.property(
        universeArbitrary,
        companyArbitrary("c-new"),
        specArbitrary,
        (companies, joining, spec) => {
          const before = rank(companies, spec).ranked;
          const after = new Map(
            rank([...companies, joining], spec).ranked.map((r) => [r.company, r]),
          );
          for (const a of before) {
            for (const b of before) {
              const a2 = assertDefined(after.get(a.company), "still ranked");
              const b2 = assertDefined(after.get(b.company), "still ranked");
              expect(Math.sign(a2.earningsYieldRank - b2.earningsYieldRank)).toBe(
                Math.sign(a.earningsYieldRank - b.earningsYieldRank),
              );
              expect(Math.sign(a2.returnOnCapitalRank - b2.returnOnCapitalRank)).toBe(
                Math.sign(a.returnOnCapitalRank - b.returnOnCapitalRank),
              );
            }
          }
        },
      ),
    );
  });

  it("is order-invariant: permuting the input never changes the ranking", () => {
    fc.assert(
      fc.property(
        universeArbitrary,
        specArbitrary,
        fc.integer({ min: 0, max: 1_000_000 }),
        (companies, spec, seed) => {
          expect(rank(shuffle(companies, seed), spec)).toEqual(rank(companies, spec));
        },
      ),
    );
  });
});
