import type { Database } from "@/db/client";
import { isProductionDatabaseHost, isProductionDeployment, readE2ESecret } from "@/modules/auth";
import { latestCandle } from "@/modules/market-data";

import { e2eRanking } from "./e2e-ranking";
import { replaceRanking } from "./repository";

export type SeedE2ERelativeStrengthResult =
  | { ok: true; session: string }
  | { ok: false; reason: "e2e_not_available" | "no_market_data" | "newer_ranking_stored" };

// E2E only (the CI database holds a few sessions, never a year): replaces the ranking with one
// whose first stock is `ticker`, at its newest ingested close.
export async function seedE2ERelativeStrength(
  db: Database,
  ticker: string,
): Promise<SeedE2ERelativeStrengthResult> {
  if (isProductionDeployment() || isProductionDatabaseHost() || !readE2ESecret()) {
    return { ok: false, reason: "e2e_not_available" };
  }
  const candle = await latestCandle(db, ticker);
  if (!candle) return { ok: false, reason: "no_market_data" };
  const written = await replaceRanking(db, {
    session: candle.session,
    reading: e2eRanking(candle.session, ticker),
    engineVersion: "e2e",
  });
  if (written === "superseded") return { ok: false, reason: "newer_ranking_stored" };
  return { ok: true, session: candle.session };
}
