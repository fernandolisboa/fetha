import {
  companyFundamentalsSchema,
  type Centavos,
  type CompanyFundamentals,
  type CompanyFundamentalsFlag,
  type DecimalString,
  type StatementForm,
} from "@fetha/contracts";
import {
  companyRankingExclusions,
  type CompanyRanking,
  type CompanyRankingExclusion,
  type RankedCompany,
} from "@fetha/engine";

import { formatCNPJ } from "@/lib/format/cnpj";

import type { RankingOrder } from "./ranking-settings";
import type { StoredCompanyFundamentalsRow } from "./snapshot-repository";

export interface SnapshotCompany {
  session: string;
  companyName: string | null;
  tickers: string[];
  documentUrl: string | null;
  reading: CompanyFundamentals;
}

export interface FundamentalsSnapshot {
  session: string;
  companies: SnapshotCompany[];
}

// A stored reading that no longer parses is absent until the next night (docs/adr/0087).
export function parseSnapshotRow(row: StoredCompanyFundamentalsRow): SnapshotCompany | null {
  const reading = companyFundamentalsSchema.safeParse(row.reading);
  if (!reading.success) return null;
  return {
    session: row.session,
    companyName: row.companyName,
    tickers: row.tickers,
    documentUrl: row.documentUrl,
    reading: reading.data,
  };
}

export function parseSnapshot(
  rows: readonly StoredCompanyFundamentalsRow[],
): FundamentalsSnapshot | null {
  const companies = rows
    .map(parseSnapshotRow)
    .filter((company): company is SnapshotCompany => company !== null);
  const unreadable = rows.length - companies.length;
  if (unreadable > 0) {
    console.error(`fundamentals snapshot: ${String(unreadable)} stored row(s) could not be read`);
  }
  const session = companies.reduce<string | null>(
    (newest, company) => (newest === null || company.session > newest ? company.session : newest),
    null,
  );
  return session === null ? null : { session, companies };
}

export interface RankedCompanyView {
  company: string;
  position: number;
  rank: number;
  earningsYieldRank: number;
  returnOnCapitalRank: number;
  ticker: string | null;
  companyName: string | null;
  earningsYield: DecimalString | null;
  returnOnCapital: DecimalString | null;
  evToEbit: DecimalString | null;
  enterpriseValue: Centavos | null;
  marketCap: Centavos | null;
  averageDailyTradedValue: Centavos;
  statement: { periodEnd: string; form: StatementForm } | null;
  flags: CompanyFundamentalsFlag[];
}

export interface ExcludedCompanyView {
  company: string;
  ticker: string | null;
  companyName: string | null;
}

export interface ExclusionGroup {
  reason: CompanyRankingExclusion;
  companies: ExcludedCompanyView[];
}

export interface FundamentalsRankingView {
  session: string;
  rankedCount: number;
  ranked: RankedCompanyView[];
  excludedCount: number;
  excluded: ExclusionGroup[];
}

// "Valor" and "Qualidade" are the Magic Formula's own rows sorted by one of its two ranks
// (docs/adr/0087, "One universe, three rankings").
function positionOf(row: RankedCompany, order: RankingOrder): number {
  switch (order) {
    case "magic":
      return row.rank;
    case "valor":
      return row.earningsYieldRank;
    case "qualidade":
      return row.returnOnCapitalRank;
  }
}

function excludedLabel(company: ExcludedCompanyView): string {
  return company.ticker ?? company.companyName ?? formatCNPJ(company.company);
}

export function rankingView(
  snapshot: FundamentalsSnapshot,
  ranking: CompanyRanking,
  { order, limit }: { order: RankingOrder; limit: number | null },
): FundamentalsRankingView {
  const byCompany = new Map(snapshot.companies.map((entry) => [entry.reading.company, entry]));

  const ranked = ranking.ranked
    .flatMap((row): RankedCompanyView[] => {
      const entry = byCompany.get(row.company);
      if (!entry) return [];
      const { reading } = entry;
      return [
        {
          company: row.company,
          position: positionOf(row, order),
          rank: row.rank,
          earningsYieldRank: row.earningsYieldRank,
          returnOnCapitalRank: row.returnOnCapitalRank,
          ticker: reading.ticker,
          companyName: entry.companyName,
          earningsYield: reading.earningsYield,
          returnOnCapital: reading.returnOnCapital,
          evToEbit: reading.evToEbit,
          enterpriseValue: reading.enterpriseValue,
          marketCap: reading.marketCap,
          averageDailyTradedValue: reading.averageDailyTradedValue,
          statement: reading.statement
            ? { periodEnd: reading.statement.periodEnd, form: reading.statement.form }
            : null,
          flags: reading.flags,
        },
      ];
    })
    .sort((a, b) => a.position - b.position);

  const excluded = companyRankingExclusions
    .map((reason) => ({
      reason,
      companies: ranking.excluded
        .filter((row) => row.reason === reason)
        .map((row) => {
          const entry = byCompany.get(row.company);
          return {
            company: row.company,
            ticker: entry?.reading.ticker ?? null,
            companyName: entry?.companyName ?? null,
          };
        })
        .sort((a, b) => excludedLabel(a).localeCompare(excludedLabel(b), "pt-BR")),
    }))
    .filter((group) => group.companies.length > 0);

  return {
    session: snapshot.session,
    rankedCount: ranked.length,
    ranked: limit === null ? ranked : ranked.slice(0, limit),
    excludedCount: ranking.excluded.length,
    excluded,
  };
}
