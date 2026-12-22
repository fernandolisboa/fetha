import { Decimal } from "decimal.js";
import { z } from "zod";
import { tickerSchema, type DecimalString, type SessionDate } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import { sampleEvenly } from "@/lib/sample-evenly";
import { loadCandleSeries } from "@/modules/market-data";

import {
  assetCandle,
  changeText,
  defineTool,
  failed,
  marketFacts,
  priceText,
  UNAVAILABLE,
  UNKNOWN_TICKER,
} from "./shared";

const MAX_POINTS = 40;

export const readPriceHistoryTool = defineTool({
  name: "read_price_history",
  description:
    "Daily closes of one asset or index over the last 20, 60, 120 or 250 sessions, adjusted for " +
    `corporate actions: at most ${String(MAX_POINTS)} sampled points, first and last close, ` +
    "highest and lowest close with dates, and the change over the window. Use it for how the " +
    "price moved over time. Sampled points skip sessions; the highest and lowest do not.",
  schema: z.strictObject({ ticker: tickerSchema, sessions: z.enum(["20", "60", "120", "250"]) }),
  async execute({ db, now }, { ticker, sessions }) {
    if (!(await assetCandle(db, ticker))) return failed(UNKNOWN_TICKER);
    const series = await loadCandleSeries(db, ticker, "adjusted", now);
    if (!series.ok) return failed(UNAVAILABLE);
    const window = series.value.candles.slice(-Number(sessions));
    const first = window[0];
    const last = window.at(-1);
    if (!first || !last) return failed(UNAVAILABLE);

    const extreme = (beats: (a: Decimal, b: string) => boolean) =>
      window.reduce((best, candle) =>
        beats(new Decimal(candle.close), best.close) ? candle : best,
      );
    const point = (candle: { session: SessionDate; close: DecimalString }) => ({
      session: formatSessionDate(candle.session),
      close: priceText(ticker, candle.close),
    });

    return marketFacts(ticker, [{ ticker, session: last.session }], {
      ticker,
      requestedWindow: `${sessions} pregões`,
      sessionsInWindow: `${String(window.length)} pregões`,
      first: point(first),
      last: point(last),
      highest: point(extreme((a, b) => a.greaterThan(b))),
      lowest: point(extreme((a, b) => a.lessThan(b))),
      change: changeText(first.close, last.close),
      sampledCloses: sampleEvenly(window, MAX_POINTS).map(point),
    });
  },
});
