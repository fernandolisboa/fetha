import { z } from "zod";
import { quantitySchema, tickerSchema, type ContemplatedLeg, type Ticker } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import {
  CONTRACT_SIZE,
  isMarketIndex,
  isSeriesExpired,
  optionSeriesDetail,
  tradingSessionForDate,
} from "@/modules/market-data";

const serieParamSchema = z
  .string()
  .transform((value) => value.toUpperCase())
  .pipe(tickerSchema);

export interface BuilderSeriesLot {
  underlying: Ticker;
  structureId: "long-call" | "long-put";
  legs: ContemplatedLeg[];
}

// The builder's `?serie=`: the smallest lot of that series, bought (an index option
// trades by the contract, ADR-0063). Null, so the builder opens plain,
// for a series that is unknown, expired or of an underlying other than `ticker`.
export async function builderSeriesLot(
  db: Database,
  { serie, ticker }: { serie: unknown; ticker: Ticker | undefined },
  now: Date = new Date(),
): Promise<BuilderSeriesLot | null> {
  const parsed = serieParamSchema.safeParse(serie);
  if (!parsed.success) return null;
  const series = await optionSeriesDetail(db, parsed.data, todaySaoPauloDate(now), 0);
  if (!series || series.expired) return null;
  if (ticker !== undefined && ticker !== series.underlying) return null;
  const expirySession = await tradingSessionForDate(db, series.expiry);
  if (!expirySession || isSeriesExpired(series.expiry, expirySession.close, now)) return null;
  return {
    underlying: series.underlying,
    structureId: series.right === "call" ? "long-call" : "long-put",
    legs: [
      {
        role: series.right,
        side: "buy",
        ticker: series.ticker,
        quantity: quantitySchema.parse(isMarketIndex(series.underlying) ? 1 : CONTRACT_SIZE),
      },
    ],
  };
}
