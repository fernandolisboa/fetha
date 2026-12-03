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

// The ranking screen (docs/adr/0087): the nightly snapshot ranked on the server with the
// user's filters. Null until a snapshot with at least one readable row exists.
export async function loadFundamentalsRanking(
  db: Database,
  settings: RankingSettings,
): Promise<FundamentalsRankingView | null> {
  const snapshot = parseSnapshot(await allCompanyFundamentals(db));
  if (!snapshot) return null;
  const result = await engine.rankCompanies({
    companies: snapshot.companies.map((company) => company.reading),
    spec: {
      minAverageDailyTradedValue: minAverageDailyTradedValue(settings.liquidity),
      excludeUtilities: !settings.includeUtilities,
    },
  });
  if (!result.ok) {
    console.error("fundamentals ranking refused by the engine", result.error);
    return null;
  }
  return rankingView(snapshot, result.value, {
    order: settings.order,
    limit: topLimit(settings.top),
  });
}

// The asset page's panel: the snapshot row listing `ticker`, if any.
export async function loadTickerFundamentals(
  db: Database,
  ticker: string,
): Promise<SnapshotCompany | null> {
  const row = await companyFundamentalsOfTicker(db, ticker);
  return row ? parseSnapshotRow(row) : null;
}
