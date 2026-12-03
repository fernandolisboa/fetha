import Decimal from "decimal.js";
import type {
  CompanyFundamentals,
  CompanyRanking,
  CompanyRankingExclusion,
  CompanyRankingSpec,
  RankCompaniesInput,
  Result,
} from "../api";
import { err, invalidInput } from "./errors";
import { codeUnitCompare } from "./order";

type Eligible = { company: string; earningsYield: Decimal; returnOnCapital: Decimal };

const isPositive = (value: number | null): boolean => value !== null && value > 0;

function classify(
  company: CompanyFundamentals,
  spec: CompanyRankingSpec,
): CompanyRankingExclusion | Eligible {
  if (company.status === "financial") return "financial";
  if (company.sector === "utility" && spec.excludeUtilities) return "utility";
  if (company.status !== "computed") return company.status;
  if (!isPositive(company.ebit)) return "non_positive_ebit";
  const { earningsYield, returnOnCapital } = company;
  if (!isPositive(company.enterpriseValue) || earningsYield === null) {
    return "non_positive_enterprise_value";
  }
  if (!isPositive(company.capitalEmployed) || returnOnCapital === null) {
    return "non_positive_capital";
  }
  if (company.averageDailyTradedValue < spec.minAverageDailyTradedValue) return "below_liquidity";
  return {
    company: company.company,
    earningsYield: new Decimal(earningsYield),
    returnOnCapital: new Decimal(returnOnCapital),
  };
}

function descending<T extends Eligible>(rows: readonly T[], metric: (row: T) => Decimal): T[] {
  return [...rows].sort(
    (a, b) => metric(b).comparedTo(metric(a)) || codeUnitCompare(a.company, b.company),
  );
}

function validate(input: RankCompaniesInput): Result<null> {
  const floor = input.spec.minAverageDailyTradedValue;
  if (!Number.isSafeInteger(floor) || floor < 0) {
    return err(
      invalidInput(
        "spec.minAverageDailyTradedValue",
        "the liquidity floor must be a non-negative integer of centavos",
      ),
    );
  }
  const seen = new Set<string>();
  for (const [index, company] of input.companies.entries()) {
    if (seen.has(company.company)) {
      return err(
        invalidInput(`companies[${String(index)}].company`, `duplicate company ${company.company}`),
      );
    }
    seen.add(company.company);
  }
  return { ok: true, value: null };
}

export function rankCompanies(input: RankCompaniesInput): Result<CompanyRanking> {
  const invalid = validate(input);
  if (!invalid.ok) return invalid;

  const eligible: Eligible[] = [];
  const excluded: CompanyRanking["excluded"] = [];
  for (const company of input.companies) {
    const outcome = classify(company, input.spec);
    if (typeof outcome === "string") excluded.push({ company: company.company, reason: outcome });
    else eligible.push(outcome);
  }

  const withEarningsYieldRank = descending(eligible, (row) => row.earningsYield).map(
    (row, index) => ({ ...row, earningsYieldRank: index + 1 }),
  );
  const rated = descending(withEarningsYieldRank, (row) => row.returnOnCapital).map(
    (row, index) => ({ ...row, returnOnCapitalRank: index + 1 }),
  );
  const rankSum = (row: (typeof rated)[number]): number =>
    row.earningsYieldRank + row.returnOnCapitalRank;
  const combined = rated.sort(
    (a, b) =>
      rankSum(a) - rankSum(b) ||
      b.earningsYield.comparedTo(a.earningsYield) ||
      codeUnitCompare(a.company, b.company),
  );

  return {
    ok: true,
    value: {
      ranked: combined.map((row, index) => ({
        company: row.company,
        rank: index + 1,
        earningsYieldRank: row.earningsYieldRank,
        returnOnCapitalRank: row.returnOnCapitalRank,
      })),
      excluded: excluded.sort((a, b) => codeUnitCompare(a.company, b.company)),
    },
  };
}
