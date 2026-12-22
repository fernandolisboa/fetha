import { sessionDateSchema, tickerSchema, type Ticker } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { latestCandle, latestIngestedSession, optionSeriesDetail } from "@/modules/market-data";
import {
  ContemplatedOperationNotFoundError,
  getMyHeldOperation,
  getMyOperation,
  HeldOperationNotFoundError,
} from "@/modules/portfolio";
import { getSuggestion, SuggestionNotFoundError } from "@/modules/radar";

import type { ChatSubjectData } from "./chat-service";
import { resolveLegs } from "./tools/resolve-legs";
import type { ChatSubject } from "./types";

type StoredSubject = Extract<ChatSubject, { id: string }>;

const NOT_FOUND = [
  HeldOperationNotFoundError,
  ContemplatedOperationNotFoundError,
  SuggestionNotFoundError,
];

async function storedUnderlying({ kind, id }: StoredSubject): Promise<string | null> {
  if (id.includes("\u0000")) return null;
  try {
    switch (kind) {
      case "held_operation":
        return (await getMyHeldOperation(id)).underlying;
      case "contemplated_operation":
        return (await getMyOperation(id)).underlying;
      case "suggestion":
        return (await getSuggestion(id)).underlying;
    }
  } catch (error) {
    if (NOT_FOUND.some((missing) => error instanceof missing)) return null;
    throw error;
  }
}

async function underlyingOf(
  db: Database,
  subject: ChatSubject,
  ticker: Ticker,
  now: Date,
): Promise<string | null> {
  switch (subject.kind) {
    case "asset":
      return (await latestCandle(db, ticker)) ? ticker : null;
    case "option":
      return (await optionSeriesDetail(db, ticker, todaySaoPauloDate(now), 1))?.underlying ?? null;
    case "draft_operation": {
      const { legs } = subject.draft;
      if (legs.length === 0 || !(await latestCandle(db, ticker))) return null;
      const listed = await resolveLegs(db, now, ticker, legs);
      return listed?.every((leg, index) => leg.role === legs[index]?.role) ? ticker : null;
    }
    case "held_operation":
    case "contemplated_operation":
    case "suggestion":
      return storedUnderlying(subject);
  }
}

function normalized(subject: ChatSubject, underlying: Ticker): ChatSubject {
  return subject.kind === "option" ? subject : { ...subject, ticker: underlying };
}

// Null when Fetha does not know the object, or it is not the user's: an asset (or index) with no
// candle, a series never listed, an operation closed since, a draft leg that is not listed under
// its underlying. Operations are read through the modules that take the user from the session.
export async function readChatSubject(
  db: Database,
  subject: ChatSubject,
  now: Date,
): Promise<ChatSubjectData | null> {
  const ticker = tickerSchema.safeParse(subject.ticker);
  if (!ticker.success) return null;
  const found = tickerSchema.safeParse(await underlyingOf(db, subject, ticker.data, now));
  if (!found.success) return null;
  const underlying = found.data;
  // The market's, not the subject's: what a later question compares its replayed facts with.
  const newest = await latestIngestedSession(db);
  return {
    subject: normalized(subject, underlying),
    facts: {
      kind: subject.kind,
      ticker: subject.kind === "asset" || subject.kind === "option" ? ticker.data : null,
      underlying,
    },
    newestClose: newest === null ? null : sessionDateSchema.parse(newest),
  };
}
