"use server";

import { tickerSchema } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { postgresErrorOf } from "@/db/pg-error";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";
import { isMarketIndex } from "@/modules/market-data";
import { getMyRiskContext } from "@/modules/portfolio";

import {
  ASSET_OPERATIONS_BUDGET_MS,
  findAssetOperations,
  type AssetOperationsOutcome,
} from "./asset-operations";

const ASSET_OPERATIONS_RATE_LIMIT = { windowSeconds: 60, max: 6 };

export type FindAssetOperationsActionResult =
  AssetOperationsOutcome | { status: "error"; error: "invalid" | "rate_limited" | "unavailable" };

export async function findAssetOperationsAction(
  ticker: unknown,
): Promise<FindAssetOperationsActionResult> {
  const user = await withAuthenticatedAction(() => requireUser());
  const deadlineAt = Date.now() + ASSET_OPERATIONS_BUDGET_MS;
  const parsed = tickerSchema.safeParse(ticker);
  if (!parsed.success || isMarketIndex(parsed.data)) return { status: "error", error: "invalid" };
  try {
    await enforceAccountRateLimit(
      getDb(),
      user.email,
      "radar/asset-operations",
      ASSET_OPERATIONS_RATE_LIMIT,
    );
    const context = await withAuthenticatedAction(() => getMyRiskContext());
    return await findAssetOperations(getDb(), parsed.data, {
      ...context,
      now: new Date(),
      deadlineAt,
    });
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) {
      return { status: "error", error: "rate_limited" };
    }
    if (postgresErrorOf(error)) {
      return { status: "error", error: "unavailable" };
    }
    throw error;
  }
}
