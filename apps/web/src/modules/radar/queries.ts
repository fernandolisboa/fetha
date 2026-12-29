import { cache } from "react";
import { sessionDateSchema } from "@fetha/contracts";

import { getDb, type Database } from "@/db/client";
import { forCurrentUser } from "@/modules/auth";
import { countSessionsClosedAfter, latestSessionOnOrBefore } from "@/modules/market-data";
import { archiveAfterMinutes, getPreferences, type SuggestionArchive } from "@/modules/preferences";
import { WatchlistRepository } from "@/modules/watchlist";

import { suggestionCalibration, type SuggestionCalibration } from "./calibration";
import { latestRadar, newestReadSession, radarStatusSource } from "./radar-repository";
import { radarStatus, type RadarStatus } from "./radar-status";
import { radarView, type RadarView } from "./radar-view";
import { SuggestionSightingsRepository } from "./suggestion-sightings-repository";
import { suggestionView, type SuggestionView } from "./suggestion-view";
import { suggestionValidity } from "./suggestion-validity";
import { todaySuggestions, type TodaySuggestionsResult } from "./today-suggestions";
import { findSuggestion, latestSuggestions, scoredSuggestions } from "./suggestions-repository";

// The latest radar for the signed-in user: the shared readings and matches, plus whether each
// matched underlying is already on this user's watchlist.
export const getRadar = cache(async (): Promise<RadarView | null> => {
  const db = getDb();
  const [radar, watchlist] = await Promise.all([
    latestRadar(db),
    forCurrentUser(db, WatchlistRepository).then((repository) => repository.list()),
  ]);
  if (!radar) return null;
  return radarView(radar, new Set(watchlist.map((item) => item.ticker)));
});

export class SuggestionNotFoundError extends Error {
  constructor() {
    super("Suggestion not found");
    this.name = "SuggestionNotFoundError";
  }
}

// Suggestions are shared reference data (docs/adr/0067): any signed-in user reads any of them.
export const getSuggestion = cache(async (id: string): Promise<SuggestionView> => {
  const db = getDb();
  const [stored, newest] = await Promise.all([findSuggestion(db, id), newestReadSession(db)]);
  const view = stored ? suggestionView(stored, suggestionValidity(stored.session, newest)) : null;
  if (!view) throw new SuggestionNotFoundError();
  return view;
});

// docs/adr/0073: the nightly runs read a close overnight, the last attempt at 09:00 UTC the next
// morning, so a close is overdue only once it has gone unread for longer than that.
const OVERDUE_AFTER_CLOSE_MS = 18 * 60 * 60 * 1000;

function overdueAfter(db: Database, session: string): Promise<number> {
  return countSessionsClosedAfter(db, session, new Date(Date.now() - OVERDUE_AFTER_CLOSE_MS));
}

export interface RadarStanding {
  overdueSessions: number;
  status: RadarStatus;
}

// Where the radar stands (docs/adr/0108): the overdue closes, and what to say when there is no
// suggestion to show. The panel and the radar tab both read it, so they cannot disagree.
export const getRadarStanding = cache(async (): Promise<RadarStanding> => {
  const db = getDb();
  const source = await radarStatusSource(db);
  const readSession = source.read?.session;
  const [overdueSessions, overdueAfterSeeded] = await Promise.all([
    readSession ? overdueAfter(db, readSession) : 0,
    source.newestSeeded ? overdueAfter(db, source.newestSeeded) : 0,
  ]);
  const close =
    source.read || source.newestSeeded ? undefined : await latestSessionOnOrBefore(db, new Date());
  const newestClose = close ? sessionDateSchema.parse(close.date) : null;
  const status = radarStatus({ ...source, newestClose, overdueSessions, overdueAfterSeeded });
  return { overdueSessions, status };
});

// Today's suggestions (docs/adr/0073): the radar's newest read session, however old, with how
// many later closes the radar is overdue on.
export const getTodaySuggestions = cache(async (): Promise<TodaySuggestionsResult> => {
  const db = getDb();
  const stored = await latestSuggestions(db);
  const [first] = stored;
  const current = { archived: false } as const;
  const open =
    first &&
    todaySuggestions(
      first.session,
      await overdueAfter(db, first.session),
      stored.flatMap((row) => suggestionView(row, current) ?? []),
    );
  return open ?? { kind: "none", status: (await getRadarStanding()).status };
});

export type MyTodaySuggestions =
  | Exclude<TodaySuggestionsResult, { kind: "open" }>
  | (Extract<TodaySuggestionsResult, { kind: "open" }> & {
      archivedSeen: SuggestionView[];
      archive: SuggestionArchive;
    });

// Today's suggestions as the signed-in user's panel shows them (docs/adr/0074): the open ones
// they already saw longer ago than their chosen delay move to `archivedSeen`.
export const getMyTodaySuggestions = cache(async (): Promise<MyTodaySuggestions> => {
  const today = await getTodaySuggestions();
  if (today.kind !== "open") return today;
  const [{ suggestionArchive }, sightings] = await Promise.all([
    getPreferences(),
    forCurrentUser(getDb(), SuggestionSightingsRepository),
  ]);
  const { shown, archivedSeen } = await sightings.splitSeen(
    today.suggestions,
    archiveAfterMinutes(suggestionArchive),
    new Date(),
  );
  return { ...today, suggestions: shown, archivedSeen, archive: suggestionArchive };
});

// Shared reference data like the suggestions themselves: the same calibration for every user.
export const getSuggestionCalibration = cache(async (): Promise<SuggestionCalibration> =>
  suggestionCalibration(await scoredSuggestions(getDb())),
);
