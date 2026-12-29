import { tickerPrefixQuerySchema } from "@fetha/contracts";
import { z } from "zod";

import { getDb } from "@/db/client";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  type CurrentUser,
} from "@/modules/auth";
import { searchInstruments, type InstrumentSearchResult } from "@/modules/market-data";

const MAX_SEARCH_RESULTS = 20;
const SEARCH_RATE_LIMIT = { windowSeconds: 10, max: 30 };

const searchInputSchema = z.strictObject({ query: tickerPrefixQuerySchema });

export type SearchInstrumentsResult =
  { status: "ok"; results: InstrumentSearchResult[] } | { status: "error"; error: "rate_limited" };

// Requires a user, not because the search result is user-scoped (it is
// reference data, ADR-0017), but so the combobox behind it cannot be used
// as an anonymous query endpoint against the instrument registry.
export async function searchInstrumentsForUser(
  user: CurrentUser,
  input: { query: string },
): Promise<SearchInstrumentsResult> {
  const parsed = searchInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "ok", results: [] };
  }
  try {
    await enforceAccountRateLimit(getDb(), user.email, "watchlist/search", SEARCH_RATE_LIMIT);
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) {
      return { status: "error", error: "rate_limited" };
    }
    throw error;
  }
  const results = await searchInstruments(getDb(), parsed.data.query, MAX_SEARCH_RESULTS);
  return { status: "ok", results };
}
