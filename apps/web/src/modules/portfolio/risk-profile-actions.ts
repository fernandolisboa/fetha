"use server";

import { revalidatePath } from "next/cache";
import { riskProfileSchema } from "@fetha/contracts";

import { getDb } from "@/db/client";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  forCurrentUser,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";

import { RiskProfileRepository } from "./risk-profile-repository";

export type RiskProfileActionResult =
  { status: "ok" } | { status: "error"; error: "invalid" | "rate_limited" };

const DECLARE_RATE_LIMIT = { windowSeconds: 60, max: 20 };

export async function declareRiskProfileAction(input: unknown): Promise<RiskProfileActionResult> {
  const parsed = riskProfileSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid" };
  }

  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    try {
      await enforceAccountRateLimit(
        getDb(),
        user.email,
        "portfolio/risk-profile",
        DECLARE_RATE_LIMIT,
      );
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return { status: "error", error: "rate_limited" };
      }
      throw error;
    }

    const repository = await forCurrentUser(getDb(), RiskProfileRepository);
    await repository.declare(parsed.data);

    revalidatePath("/", "layout");
    return { status: "ok" };
  });
}
