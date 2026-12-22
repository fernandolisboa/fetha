import { sessionDateSchema, tickerSchema } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { latestCandle, optionSeriesDetail } from "@/modules/market-data";

import type { ChatSubjectData } from "./chat-service";
import type { ChatSubject } from "./types";

// Null when Fetha does not know the object: an asset (or index) with no candle, or an option
// series that was never listed.
export async function readChatSubject(
  db: Database,
  subject: ChatSubject,
  now: Date,
): Promise<ChatSubjectData | null> {
  const ticker = tickerSchema.parse(subject.ticker);
  const underlying =
    subject.kind === "asset"
      ? ticker
      : (await optionSeriesDetail(db, ticker, todaySaoPauloDate(now), 1))?.underlying;
  if (underlying === undefined) return null;
  const candle = await latestCandle(db, underlying);
  if (subject.kind === "asset" && !candle) return null;
  return {
    subject: { kind: subject.kind, ticker, underlying },
    newestClose: candle ? sessionDateSchema.parse(candle.session) : null,
  };
}
