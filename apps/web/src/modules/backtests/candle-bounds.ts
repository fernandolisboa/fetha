import type { SessionDate, Ticker } from "@fetha/contracts";
import { engine, type BacktestConfig } from "@fetha/engine";

import type { Database } from "@/db/client";
import { candleSessionBoundsInRange, firstOptionPriceSession } from "@/modules/market-data";

export async function backtestCandleBounds(
  db: Database,
  strategy: Pick<BacktestConfig["strategy"], "definition" | "structure">,
  universe: Ticker[],
  period: { from: SessionDate; to: SessionDate },
): Promise<{ first: string; last: string } | undefined> {
  // Only `collections` is read, and it depends on neither the calendar nor the instant.
  const { collections } = engine.dataWindow({
    strategy: { id: strategy.structure.id, ...strategy },
    instruments: universe,
    calendar: [],
    at: `${period.to}T23:59:59.999Z`,
  });
  const needsOptionData =
    collections.includes("optionPrices") || collections.includes("impliedVolatilityIndex");
  const firstOptionSession = needsOptionData ? await firstOptionPriceSession(db) : undefined;
  return candleSessionBoundsInRange(db, universe, {
    from: firstOptionSession && firstOptionSession > period.from ? firstOptionSession : period.from,
    to: period.to,
  });
}
