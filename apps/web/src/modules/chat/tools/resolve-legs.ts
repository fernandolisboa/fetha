import { z } from "zod";
import {
  legSides,
  quantitySchema,
  tickerSchema,
  type ContemplatedLeg,
  type DecimalString,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";

import type { Database } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { isMarketIndex, optionSeriesDetail } from "@/modules/market-data";
import { getStructures, matchStructure } from "@/modules/strategies";

import type { PricedStructure } from "./tool";

export const MAX_LEGS = 4;
const MAX_QUANTITY = 1_000_000;
export const FOREIGN_LEG =
  "A leg is neither the underlying itself nor a listed, unexpired option series of it.";

export const legsInputSchema = z
  .array(
    z.strictObject({
      side: z.enum(legSides),
      ticker: tickerSchema,
      quantity: z.int().min(1).max(MAX_QUANTITY),
    }),
  )
  .min(1)
  .max(MAX_LEGS);

export type ResolvedLeg = ContemplatedLeg & {
  strike: DecimalString | null;
  expiry: SessionDate | null;
};

// Null when any leg is neither the underlying nor a listed, unexpired series of it.
export async function resolveLegs(
  db: Database,
  now: Date,
  underlying: Ticker,
  legs: readonly { side: ContemplatedLeg["side"]; ticker: Ticker; quantity: number }[],
): Promise<ResolvedLeg[] | null> {
  const today = todaySaoPauloDate(now);
  const resolved = await Promise.all(
    legs.map(async (leg): Promise<ResolvedLeg | null> => {
      const quantity = quantitySchema.parse(leg.quantity);
      const base = { side: leg.side, ticker: leg.ticker, quantity };
      if (leg.ticker === underlying) {
        return isMarketIndex(underlying)
          ? null
          : { ...base, role: "stock", strike: null, expiry: null };
      }
      const series = await optionSeriesDetail(db, leg.ticker, today, 1);
      if (!series || series.underlying !== underlying || series.expired) return null;
      return { ...base, role: series.right, strike: series.strike, expiry: series.expiry };
    }),
  );
  const known = resolved.filter((leg) => leg !== null);
  return known.length === legs.length ? known : null;
}

export function contemplated({ role, side, ticker, quantity }: ContemplatedLeg): ContemplatedLeg {
  return { role, side, ticker, quantity };
}

export interface CatalogMatch {
  name: string | null;
  // Set when the legs are a catalog structure the builder can open.
  structure: PricedStructure | null;
}

export async function catalogMatch(
  underlying: Ticker,
  legs: readonly ResolvedLeg[] | null,
): Promise<CatalogMatch> {
  const match = legs && matchStructure(await getStructures(), legs);
  if (!match) return { name: null, structure: null };
  return {
    name: match.structure.name,
    structure: {
      underlying,
      structureId: match.structure.id,
      name: match.structure.name,
      legs: match.legs.map(contemplated),
    },
  };
}
