import { Decimal } from "decimal.js";
import { z } from "zod";
import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { latestSessionOnOrBefore, optionChainForUnderlying } from "@/modules/market-data";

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

const MAX_SERIES = 40;
const MAX_EXPIRIES = 24;

export const listOptionsTool = defineTool({
  name: "list_options",
  description:
    "Option series listed on one underlying: the available expiries and the traded series " +
    `whose strikes are nearest the spot price, at most ${String(MAX_SERIES)}, with strike, ` +
    "expiry, last closing price, its session and number of trades. Filter by right (call, put " +
    "or both) and by one expiry (YYYY-MM-DD, or null for any). Prices are closing prices, not " +
    "live quotes. Use it to find tickers before read_option or price_structure.",
  schema: z.strictObject({
    underlying: tickerSchema,
    right: z.enum(["call", "put", "both"]),
    expiry: z.iso.date().nullable(),
  }),
  async execute({ db, now }, { underlying, right, expiry }) {
    const candle = await assetCandle(db, underlying);
    if (!candle) return failed(UNKNOWN_TICKER);
    const session = await latestSessionOnOrBefore(db, now);
    if (!session) return failed(UNAVAILABLE);
    const chain = await optionChainForUnderlying(db, underlying, session.date, now);

    const spot = new Decimal(candle.close);
    const nearest = chain
      .flatMap((series) =>
        series.lastPrice &&
        (right === "both" || series.right === right) &&
        (expiry === null || series.expiry === expiry)
          ? [{ series, lastPrice: series.lastPrice, strike: new Decimal(series.strike) }]
          : [],
      )
      .sort(
        (a, b) =>
          a.strike.minus(spot).abs().comparedTo(b.strike.minus(spot).abs()) ||
          a.series.expiry.localeCompare(b.series.expiry),
      )
      .slice(0, MAX_SERIES)
      .sort(
        (a, b) =>
          a.series.expiry.localeCompare(b.series.expiry) ||
          a.strike.comparedTo(b.strike) ||
          a.series.right.localeCompare(b.series.right),
      );
    const date = (value: string) => formatSessionDate(sessionDateSchema.parse(value));
    const price = (value: string) => priceText(underlying, decimalStringSchema.parse(value));

    const sessions = [
      { ticker: underlying, session: candle.session },
      ...nearest.map(({ series, lastPrice }) => ({
        ticker: series.ticker,
        session: sessionDateSchema.parse(lastPrice.session),
      })),
    ];

    return marketFacts(underlying, sessions, {
      underlying,
      spot: {
        session: formatSessionDate(candle.session),
        price: priceText(underlying, candle.close),
      },
      priceNote: "Preços do último fechamento com negócio; não são cotação ao vivo.",
      contractSize: String(CONTRACT_SIZE),
      expiries: [...new Set(chain.map((series) => series.expiry))]
        .sort()
        .slice(0, MAX_EXPIRIES)
        .map(date),
      series: nearest.map(({ series, lastPrice }) => ({
        ticker: series.ticker,
        right: series.right,
        strike: price(series.strike),
        expiry: date(series.expiry),
        lastPrice: price(lastPrice.value),
        session: date(lastPrice.session),
        trades: `${String(lastPrice.trades)} negócios`,
        ...(series.lastPriceStrike === null
          ? {}
          : { tradedAtStrike: price(series.lastPriceStrike) }),
      })),
    });
  },
});
