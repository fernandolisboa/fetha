import { engine, type Leg, type Operation, type OperationPricing } from "@fetha/engine";
import type { Centavos, ContemplatedLeg, DecimalString, Instant, Ticker } from "@fetha/contracts";

import { getDb } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import {
  buildOperationMarketView,
  MarketViewTooLargeError,
  MarketViewUnavailableError,
} from "@/modules/market-data";

import { adjustedSinceOpening, entryPayoff, type EntryPayoff } from "./entry-payoff";
import type { HeldOperation } from "./held-operations";
import { readRiskInputs, type RiskInputs } from "./price-now";
import {
  legInputs,
  overlayTypedPrices,
  type ReadPrice,
  type TypedOverlay,
  type TypedPrice,
} from "./typed-prices";

export type { ReadPrice, TypedPrice } from "./typed-prices";

export interface OperationReading {
  pricing: OperationPricing;
  // The underlying first, then each distinct leg ticker.
  prices: ReadPrice[];
  // False when an option price was typed and the spot was not.
  comparable: boolean;
}

export type OperationReadingFailure =
  "unavailable" | "no_market_price" | "option_price_needed" | "other_prices_needed";

export type OperationReadingResult =
  { status: "ok"; reading: OperationReading } | { status: OperationReadingFailure };

export type HeldOperationReadingResult =
  | {
      status: "ok";
      reading: OperationReading;
      unrealizedPnl: Centavos | null;
      atEntry: EntryPayoff;
    }
  | { status: OperationReadingFailure };

type Overlay = Extract<TypedOverlay, { status: "ok" }>;

const SOLVE_NOTES: ReadonlySet<string> = new Set(["iv_not_converged", "below_intrinsic"]);

async function overlaidView(
  underlying: Ticker,
  at: Instant,
  legs: readonly Leg[],
  typed: readonly TypedPrice[],
) {
  const [first, ...rest] = legs;
  if (!first) return { status: "unavailable" } as const;
  try {
    const view = await buildOperationMarketView(getDb(), underlying, at);
    const overlay = await overlayTypedPrices(view, at, underlying, [first, ...rest], typed);
    return overlay.status === "ok" ? { ...overlay, plainView: view } : overlay;
  } catch (error) {
    if (error instanceof MarketViewUnavailableError || error instanceof MarketViewTooLargeError) {
      return { status: "unavailable" } as const;
    }
    throw error;
  }
}

async function priceOverlay(
  overlay: Overlay,
  at: Instant,
  legs: readonly Leg[],
  { riskProfile, openOperationCount }: RiskInputs,
): Promise<OperationReadingResult> {
  const priced = await engine.priceOperation({
    view: overlay.view,
    at,
    legs: legInputs(legs, overlay.volatilities),
    openOperationCount,
    ...(riskProfile ? { riskProfile } : {}),
  });
  if (!priced.ok) return { status: "unavailable" };
  if (priced.value.notes.some((note) => note.code === "no_market_price")) {
    return { status: "no_market_price" };
  }
  return {
    status: "ok",
    reading: {
      pricing: withGivenVolatility(priced.value, overlay.volatilities),
      prices: overlay.prices,
      comparable: overlay.comparable,
    },
  };
}

// An estimated premium was made from the volatility given, so solving it back would only add the
// solver's own error, or fail where the estimate is worth nothing.
function withGivenVolatility(
  pricing: OperationPricing,
  volatilities: ReadonlyMap<Ticker, DecimalString>,
): OperationPricing {
  if (volatilities.size === 0) return pricing;
  const legs = pricing.legs.map((valuation) => {
    const given =
      valuation.leg.role === "stock" ? undefined : volatilities.get(valuation.leg.ticker);
    return given
      ? {
          ...valuation,
          impliedVolatility: given,
          notes: valuation.notes.filter((note) => !SOLVE_NOTES.has(note.code)),
        }
      : valuation;
  });
  const remaining = new Set(legs.flatMap((leg) => leg.notes.map((note) => note.code)));
  return {
    ...pricing,
    legs,
    notes: pricing.notes.filter((note) => !SOLVE_NOTES.has(note.code) || remaining.has(note.code)),
  };
}

export async function readOperationNow(input: {
  underlying: Ticker;
  legs: ContemplatedLeg[];
  typed?: readonly TypedPrice[];
  excludeOperationId?: string;
  // Two readings that are subtracted must be of one instant.
  at?: Instant;
}): Promise<OperationReadingResult> {
  const risk = await readRiskInputs(input.excludeOperationId);
  const at = input.at ?? nowInstant();
  const overlay = await overlaidView(input.underlying, at, input.legs, input.typed ?? []);
  if (overlay.status !== "ok") return overlay;
  return priceOverlay(overlay, at, input.legs, risk);
}

export async function readHeldOperationNow(input: {
  operation: HeldOperation;
  typed?: readonly TypedPrice[];
  at?: Instant;
}): Promise<HeldOperationReadingResult> {
  const { operation: held } = input;
  const risk = await readRiskInputs(held.id);
  const at = input.at ?? nowInstant();
  const overlay = await overlaidView(held.underlying, at, held.legs, input.typed ?? []);
  if (overlay.status !== "ok") return overlay;

  const operation: Operation = {
    id: held.id,
    underlying: held.underlying,
    legs: held.legs,
    expiry: held.expiry,
    openedAt: held.basisAt,
    strategyVersionId: null,
    rolledFrom: null,
  };
  const today = todaySaoPauloDate(new Date(at));
  const marked = await engine.markToMarket({
    view: overlay.view,
    at,
    positions: [],
    operations: [operation],
    cash: 0 as Centavos,
    ...(risk.riskProfile ? { riskProfile: risk.riskProfile } : {}),
  });
  const valuation = marked.ok ? marked.value.operations[0] : undefined;

  // Held legs are on today's basis (ADR-0021, #564). One an event could not be applied to still
  // opens before its ex-date, and then `markToMarket`'s effective quantities are used
  // (ADR-0014 Q51).
  const effective = adjustedSinceOpening(overlay.plainView, operation, today)
    ? (valuation?.pricing.legs.map((leg) => leg.leg) ?? [])
    : operation.legs;
  if (effective.length === 0) return { status: "unavailable" };

  const priced = await priceOverlay(overlay, at, effective, risk);
  if (priced.status !== "ok") return priced;

  const marksMissing = valuation?.pricing.notes.some((note) => note.code === "no_market_price");
  return {
    status: "ok",
    reading: priced.reading,
    unrealizedPnl: valuation && !marksMissing ? valuation.unrealizedPnl : null,
    atEntry: await entryPayoff(overlay.view, at, operation, today, held.basisAt !== held.openedAt),
  };
}
