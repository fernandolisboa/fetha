import { z } from "zod";
import { tickerSchema } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import {
  exchangeRatePairCode,
  exchangeRateSeries,
  isExchangeRatePair,
  isMarketIndex,
  loadExpectedRange,
  loadAssetSessionsAhead,
  readExpectedExchangeRate,
} from "@/modules/market-data";

import { expectedRangeFacts } from "./expected-range-facts";
import { NO_EXCHANGE_RATE } from "./read-exchange-rate";
import { assetCandle, defineTool, failed, marketFacts, UNKNOWN_TICKER } from "./shared";

export const NO_INDEX_RANGE =
  "Fetha computes the expected range on assets, the dollar and the euro, not on market indexes.";

export const readExpectedRangeTool = defineTool({
  name: "read_expected_range",
  description:
    "How far the price of one asset, or the PTAX of the dollar (ticker USDBRL) or of the euro " +
    "(EURBRL), usually goes in the next 5, 10 and 20 sessions or rates, from how much it has " +
    "been moving: two ranges in reais for each, how often prices stayed inside them in the past " +
    "and, for an asset, how much movement its options expect. It gives how far, never which way. " +
    "Use it for questions about how far a price may go, how much it may swing or what the risk " +
    "of the next weeks is. Not for option tickers or market indexes.",
  schema: z.strictObject({ ticker: tickerSchema }),
  async execute({ db, now }, { ticker }) {
    if (isExchangeRatePair(ticker)) {
      const series = await exchangeRateSeries(db, ticker);
      const latest = series.at(-1);
      if (!latest) return failed(NO_EXCHANGE_RATE);
      const range = await readExpectedExchangeRate(series, now);
      const pair = exchangeRatePairCode(ticker);
      return marketFacts(ticker, [{ ticker, session: latest.date }], {
        pair,
        rateDate: formatSessionDate(latest.date),
        ...expectedRangeFacts(range, { source: "exchange_rate", name: pair, ahead: [] }),
      });
    }

    const candle = await assetCandle(db, ticker);
    if (!candle) return failed(UNKNOWN_TICKER);
    if (isMarketIndex(ticker)) return failed(NO_INDEX_RANGE);
    const range = await loadExpectedRange(db, ticker, now);
    const session = range?.session ?? candle.session;
    const { ahead, stoppedSince } = await loadAssetSessionsAhead(db, range?.session ?? null, now);
    return marketFacts(ticker, [{ ticker, session }], {
      ticker,
      session: formatSessionDate(session),
      ...expectedRangeFacts(range, { source: "asset", name: ticker, ahead, stoppedSince }),
    });
  },
});
