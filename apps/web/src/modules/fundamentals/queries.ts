import { engine } from "@fetha/engine";

import type { Database } from "@/db/client";

import { minAverageDailyTradedValue, topLimit, type RankingSettings } from "./ranking-settings";
import {
  parseSnapshot,
  parseSnapshotRow,
  rankingView,
  type FundamentalsRankingView,
  type SnapshotCompany,
} from "./ranking-view";
import { allCompanyFundamentals, companyFundamentalsOfTicker } from "./snapshot-repository";

// Whether the screen has nothing to show because no snapshot exists yet, versus one exists but
// could not be read (every stored row failed to parse, or the engine refused to rank it): the
// first disappears on the next nightly run regardless, the second needs that same run to write a
// readable snapshot (docs/adr/0087).
export type FundamentalsRankingResult =
  { status: "empty" } | { status: "unreadable" } | { status: "ok"; view: FundamentalsRankingView };

// The ranking screen (docs/adr/0087): the nightly snapshot ranked on the server with the
// user's filters.
export async function loadFundamentalsRanking(
  db: Database,
  settings: RankingSettings,
): Promise<FundamentalsRankingResult> {
  const rows = await allCompanyFundamentals(db);
  if (rows.length === 0) return { status: "empty" };
  const snapshot = parseSnapshot(rows);
  if (!snapshot) return { status: "unreadable" };
  const result = await engine.rankCompanies({
    companies: snapshot.companies.map((company) => company.reading),
    spec: {
      minAverageDailyTradedValue: minAverageDailyTradedValue(settings.liquidity),
      excludeUtilities: !settings.includeUtilities,
    },
  });
  if (!result.ok) {
    console.error("fundamentals ranking refused by the engine", result.error);
    return { status: "unreadable" };
  }
  return {
    status: "ok",
    view: rankingView(snapshot, result.value, {
      order: settings.order,
      limit: topLimit(settings.top),
    }),
  };
}

export async function loadTickerFundamentals(
  db: Database,
  ticker: string,
): Promise<SnapshotCompany | null> {
  const row = await companyFundamentalsOfTicker(db, ticker);
  return row ? parseSnapshotRow(row) : null;
}
