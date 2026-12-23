import { instantSchema, type Ticker } from "@fetha/contracts";
import { engine, type ChartReadings } from "@fetha/engine";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";
import { buildChartReadingView } from "@/modules/market-data";

import { latestOutcomes } from "./chart-readings-repository";

// Read live, so any ticker works and a corporate-action factor typed in just now counts. Null
// when it cannot be read: a page renders without it rather than failing.
export async function loadChartReadings(
  db: Database,
  ticker: Ticker,
  now: Date = new Date(),
): Promise<ChartReadings | null> {
  try {
    const view = await buildChartReadingView(db, ticker, now);
    const result = await engine.chartReadings({
      view,
      ticker,
      at: instantSchema.parse(now.toISOString()),
    });
    if (result.ok) return result.value;
    console.error("chartReadings failed", { ticker, code: result.error.code });
  } catch (error) {
    console.error("chartReadings view failed", safeDbErrorMessage(error));
  }
  return null;
}

// The track record the newest night stored, or null before the first one.
export async function loadChartOutcomes(db: Database) {
  try {
    return await latestOutcomes(db);
  } catch (error) {
    console.error("chart outcomes read failed", safeDbErrorMessage(error));
    return null;
  }
}
