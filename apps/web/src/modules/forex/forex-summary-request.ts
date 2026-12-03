import { z } from "zod";

import { getDb } from "@/db/client";
import { readBetterAuthSecret } from "@/lib/secret-box";
import type { CurrentUser } from "@/modules/auth";

import { computeForexSummary, type ComputeForexSummaryResult } from "./compute-forex-summary";
import { engineErrorCopy } from "./engine-error-copy";
import {
  enforceForexSummaryRateLimit,
  ForexSummaryRateLimitExceededError,
} from "./enforce-forex-summary-rate-limit";
import { forexPairSchema } from "./forex-types";
import { ForexRepository } from "./forex-repository";
import { forexCatalogIds } from "./strategy-catalog";
import { t } from "./strings";

export const forexSummaryRequestSchema = z.strictObject({
  strategyId: z.enum(forexCatalogIds),
  pair: forexPairSchema,
});

export type ForexSummaryHttpResponse = { httpStatus: number; body: Record<string, unknown> };

type ComputedErrorStatus = Exclude<ComputeForexSummaryResult["status"], "ok">;

const COMPUTED_HTTP_STATUS: Record<ComputedErrorStatus, number> = {
  unknown_strategy: 400,
  not_ready: 409,
  spread_missing: 409,
  history_incomplete: 422,
  engine_error: 422,
};

function computedErrorCopy(
  result: Exclude<ComputeForexSummaryResult, { status: "ok" }>,
): string | undefined {
  switch (result.status) {
    case "unknown_strategy":
      return undefined;
    case "not_ready":
      return t.summaries.notReady;
    case "spread_missing":
      return t.summaries.spreadMissing;
    case "history_incomplete":
      return t.summaries.historyIncomplete;
    case "engine_error":
      // docs/adr/0090 section 11: "No engine message to the client" — only the mapped copy,
      // never `run.error.message`, reaches this response.
      return engineErrorCopy(result.code, result.path);
  }
}

// docs/adr/0090 sections 5 and 11: the Route Handler's own parsing, the pair-in-list and rate
// limit checks, and the mapping from `computeForexSummary`'s result to a response, kept out of
// `app/api/forex/summaries/route.ts` so it stays thin (authentication and the body's byte cap)
// and this stays unit-testable on its own. The checks run in the order the ADR lists them:
// malformed JSON and the schema are refused before any database read; the pair is checked
// against the user's own list before the rate limit is charged, so a malformed or out-of-list
// request never spends a slot of the limit that bounds the engine work below it.
export async function handleForexSummaryRequest(
  user: CurrentUser,
  rawBody: unknown,
  now: Date,
): Promise<ForexSummaryHttpResponse> {
  const parsed = forexSummaryRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return { httpStatus: 400, body: { status: "invalid_body" } };
  }
  const { strategyId, pair } = parsed.data;

  const db = getDb();
  const repository = new ForexRepository(db, user);
  const settings = await repository.settings(readBetterAuthSecret());
  if (!settings.pairs.includes(pair)) {
    return { httpStatus: 400, body: { status: "pair_not_in_list" } };
  }

  try {
    await enforceForexSummaryRateLimit(db, user, now);
  } catch (error) {
    if (error instanceof ForexSummaryRateLimitExceededError) {
      return { httpStatus: 429, body: { status: "rate_limited" } };
    }
    throw error;
  }

  const result = await computeForexSummary(user, strategyId, pair, now);
  if (result.status === "ok") {
    const { summary, recomputed } = result;
    return {
      httpStatus: 200,
      body: {
        status: "ok",
        recomputed,
        strategyId: summary.strategyId,
        pair: summary.pair,
        source: summary.source,
        engineVersion: summary.engineVersion,
        computedAt: summary.computedAt.toISOString(),
        summary: summary.summary,
      },
    };
  }

  return {
    httpStatus: COMPUTED_HTTP_STATUS[result.status],
    body: { status: result.status, message: computedErrorCopy(result) },
  };
}
