import { revalidatePath } from "next/cache";

import { getDb } from "@/db/client";
import { AccountRateLimitExceededError, enforceAccountRateLimit } from "@/modules/auth";

import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";

// Not a "use server" module: every export of one is a callable endpoint.

const IMPORT_RATE_LIMIT = { windowSeconds: 60, max: 10 };
const WRITE_RATE_LIMIT = { windowSeconds: 60, max: 60 };

export async function withinRateLimit(
  email: string,
  path: "portfolio/import" | "portfolio/write",
): Promise<boolean> {
  try {
    await enforceAccountRateLimit(
      getDb(),
      email,
      path,
      path === "portfolio/import" ? IMPORT_RATE_LIMIT : WRITE_RATE_LIMIT,
    );
    return true;
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) {
      return false;
    }
    throw error;
  }
}

export function revalidatePortfolio() {
  revalidatePath("/carteira");
}

// The portfolio an action writes to, resolved through the session user only (docs/adr/0085
// "Every derived path takes a resolved portfolio"): another user's id, a made-up one or an
// archived paper portfolio resolves to nothing and the action answers not found.
export async function myWritablePortfolio(
  user: { id: string },
  portfolioId: string,
): Promise<PortfolioRef | null> {
  return new PortfoliosRepository(getDb(), user).resolveWritable(portfolioId);
}
