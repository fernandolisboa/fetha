import { z } from "zod";
import {
  tickerSchema,
  type AnalysisFacts,
  type RelativeStrengthReading,
  type Ticker,
} from "@fetha/contracts";
import type { RelativeStrengthGroup } from "@fetha/engine";

import { formatSessionDate } from "@/lib/format/date-time";
import { isMarketIndex } from "@/modules/market-data";
import {
  hasEnoughHistory,
  loadRelativeStrength,
  recordSentences,
  signedReturnText,
  standingOf,
  standingSentences,
  t,
} from "@/modules/relative-strength";

import { assetCandle, defineTool, failed, marketFacts, UNKNOWN_TICKER } from "./shared";

export const NO_INDEX_STRENGTH = "Fetha compares stocks with each other, not market indexes.";

const LISTED = 10;

function listed(rows: RelativeStrengthReading["ranked"]) {
  return rows.map(({ ticker, momentum }) => ({ ticker, return: signedReturnText(momentum) }));
}

function recordFacts(group: RelativeStrengthGroup | null) {
  return [...recordSentences(group), t.record.measured];
}

// The panel's own sentences (docs/adr/0103), dated: facts are replayed to later questions.
function strengthFacts(reading: RelativeStrengthReading, ticker: Ticker): AnalysisFacts {
  const standing = standingOf(reading, ticker);
  const facts = {
    rankingSession: formatSessionDate(reading.session),
    standing: standingSentences(standing),
    record: recordFacts(standing.kind === "ranked" ? standing.group : null),
  };
  if (!hasEnoughHistory(reading) || reading.from === null || reading.to === null) return facts;
  return {
    ...facts,
    returnsFrom: formatSessionDate(reading.from),
    returnsTo: formatSessionDate(reading.to),
    tenStrongest: listed(reading.ranked.slice(0, LISTED)),
    tenWeakestWorstFirst: listed(reading.ranked.slice(-LISTED).reverse()),
  };
}

export const readRelativeStrengthTool = defineTool({
  name: "read_relative_strength",
  description:
    "Relative strength of one stock: how much its price rose or fell over twelve months without " +
    "the latest one, its place among the most traded companies of B3, the ten strongest and the " +
    "ten weakest of them, and what the technique has shown. Use it for whether a stock is strong, " +
    "whether it did better than others or which stocks are the strongest. It is not the RSI. Not " +
    "for option tickers, currency pairs or market indexes.",
  schema: z.strictObject({ ticker: tickerSchema }),
  async execute({ db }, { ticker }) {
    const candle = await assetCandle(db, ticker);
    if (!candle) return failed(UNKNOWN_TICKER);
    if (isMarketIndex(ticker)) return failed(NO_INDEX_STRENGTH);
    const reading = await loadRelativeStrength(db);
    const session = reading?.session ?? candle.session;
    return marketFacts(ticker, [{ ticker, session }], {
      ticker,
      ...(reading
        ? strengthFacts(reading, ticker)
        : { ranking: t.noRanking, record: recordFacts(null) }),
    });
  },
});
