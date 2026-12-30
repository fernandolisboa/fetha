import { and, eq } from "drizzle-orm";

import type { Transaction } from "@/db/client";

import { portfolios } from "./schema";

// Serialises imports and fill deletions of one portfolio. `no key update` leaves the inserts that
// only reference the portfolio row free to run.
export async function lockPortfolio(
  tx: Transaction,
  userId: string,
  portfolioId: string,
): Promise<void> {
  await tx
    .select({ id: portfolios.id })
    .from(portfolios)
    .where(and(eq(portfolios.id, portfolioId), eq(portfolios.userId, userId)))
    .for("no key update");
}
