import { z } from "zod";
import type { AnalysisFacts, Centavos } from "@fetha/contracts";

import { formatBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { nowInstant } from "@/lib/instant";
import {
  mixesMoments,
  readOperationNow,
  type OperationReading,
  type ReadPrice,
} from "@/modules/portfolio";

import { operationSubject, readSubject } from "./operation-subject";
import {
  assumedPricesOf,
  OTHER_PRICES_NEEDED,
  operationPricingFacts,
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
import { assetCandle, defineTool, failed, marketFacts, UNKNOWN_TICKER } from "./shared";

const PAYOFF_POINTS = 9;

function difference(current: Centavos | "unbounded", variation: Centavos | "unbounded") {
  return current === "unbounded" || variation === "unbounded"
    ? null
    : formatBRL((variation - current) as Centavos);
}

function sideFacts(
  structure: string | null,
  reading: OperationReading,
  underlying: OperationReading["pricing"]["underlying"],
): AnalysisFacts {
  return {
    structure,
    prices: priceListFacts(underlying, reading.prices),
    pricing: operationPricingFacts(reading, PAYOFF_POINTS),
  };
}

function distinct(prices: readonly ReadPrice[]): ReadPrice[] {
  return [...new Map(prices.map((price) => [price.ticker, price])).values()];
}

export const compareOperationTool = defineTool({
  name: "compare_operation",
  description:
    "Compares the operation on the screen with a variation of one to " +
    `${String(MAX_LEGS)} legs on the same underlying, both at the same prices: each side's ` +
    "premium, risk and payoff, and the differences (variation minus current) of net premium, " +
    "max loss and max gain. For a held operation, current is what closing or keeping it is worth " +
    "now, at today's prices, not at the prices paid. Legs are as in price_structure. Optional " +
    "prices are only those the investor wrote in this conversation. Nothing is saved.",
  schema: z.strictObject({ legs: legsInputSchema, prices: pricesSchema }),
  async execute(context, { legs, prices: typed = [] }) {
    const found = await operationSubject(context);
    if (!found.ok) return failed(found.error);
    const { operation } = found;
    const { underlying } = operation;
    const currentTickers = [underlying, ...operation.legs.map((leg) => leg.ticker)];
    const variationTickers = [underlying, ...legs.map((leg) => leg.ticker)];
    const refused = refusedPrices(context, typed, [...currentTickers, ...variationTickers]);
    if (refused) return failed(refused);
    const candle = await assetCandle(context.db, underlying);
    if (!candle) return failed(UNKNOWN_TICKER);
    const known = await resolveLegs(context.db, context.now, underlying, legs);
    if (!known) return failed(FOREIGN_LEG);

    // The two sides are subtracted, so together they are one set of prices: a side with nothing
    // typed, left at the close, must not stand beside one at prices of now.
    if (mixesMoments(underlying, [...operation.legs, ...legs], typed)) {
      return failed(OTHER_PRICES_NEEDED);
    }

    const at = nowInstant(context.now);
    const current = await readSubject(
      operation,
      typed.filter((price) => currentTickers.includes(price.ticker)),
      at,
    );
    if (current.status !== "ok") return failed(readingError(current.status));
    const variation = await readOperationNow({
      at,
      underlying,
      legs: known.map(contemplated),
      typed: typed.filter((price) => variationTickers.includes(price.ticker)),
      ...(operation.kind === "held_operation" ? { excludeOperationId: operation.held.id } : {}),
    });
    if (variation.status !== "ok") return failed(readingError(variation.status));

    const before = current.reading.pricing;
    const after = variation.reading.pricing;
    const resolved = await resolveLegs(
      context.db,
      context.now,
      underlying,
      before.legs.map((valuation) => valuation.leg),
    );
    const [currentMatch, variationMatch] = await Promise.all([
      catalogMatch(underlying, resolved),
      catalogMatch(underlying, known),
    ]);
    const prices = distinct([...current.reading.prices, ...variation.reading.prices]);

    return marketFacts(
      underlying,
      [
        { ticker: underlying, session: candle.session },
        ...sessionsOf(prices).filter((read) => read.ticker !== underlying),
      ],
      {
        underlying,
        session: formatSessionDate(candle.session),
        current: sideFacts(currentMatch.name, current.reading, underlying),
        variation: sideFacts(variationMatch.name, variation.reading, underlying),
        difference: {
          netPremium: difference(before.netPremium, after.netPremium),
          maxLoss: difference(before.maxLoss, after.maxLoss),
          maxGain: difference(before.maxGain, after.maxGain),
        },
      },
      variationMatch.structure,
      assumedPricesOf(prices),
    );
  },
});
