import { cache } from "react";
import { sessionDateSchema, type SessionDate, type Ticker } from "@fetha/contracts";
import type { ChartReadingKind, ChartReadings } from "@fetha/engine";

import { getDb } from "@/db/client";
import { forCurrentUser } from "@/modules/auth";
import { isMarketIndex } from "@/modules/market-data";
import { WatchlistRepository } from "@/modules/watchlist";

import { latestOutcomes, newestChartSession, readingsAt } from "./chart-readings-repository";
import { trackRecordOf, verdictOf, type TrackRecordVerdict } from "./track-record";

export interface ChartNotice {
  ticker: Ticker;
  kind: ChartReadingKind;
  isNew: boolean;
  reading: ChartReadings;
  verdict: TrackRecordVerdict | null;
}

export interface ChartNotices {
  session: SessionDate | null;
  notices: ChartNotice[];
  read: number;
  unread: number;
}

// What holds on the user's watchlist at the newest session read, newly started first. Only that
// session's readings count, so one that stops holding is gone at the next close, and a ticker
// whose newest candle is older gives none. A row seeded before the user started watching its
// ticker exists because of someone else, so it does not count: the ticker is unread.
export const getMyChartNotices = cache(async (): Promise<ChartNotices> => {
  const db = getDb();
  const watchlist = await forCurrentUser(db, WatchlistRepository);
  const items = await watchlist.list();
  const newest = items.length > 0 ? await newestChartSession(db) : null;
  if (!newest) return { session: null, notices: [], read: 0, unread: 0 };
  const session = sessionDateSchema.parse(newest);
  const addedAt = new Map(
    items.filter((item) => !isMarketIndex(item.ticker)).map((item) => [item.ticker, item.addedAt]),
  );
  const rows = await readingsAt(db, session, [...addedAt.keys()]);
  const readings = rows.flatMap(({ reading, seededAt }) => {
    const added = addedAt.get(reading.ticker);
    return added && added <= seededAt ? [reading] : [];
  });
  const stored = await latestOutcomes(db);
  const notices = readings
    .filter((reading) => reading.session === session)
    .flatMap((reading) =>
      reading.holding.map((kind) => ({
        ticker: reading.ticker,
        kind,
        isNew: reading.started.includes(kind),
        reading,
        verdict: stored ? verdictOf(trackRecordOf(stored.outcomes, kind)) : null,
      })),
    );
  return {
    session,
    notices: [...notices.filter((n) => n.isNew), ...notices.filter((n) => !n.isNew)],
    read: readings.length,
    unread: addedAt.size - readings.length,
  };
});
