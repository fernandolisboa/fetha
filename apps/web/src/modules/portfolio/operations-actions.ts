"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { contemplatedLegSchema, tickerSchema, type ContemplatedLeg } from "@fetha/contracts";
import type { OperationPricing } from "@fetha/engine";

import { getDb } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  forCurrentUser,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";
import {
  corporateActionFactorsForUnderlying,
  countSessionsClosedAfter,
  isSpotComparable,
  latestCandle,
  latestSessionOnOrBefore,
  optionChainForUnderlying,
} from "@/modules/market-data";
import { getStructures } from "@/modules/strategies";

import type { BuilderChain } from "./builder/types";
import { priceOperationLegs } from "./engine-client";
import { idSchema } from "./id-schema";
import { OperationsRepository } from "./operations-repository";
import { priceOperationNow } from "./price-now";
import { countLiveOpenOperations } from "./portfolio-service";
import { realPortfolioFor } from "./portfolios-repository";
import { RiskProfileRepository } from "./risk-profile-repository";
import { validateLegsAgainstStructure } from "./validate-legs";

export type PriceOperationActionResult =
  | { status: "ok"; pricing: OperationPricing }
  | { status: "error"; error: "invalid" | "unpriceable" | "rate_limited" };

export type SaveOperationActionResult =
  | { status: "ok"; operationId: string; pricing: OperationPricing }
  | { status: "error"; error: "invalid" | "unpriceable" | "rate_limited" | "no_market_price" };

const MAX_LEGS = 8;

const priceInputSchema = z.strictObject({
  underlying: tickerSchema,
  legs: z.array(contemplatedLegSchema).min(1).max(MAX_LEGS),
});

const saveInputSchema = z.strictObject({
  structureId: z.string().min(1).max(200),
  underlying: tickerSchema,
  legs: z.array(contemplatedLegSchema).min(1).max(MAX_LEGS),
});

export type LoadChainActionResult =
  { status: "ok"; chain: BuilderChain } | { status: "error"; error: "rate_limited" };

const CHAIN_RATE_LIMIT = { windowSeconds: 10, max: 20 };
const PRICE_RATE_LIMIT = { windowSeconds: 10, max: 30 };
const SAVE_RATE_LIMIT = { windowSeconds: 60, max: 20 };
const HIDE_RATE_LIMIT = { windowSeconds: 60, max: 60 };

async function currentRiskProfile() {
  const repository = await forCurrentUser(getDb(), RiskProfileRepository);
  return repository.current();
}

async function currentSessionDate(): Promise<string | null> {
  const session = await latestSessionOnOrBefore(getDb(), new Date());
  return session?.date ?? null;
}

const EMPTY_CHAIN: BuilderChain = { series: [], spot: null };

// The picker compares this close with today's registry strikes. The engine rescales a close from
// before a corporate action when pricing (#285), the picker does not, so it is withheld.
async function pickerSpot(
  candle: { close: string; session: string },
  corporateActions: { exDate: string; factor: string }[],
  session: string,
  now: Date,
): Promise<BuilderChain["spot"]> {
  const comparable = isSpotComparable({
    spotSession: candle.session,
    through: session,
    sessionsSince: await countSessionsClosedAfter(getDb(), candle.session, now),
    corporateActions,
  });
  return comparable ? { value: candle.close, session: candle.session } : null;
}

export async function loadChainAction(underlying: string): Promise<LoadChainActionResult> {
  const parsed = tickerSchema.safeParse(underlying);
  if (!parsed.success) {
    return { status: "ok", chain: EMPTY_CHAIN };
  }
  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    try {
      await enforceAccountRateLimit(getDb(), user.email, "operations/chain", CHAIN_RATE_LIMIT);
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return { status: "error", error: "rate_limited" };
      }
      throw error;
    }

    const session = await currentSessionDate();
    if (!session) {
      return { status: "ok", chain: EMPTY_CHAIN };
    }
    const db = getDb();
    const now = new Date();
    const [series, candle, corporateActions] = await Promise.all([
      optionChainForUnderlying(db, parsed.data, session, now),
      latestCandle(db, parsed.data),
      corporateActionFactorsForUnderlying(db, parsed.data),
    ]);
    const spot = candle ? await pickerSpot(candle, corporateActions, session, now) : null;
    return { status: "ok", chain: { series, spot } };
  });
}

