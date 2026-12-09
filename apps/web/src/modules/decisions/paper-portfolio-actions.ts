"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDb } from "@/db/client";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";
import { deletePaperPortfolio } from "@/modules/portfolio";

import { AnalysesRepository } from "./analyses-repository";
import { DecisionsRepository } from "./decisions-repository";

const inputSchema = z.strictObject({ portfolioId: z.string().min(1).max(64) });

export type DeletePaperPortfolioActionResult =
  { status: "ok" } | { status: "error"; error: "invalid_input" | "not_found" | "rate_limited" };

const DELETE_RATE_LIMIT = { windowSeconds: 60, max: 10 };

// Deleting a paper portfolio (docs/adr/0085 "Rename, archive, delete") lives here, not in
// `portfolio`: the journal's decisions and analyses on its operations must go in the same
// transaction, and `portfolio` cannot import `decisions`. The page hands this action to the
// Carteira's portfolio switcher.
export async function deletePaperPortfolioAction(
  input: unknown,
): Promise<DeletePaperPortfolioActionResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid_input" };
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    const db = getDb();
    try {
      await enforceAccountRateLimit(db, user.email, "portfolio/delete", DELETE_RATE_LIMIT);
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return { status: "error" as const, error: "rate_limited" as const };
      }
      throw error;
    }
    const decisions = new DecisionsRepository(db, user);
    const analyses = new AnalysesRepository(db, user);
    const result = await deletePaperPortfolio(
      db,
      user,
      parsed.data.portfolioId,
      async (tx, ids) => {
        await decisions.discardForPaperOperations(ids, tx);
        await analyses.discardForPaperOperations(ids, tx);
      },
    );
    if (!result.ok) return { status: "error" as const, error: result.reason };
    revalidatePath("/carteira");
    revalidatePath("/diario");
    return { status: "ok" as const };
  });
}
