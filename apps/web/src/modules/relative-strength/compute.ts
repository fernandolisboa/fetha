import { instantSchema } from "@fetha/contracts";
import { engine, engineErrorCodes, relativeStrengthThresholds } from "@fetha/engine";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";
import {
  buildRelativeStrengthView,
  mostTradedStocks,
  tradingSessionForDate,
} from "@/modules/market-data";

import { RELATIVE_STRENGTH_COMPANIES } from "./record";
import { replaceRanking, storedRankingSize } from "./repository";

export const relativeStrengthErrors = [
  ...engineErrorCodes,
  "missing_session",
  "empty_universe",
  "unexpected",
] as const;
export type RelativeStrengthError = (typeof relativeStrengthErrors)[number];

export interface RelativeStrengthOutcome {
  session: string;
  // Only `ok` writes. `kept`: this session is already stored with enough stocks ranked. `deadline`: no time left to start.
  // `superseded`: a newer session is stored.
  status: "ok" | "kept" | "deadline" | "superseded" | "failed";
  compared: number;
  ranked: number;
  error: RelativeStrengthError | null;
}

export interface RelativeStrengthComputeInput {
  session: string;
  deadlineAt?: number;
  now?: () => number;
}

function outcome(
  session: string,
  fields: Partial<RelativeStrengthOutcome>,
): RelativeStrengthOutcome {
  return { session, status: "ok", compared: 0, ranked: 0, error: null, ...fields };
}

// The nightly ranking step (docs/adr/0103): the most traded companies ranked at `session`'s
// close, replacing the stored ranking, or leaving it untouched when anything fails.
export async function computeRelativeStrength(
  db: Database,
  input: RelativeStrengthComputeInput,
): Promise<RelativeStrengthOutcome> {
  const { session } = input;
  const now = input.now ?? Date.now;
  if (input.deadlineAt !== undefined && now() >= input.deadlineAt) {
    return outcome(session, { status: "deadline" });
  }

  try {
    const stored = await storedRankingSize(db);
    if (stored && stored.session > session) return outcome(session, { status: "superseded" });
    if (stored?.session === session && stored.ranked >= relativeStrengthThresholds.minimumRanked) {
      return outcome(session, { status: "kept" });
    }

    const trading = await tradingSessionForDate(db, session);
    if (!trading) return outcome(session, { status: "failed", error: "missing_session" });
    const tickers = await mostTradedStocks(db, session, RELATIVE_STRENGTH_COMPANIES);
    if (tickers.length === 0) {
      console.error("relative strength found no stock to compare");
      return outcome(session, { status: "failed", error: "empty_universe" });
    }

    const view = await buildRelativeStrengthView(db, tickers, session);
    const result = await engine.relativeStrength({
      view,
      tickers,
      at: instantSchema.parse(trading.close),
    });
    if (!result.ok) {
      console.error("relative strength refused by the engine", result.error);
      return outcome(session, { status: "failed", error: result.error.code });
    }

    const written = await replaceRanking(db, {
      session,
      reading: result.value,
      engineVersion: result.value.provenance.engineVersion,
    });
    if (written === "superseded") return outcome(session, { status: "superseded" });
    return outcome(session, { compared: tickers.length, ranked: result.value.ranked.length });
  } catch (error) {
    console.error("relative strength failed", safeDbErrorMessage(error));
    return outcome(session, { status: "failed", error: "unexpected" });
  }
}
