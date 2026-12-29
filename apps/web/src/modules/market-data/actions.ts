"use server";

import { requireUser, withAuthenticatedAction } from "@/modules/auth";

import { searchOptionSeriesForUser, type SearchOptionSeriesResult } from "./option-series-search";

export async function searchOptionSeriesAction(input: {
  query: string;
  session?: string;
}): Promise<SearchOptionSeriesResult> {
  const user = await withAuthenticatedAction(() => requireUser());
  return searchOptionSeriesForUser(user, input);
}
