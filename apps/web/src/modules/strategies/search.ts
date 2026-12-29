import { z } from "zod";

import { getDb } from "@/db/client";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  type CurrentUser,
} from "@/modules/auth";

import { StrategiesRepository, type StrategySearchResult } from "./strategies-repository";

const MAX_SEARCH_RESULTS = 8;
const SEARCH_RATE_LIMIT = { windowSeconds: 10, max: 30 };

const searchInputSchema = z.strictObject({ query: z.string().trim().min(1).max(100) });

export type SearchStrategiesResult =
  { status: "ok"; results: StrategySearchResult[] } | { status: "error"; error: "rate_limited" };

export async function searchStrategiesForUser(
  user: CurrentUser,
  input: { query: string },
): Promise<SearchStrategiesResult> {
  const parsed = searchInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "ok", results: [] };
  }
  try {
    await enforceAccountRateLimit(getDb(), user.email, "strategies/search", SEARCH_RATE_LIMIT);
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) {
      return { status: "error", error: "rate_limited" };
    }
    throw error;
  }
  const repository = new StrategiesRepository(getDb(), user);
  const results = await repository.searchMine(parsed.data.query, MAX_SEARCH_RESULTS);
  return { status: "ok", results };
}
