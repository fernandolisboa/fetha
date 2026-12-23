import { z } from "zod";
import { tickerSchema } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { chartReadingFacts, loadChartOutcomes, loadChartReadings } from "@/modules/chart-readings";
import { isMarketIndex } from "@/modules/market-data";

import {
  assetCandle,
  defineTool,
  failed,
  marketFacts,
  UNAVAILABLE,
  UNKNOWN_TICKER,
} from "./shared";

export const NO_INDEX_READINGS = "Fetha reads chart figures on assets only, not on market indexes.";

export const readChartReadingsTool = defineTool({
  name: "read_chart_readings",
  description:
    "What Fetha's fixed rules read on the chart of one asset at its last close (supports and " +
    "resistances, breakout of the 20-session range, Fibonacci retracement, head and shoulders, " +
    "double top or bottom), whether each is holding, and how often each kind was followed by the " +
    "move chart readers expect compared with an ordinary session. Use it for questions about the " +
    "chart, its figures or whether such a reading works. Not for option tickers or market indexes.",
  schema: z.strictObject({ ticker: tickerSchema }),
  async execute({ db, now }, { ticker }) {
    const candle = await assetCandle(db, ticker);
    if (!candle) return failed(UNKNOWN_TICKER);
    if (isMarketIndex(ticker)) return failed(NO_INDEX_READINGS);
    const readings = await loadChartReadings(db, ticker, now);
    if (!readings) return failed(UNAVAILABLE);
    const outcomes = await loadChartOutcomes(db);
    const session = readings.session ?? candle.session;
    return marketFacts(ticker, [{ ticker, session }], {
      ticker,
      session: formatSessionDate(session),
      ...chartReadingFacts(readings, outcomes),
    });
  },
});
