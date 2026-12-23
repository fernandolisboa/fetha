import { createHash } from "node:crypto";

import { sessionDateSchema, tickerSchema, type Ticker } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { latestCandle, latestIngestedSession, optionSeriesDetail } from "@/modules/market-data";
import { getMyHeldOperation, getMyOperation } from "@/modules/portfolio";
import { getSuggestion } from "@/modules/radar";

import type { ChatSubjectData } from "./chat-service";
import { isOperationNotFound } from "./tools/operation-subject";
import { resolveLegs } from "./tools/resolve-legs";
import type { ChatSubject } from "./types";

type StoredSubject = Extract<ChatSubject, { id: string }>;

interface Found {
  underlying: string;
  // What the tools read about an operation; null for an asset or an option.
  operation: { legs: readonly StateLeg[]; recipeId: string | null } | null;
}

interface StateLeg {
  role: string;
  side: string;
  ticker: string;
  quantity: number;
  entryPrice?: string;
}

const market = (underlying: string): Found => ({ underlying, operation: null });
const operationOn = (
  underlying: string,
  legs: readonly StateLeg[],
  recipeId: string | null = null,
): Found => ({ underlying, operation: { legs, recipeId } });

async function storedOperation({ kind, id }: StoredSubject): Promise<Found | null> {
  if (id.includes("\u0000")) return null;
  try {
    switch (kind) {
      case "held_operation": {
        const held = await getMyHeldOperation(id);
        return operationOn(held.underlying, held.legs);
      }
      case "contemplated_operation": {
        const saved = await getMyOperation(id);
        return operationOn(saved.underlying, saved.legs);
      }
      case "suggestion": {
        const suggestion = await getSuggestion(id);
        return operationOn(
          suggestion.underlying,
          suggestion.pricing.legs.map((valuation) => valuation.leg),
        );
      }
    }
  } catch (error) {
    if (isOperationNotFound(error)) return null;
    throw error;
  }
}

async function find(
  db: Database,
  subject: ChatSubject,
  ticker: Ticker,
  now: Date,
): Promise<Found | null> {
  switch (subject.kind) {
    case "asset":
      return (await latestCandle(db, ticker)) ? market(ticker) : null;
    case "option": {
      const series = await optionSeriesDetail(db, ticker, todaySaoPauloDate(now), 1);
      return series ? market(series.underlying) : null;
    }
    case "draft_operation": {
      const { legs, recipeId } = subject.draft;
      if (legs.length === 0 || !(await latestCandle(db, ticker))) return null;
      const listed = await resolveLegs(db, now, ticker, legs);
      return listed?.every((leg, index) => leg.role === legs[index]?.role)
        ? operationOn(ticker, legs, recipeId)
        : null;
    }
    case "held_operation":
    case "contemplated_operation":
    case "suggestion":
      return storedOperation(subject);
  }
}

// Independent of the order the legs come in.
function stateOf({ legs, recipeId }: NonNullable<Found["operation"]>): string {
  const rows = legs
    .map(({ role, side, ticker, quantity, entryPrice }) =>
      JSON.stringify([role, side, ticker, quantity, entryPrice ?? null]),
    )
    .sort();
  return createHash("sha256")
    .update(JSON.stringify([rows, recipeId]))
    .digest("hex");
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
  const found = await find(db, subject, ticker.data, now);
  const parsed = tickerSchema.safeParse(found?.underlying);
  if (!found || !parsed.success) return null;
  const underlying = parsed.data;
  // The market's, not the subject's: what a later question compares its replayed facts with.
  const newest = await latestIngestedSession(db);
  return {
    subject: normalized(subject, underlying),
    facts: {
      kind: subject.kind,
      ticker: subject.kind === "asset" || subject.kind === "option" ? ticker.data : null,
      underlying,
    },
    state: found.operation && stateOf(found.operation),
    newestClose: newest === null ? null : sessionDateSchema.parse(newest),
  };
}
