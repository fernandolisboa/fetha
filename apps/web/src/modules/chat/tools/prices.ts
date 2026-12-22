import { Decimal } from "decimal.js";
import { z } from "zod";
import {
  decimalStringSchema,
  tickerSchema,
  type AnalysisFacts,
  type DecimalString,
  type Ticker,
} from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { formatProbabilityOfProfit } from "@/lib/format/probability-of-profit";
import { pricingFacts } from "@/modules/decisions";
import type { OperationReading, OperationReadingFailure, ReadPrice } from "@/modules/portfolio";

import type { ChatAssumedPrice, ChatReadSession } from "../types";
import type { ResolvedLeg } from "./resolve-legs";
import { NO_MARKET_PRICE, priceText, UNAVAILABLE } from "./shared";
import type { ChatToolContext } from "./tool";

const MAX_PRICES = 8;
export const UNWRITTEN_PRICE =
  "Only a price the investor wrote in this conversation can be used. Ask for it.";
const OUTSIDE_PRICE = "A price is for a ticker that is not part of this operation.";
export const OPTION_PRICE_NEEDED =
  "The underlying's price was typed, but an option leg has no volatility to estimate it from: " +
  "ask the investor for the option's price.";

// "135.000" is how pt-BR writes a hundred and thirty-five thousand, and reading it as 135 would
// price an index option a thousand times off; "38,000" is refused the same way.
const THOUSANDS_LIKE = /^[1-9]\d{0,2}(\.\d{3}|,000)$/;

const price = z
  .string()
  .regex(/^\d{1,6}([.,]\d{1,4})?$/)
  .refine((value) => /[1-9]/.test(value) && !THOUSANDS_LIKE.test(value))
  .transform((value) => decimalStringSchema.parse(new Decimal(value.replace(",", ".")).toFixed()))
  .describe("Plain decimal with no thousands separator, e.g. 135000 or 38.20");

export const pricesSchema = z
  .array(z.strictObject({ ticker: tickerSchema, price }))
  .max(MAX_PRICES)
  .refine((prices) => new Set(prices.map((entry) => entry.ticker)).size === prices.length)
  .optional();

export interface ToolPrice {
  ticker: Ticker;
  price: DecimalString;
}

export const OTHER_PRICES_NEEDED =
  "Only part of this operation's prices was typed: ask the investor for the others, " +
  "the underlying's included.";

// The error to answer with, or null when every price is the investor's own and belongs here.
export function refusedPrices(
  context: ChatToolContext,
  prices: readonly ToolPrice[],
  tickers: readonly Ticker[],
): string | null {
  if (prices.some((entry) => !context.wroteFigure(entry.price))) return UNWRITTEN_PRICE;
  return prices.some((entry) => !tickers.includes(entry.ticker)) ? OUTSIDE_PRICE : null;
}

export function readingError(status: OperationReadingFailure): string {
  switch (status) {
    case "unavailable":
      return UNAVAILABLE;
    case "no_market_price":
      return NO_MARKET_PRICE;
    case "option_price_needed":
      return OPTION_PRICE_NEEDED;
    case "other_prices_needed":
      return OTHER_PRICES_NEEDED;
  }
}

export function assumedPricesOf(prices: readonly ReadPrice[]): ChatAssumedPrice[] {
  return prices.flatMap(({ ticker, price: value, origin, close }) =>
    origin !== "close" && value ? [{ ticker, price: value, origin, close }] : [],
  );
}

export function sessionsOf(prices: readonly ReadPrice[]): ChatReadSession[] {
  return prices.flatMap(({ ticker, close }) => (close ? [{ ticker, session: close.session }] : []));
}

export function priceListFacts(underlying: Ticker, prices: readonly ReadPrice[]): AnalysisFacts[] {
  return prices.map(({ ticker, price: value, origin, close }) => ({
    ticker,
    price: value && priceText(underlying, value),
    origin,
    lastClose: close && priceText(underlying, close.price),
    lastCloseSession: close && formatSessionDate(close.session),
  }));
}

export function optionSeriesFacts(
  underlying: Ticker,
  legs: readonly ResolvedLeg[],
  prices: readonly ReadPrice[],
): AnalysisFacts[] {
  const byTicker = new Map(legs.map((leg) => [leg.ticker, leg]));
  return [...byTicker.values()].flatMap(({ ticker, strike, expiry }) => {
    const session = prices.find((entry) => entry.ticker === ticker)?.close?.session;
    return strike && expiry
      ? [
          {
            ticker,
            strike: priceText(underlying, strike),
            expiry: formatSessionDate(expiry),
            session: session ? formatSessionDate(session) : null,
          },
        ]
      : [];
  });
}

export const UNDERLYING_PRICE_MISSING = "underlying_price_missing";
const VOLATILITY_NOTES: ReadonlySet<string> = new Set([
  "iv_not_converged",
  "below_intrinsic",
  "iv_from_average_price",
]);

// With an option's price of now and a spot of the last close, what compares the two is left out
// (docs/adr/0097 section 5).
export function operationPricingFacts(
  { pricing, comparable }: OperationReading,
  maxPayoffPoints?: number,
): AnalysisFacts {
  const facts = pricingFacts(pricing, maxPayoffPoints);
  if (comparable) return facts;
  return {
    ...facts,
    greeks: null,
    legs: (facts.legs as AnalysisFacts[]).map((leg) => ({
      ...leg,
      greeks: null,
      impliedVolatility: null,
      fairValue: null,
    })),
    notes: [
      ...(facts.notes as string[]).filter((code) => !VOLATILITY_NOTES.has(code)),
      UNDERLYING_PRICE_MISSING,
    ],
  };
}

export function probabilityFact({ pricing, comparable }: OperationReading): string | null {
  const probability = pricing.probabilityOfProfit?.probability;
  return comparable && probability ? formatProbabilityOfProfit(probability) : null;
}
