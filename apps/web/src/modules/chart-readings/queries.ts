import { cache } from "react";
import { sessionDateSchema, type SessionDate, type Ticker } from "@fetha/contracts";
import type { ChartReadingKind, ChartReadings } from "@fetha/engine";

import { getDb } from "@/db/client";
import { forCurrentUser } from "@/modules/auth";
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
}

// What holds on the user's watchlist at the newest session read, newly started first. Only that
// session's readings count, so one that stops holding is gone at the next close, and a ticker
// whose newest candle is older gives none.
export const getMyChartNotices = cache(async (): Promise<ChartNotices> => {
  const db = getDb();
  const watchlist = await forCurrentUser(db, WatchlistRepository);
  const items = await watchlist.list();
  const newest = items.length > 0 ? await newestChartSession(db) : null;
  if (!newest) return { session: null, notices: [] };
  const session = sessionDateSchema.parse(newest);
  const readings = await readingsAt(
    db,
    session,
    items.map((item) => item.ticker),
  );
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
  };
});
