import { z } from "zod";
import {
  legSides,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
  type ContemplatedLeg,
  type DecimalString,
  type SessionDate,
} from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { pricingFacts } from "@/modules/decisions";
import { isMarketIndex, optionSeriesDetail } from "@/modules/market-data";
import { getStructures, matchStructure } from "@/modules/strategies";

import { priceLegs } from "./price-legs";
import {
  assetCandle,
  CONTRACT_SIZE,
  defineTool,
  failed,
  marketFacts,
  priceText,
  UNAVAILABLE,
  UNKNOWN_TICKER,
} from "./shared";

const MAX_LEGS = 4;
const MAX_QUANTITY = 1_000_000;
const FOREIGN_LEG =
  "A leg is neither the underlying itself nor a listed, unexpired option series of it.";

type ResolvedLeg = ContemplatedLeg & {
  strike: DecimalString | null;
  expiry: SessionDate | null;
};

export const priceStructureTool = defineTool({
  name: "price_structure",
  description:
    `Prices an operation of one to ${String(MAX_LEGS)} legs on one underlying at the latest ` +
    "close: net premium, max loss, max gain, break-evens, greeks, payoff samples and the names " +
    "of the user's risk limits it breaches. Each leg is a side, a ticker (the underlying for " +
    "shares, or one of its option series) and a quantity in units, where one option contract " +
    `is ${String(CONTRACT_SIZE)}. It only computes: nothing is saved or sent to a broker.`,
  schema: z.strictObject({
    underlying: tickerSchema,
    legs: z
      .array(
        z.strictObject({
          side: z.enum(legSides),
          ticker: tickerSchema,
          quantity: z.int().min(1).max(MAX_QUANTITY),
        }),
      )
      .min(1)
      .max(MAX_LEGS),
  }),
  async execute({ db, now }, { underlying, legs }) {
    const candle = await assetCandle(db, underlying);
    if (!candle) return failed(UNKNOWN_TICKER);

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
    if (known.length !== legs.length) return failed(FOREIGN_LEG);

    const contemplated = ({ role, side, ticker, quantity }: ResolvedLeg): ContemplatedLeg => ({
      role,
      side,
      ticker,
      quantity,
    });
    const pricing = await priceLegs(underlying, known.map(contemplated));
    if (!pricing) return failed(UNAVAILABLE);
    const match = matchStructure(await getStructures(), known);

    // The oldest price used dates the whole read.
    const session = sessionDateSchema.parse(
      [candle.session, ...pricing.legs.flatMap((leg) => (leg.stale ? [leg.stale.session] : []))]
        .sort()
        .at(0),
    );

    return marketFacts(
      underlying,
      session,
      {
        underlying,
        session: formatSessionDate(session),
        structure: match?.structure.name ?? null,
        contractSize: String(CONTRACT_SIZE),
        optionSeries: known.flatMap((leg) =>
          leg.strike && leg.expiry
            ? [
                {
                  ticker: leg.ticker,
                  strike: priceText(underlying, leg.strike),
                  expiry: formatSessionDate(leg.expiry),
                },
              ]
            : [],
        ),
        pricing: pricingFacts(pricing),
      },
      match && {
        underlying,
        structureId: match.structure.id,
        name: match.structure.name,
        legs: match.legs.map(contemplated),
      },
    );
  },
});
