import { z } from "zod";
import { quantitySchema, tickerSchema, type ContemplatedLeg } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { formatPercent } from "@/lib/format/percent";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { pricingFacts } from "@/modules/decisions";
import { optionSeriesDetail, optionSeriesHistory } from "@/modules/market-data";

import { priceLegs } from "./price-legs";
import {
  assetCandle,
  CONTRACT_SIZE,
  defineTool,
  failed,
  marketFacts,
  priceText,
  UNKNOWN_TICKER,
} from "./shared";

const RECENT_SESSIONS = 20;
const PAYOFF_POINTS = 9;
const NO_VALUATION =
  "esta série não tem preço de mercado, então não dá para calcular perda, ganho nem gregas";

export const readOptionTool = defineTool({
  name: "read_option",
  description:
    "One option series by its ticker: underlying, right, strike, expiry, last trade, up to " +
    `${String(RECENT_SESSIONS)} recent sessions with closing price, underlying close and ` +
    "implied volatility, and, while not expired, the valuation of buying one contract of " +
    `${String(CONTRACT_SIZE)} at the latest close: theoretical price, greeks, max loss, ` +
    "break-even and payoff. Prices are closes, not live quotes.",
  schema: z.strictObject({ ticker: tickerSchema }),
  async execute({ db, now }, { ticker }) {
    const series = await optionSeriesDetail(db, ticker, todaySaoPauloDate(now), RECENT_SESSIONS);
    if (!series) return failed(UNKNOWN_TICKER);
    const { underlying } = series;
    const leg: ContemplatedLeg = {
      role: series.right,
      side: "buy",
      ticker,
      quantity: quantitySchema.parse(CONTRACT_SIZE),
    };
    const [history, pricing] = await Promise.all([
      optionSeriesHistory(db, series, RECENT_SESSIONS),
      series.expired ? null : priceLegs(underlying, [leg]),
    ]);
    const historyBySession = new Map(history.map((point) => [point.session, point]));

    const unpriced = pricing?.notes.some((note) => note.code === "no_market_price") ?? false;
    const valuation = unpriced ? null : pricing;
    const priced =
      series.prices.find((price) => price.close !== null || price.average !== null) ??
      series.lastTrade;
    // Without a valuation the only underlying prices in the facts are the history's own.
    const underlyingSession = valuation
      ? (await assetCandle(db, underlying))?.session
      : history
          .flatMap((point) =>
            point.underlyingClose && series.prices.some((price) => price.session === point.session)
              ? [point.session]
              : [],
          )
          .sort()
          .at(-1);
    const sessions = [
      ...(priced ? [{ ticker, session: priced.session }] : []),
      ...(underlyingSession ? [{ ticker: underlying, session: underlyingSession }] : []),
    ];

    return marketFacts(ticker, sessions, {
      ticker,
      underlying,
      right: series.right,
      style: series.style,
      strike: priceText(underlying, series.strike),
      expiry: formatSessionDate(series.expiry),
      expired: series.expired ? "sim" : "não",
      contractSize: String(CONTRACT_SIZE),
      lastTrade: series.lastTrade && {
        session: formatSessionDate(series.lastTrade.session),
        price: priceText(underlying, series.lastTrade.close),
      },
      recentSessions: series.prices.map((price) => {
        const point = historyBySession.get(price.session);
        return {
          session: formatSessionDate(price.session),
          close: price.close && priceText(underlying, price.close),
          average: price.average && priceText(underlying, price.average),
          trades: `${String(price.trades)} negócios`,
          underlyingClose: point?.underlyingClose
            ? priceText(underlying, point.underlyingClose)
            : null,
          impliedVolatility: point?.impliedVolatility
            ? formatPercent(point.impliedVolatility)
            : null,
        };
      }),
      buyOneContract: valuation && pricingFacts(valuation, PAYOFF_POINTS),
      ...(unpriced ? { valuationNote: NO_VALUATION } : {}),
    });
  },
});