// structureId and the legs' role/side/expiry/strike-rank shape are
// resolved against the catalog before either action ever calls the engine:
// an unknown structure id or a leg set that does not
// match its template (a "collar" with the put strike above the call's, a
// bull spread priced as a bear spread) is rejected here, not surfaced as a
// raw foreign-key error or a silently mispriced structure.
async function resolveAndValidateLegs(
  underlying: string,
  structureId: string,
  legs: ContemplatedLeg[],
): Promise<{ ok: true } | { ok: false }> {
  const structures = await getStructures();
  const structure = structures.find((candidate) => candidate.id === structureId);
  if (!structure) {
    return { ok: false };
  }
  const session = await currentSessionDate();
  const chain = session
    ? await optionChainForUnderlying(getDb(), underlying, session, new Date())
    : [];
  const result = validateLegsAgainstStructure(structure, legs, chain);
  return result.ok ? { ok: true } : { ok: false };
}

export async function priceOperationAction(input: {
  underlying: string;
  legs: ContemplatedLeg[];
}): Promise<PriceOperationActionResult> {
  const parsed = priceInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid" };
  }

  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    try {
      await enforceAccountRateLimit(getDb(), user.email, "operations/price", PRICE_RATE_LIMIT);
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return { status: "error", error: "rate_limited" };
      }
      throw error;
    }

    const pricing = await priceOperationNow(parsed.data.underlying, parsed.data.legs);
    if (!pricing) {
      return { status: "error", error: "unpriceable" };
    }
    return { status: "ok", pricing };
  });
}

export async function saveOperationAction(input: {
  structureId: string;
  underlying: string;
  legs: ContemplatedLeg[];
}): Promise<SaveOperationActionResult> {
  const parsed = saveInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid" };
  }

  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    try {
      await enforceAccountRateLimit(getDb(), user.email, "operations/save", SAVE_RATE_LIMIT);
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return { status: "error", error: "rate_limited" };
      }
      throw error;
    }

    const validated = await resolveAndValidateLegs(
      parsed.data.underlying,
      parsed.data.structureId,
      parsed.data.legs,
    );
    if (!validated.ok) {
      return { status: "error", error: "invalid" };
    }

    const [riskProfile, openOperationCount] = await Promise.all([
      currentRiskProfile(),
      countLiveOpenOperations(getDb(), user, await realPortfolioFor(getDb(), user), nowInstant()),
    ]);
    const priced = await priceOperationLegs(
      parsed.data.underlying,
      parsed.data.legs,
      riskProfile,
      openOperationCount,
    );
    if (!priced.ok) {
      return { status: "error", error: "unpriceable" };
    }

    const pricing = priced.value;
    // The client already disables Save while `no_market_price` is present
    // (a net premium computed from a zero-premium leg is not one the user
    // ever saw), but the server re-prices independently right before
    // persisting; a client bypass or a stale UI must not slip an
    // unpriceable operation into the table.
    if (pricing.notes.some((note) => note.code === "no_market_price")) {
      return { status: "error", error: "no_market_price" };
    }

    const session = await latestSessionOnOrBefore(getDb(), new Date(pricing.at));
    if (!session) {
      return { status: "error", error: "unpriceable" };
    }

    const repository = await forCurrentUser(getDb(), OperationsRepository);
    const saved = await repository.save({
      structureId: parsed.data.structureId,
      underlying: parsed.data.underlying,
      legs: parsed.data.legs,
      session: session.date,
      netPremiumCentavos: pricing.netPremium,
      maxLossCentavos: pricing.maxLoss === "unbounded" ? null : pricing.maxLoss,
      maxGainCentavos: pricing.maxGain === "unbounded" ? null : pricing.maxGain,
      breachedLimits: pricing.limitBreaches.map((breach) => breach.limit),
    });

    revalidatePath("/carteira");
    return { status: "ok", operationId: saved.id, pricing };
  });
}

export type HideOperationActionResult =
  { status: "ok" } | { status: "error"; error: "invalid" | "not_found" | "rate_limited" };

const hideInputSchema = z.strictObject({ id: idSchema });

export async function hideOperationAction(input: unknown): Promise<HideOperationActionResult> {
  const parsed = hideInputSchema.safeParse(input);
  if (!parsed.success) {
    return { status: "error", error: "invalid" };
  }

  return withAuthenticatedAction(async () => {
    const user = await requireUser();
    try {
      await enforceAccountRateLimit(getDb(), user.email, "operations/hide", HIDE_RATE_LIMIT);
    } catch (error) {
      if (error instanceof AccountRateLimitExceededError) {
        return { status: "error", error: "rate_limited" };
      }
      throw error;
    }

    const repository = await forCurrentUser(getDb(), OperationsRepository);
    if (!(await repository.hide(parsed.data.id))) {
      return { status: "error", error: "not_found" };
    }
    revalidatePath("/carteira");
    return { status: "ok" };
  });
}
