import { z } from "zod";
import { tickerSchema } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { readOperationNow } from "@/modules/portfolio";

import {
  assumedPricesOf,
  operationPricingFacts,
  optionSeriesFacts,
  priceListFacts,
  pricesSchema,
  readingError,
  refusedPrices,
  sessionsOf,
} from "./prices";
import {
  catalogMatch,
  contemplated,
  FOREIGN_LEG,
  legsInputSchema,
  MAX_LEGS,
  resolveLegs,
} from "./resolve-legs";
import {
  assetCandle,
  CONTRACT_SIZE,
  defineTool,
  failed,
  marketFacts,
  UNKNOWN_TICKER,
} from "./shared";

export const priceStructureTool = defineTool({
  name: "price_structure",
  description:
    `Prices an operation of one to ${String(MAX_LEGS)} legs on one underlying at the latest ` +
    "close: net premium, max loss, max gain, break-evens, greeks, payoff samples and the names " +
    "of the user's risk limits it breaches. Each leg is a side, a ticker (the underlying for " +
    "shares, or one of its option series) and a quantity in units, where one option contract " +
    `is ${String(CONTRACT_SIZE)}. Optional prices replace closes with prices the investor wrote ` +
    "in this conversation, never any other. It only computes: nothing is saved or sent to a broker.",
  schema: z.strictObject({
    underlying: tickerSchema,
    legs: legsInputSchema,
    prices: pricesSchema,
  }),
  async execute(context, { underlying, legs, prices: typed = [] }) {
    const { db, now } = context;
    const refused = refusedPrices(context, typed, [underlying, ...legs.map((leg) => leg.ticker)]);
    if (refused) return failed(refused);
    const candle = await assetCandle(db, underlying);
    if (!candle) return failed(UNKNOWN_TICKER);
    const known = await resolveLegs(db, now, underlying, legs);
    if (!known) return failed(FOREIGN_LEG);

    const result = await readOperationNow({
      underlying,
      legs: known.map(contemplated),
      typed,
    });
    if (result.status !== "ok") return failed(readingError(result.status));
    const { reading } = result;
    const match = await catalogMatch(underlying, known);
    const assumed = assumedPricesOf(reading.prices);
    const sessions = [
      { ticker: underlying, session: candle.session },
      ...sessionsOf(reading.prices).filter((read) => read.ticker !== underlying),
    ];

    return marketFacts(
      underlying,
      sessions,
      {
        underlying,
        session: formatSessionDate(candle.session),
        structure: match.name,
        contractSize: String(CONTRACT_SIZE),
        optionSeries: optionSeriesFacts(underlying, known, reading.prices),
        ...(assumed.length > 0 ? { prices: priceListFacts(underlying, reading.prices) } : {}),
        pricing: operationPricingFacts(reading),
      },
      match.structure,
      assumed,
    );
  },
});
