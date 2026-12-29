"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { tickerSchema } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { forCurrentUser, requireUser, withAuthenticatedAction } from "@/modules/auth";
import { latestCandle } from "@/modules/market-data";

import { searchInstrumentsForUser, type SearchInstrumentsResult } from "./search";
import { WatchlistRepository } from "./watchlist-repository";

export type WatchlistActionResult =
  { status: "ok" } | { status: "error"; error: "invalid" | "cap" };

const tickerInputSchema = z.strictObject({ ticker: tickerSchema });

const WATCHLIST_CAP = 100;

async function withRepository<T>(run: (repository: WatchlistRepository) => Promise<T>): Promise<T> {
  return withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), WatchlistRepository);
    return run(repository);
  });
}

export async function addToWatchlistAction(input: {
  ticker: string;
}): Promise<WatchlistActionResult> {
  const parsed = tickerInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid" };
  }

  return withRepository(async (repository) => {
    const existing = await latestCandle(getDb(), parsed.data.ticker);
    if (!existing) {
      return { status: "error", error: "invalid" };
    }
    const result = await repository.addWithCap(parsed.data.ticker, WATCHLIST_CAP);
    if (result.status === "cap") {
      return { status: "error", error: "cap" };
    }
    revalidatePath("/");
    return { status: "ok" };
  });
}

export async function removeFromWatchlistAction(input: {
  ticker: string;
}): Promise<WatchlistActionResult> {
  const parsed = tickerInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid" };
  }

  await withRepository((repository) => repository.remove(parsed.data.ticker));
  revalidatePath("/");
  return { status: "ok" };
}

export async function searchInstrumentsAction(input: {
  query: string;
}): Promise<SearchInstrumentsResult> {
  const user = await withAuthenticatedAction(() => requireUser());
  return searchInstrumentsForUser(user, input);
}
