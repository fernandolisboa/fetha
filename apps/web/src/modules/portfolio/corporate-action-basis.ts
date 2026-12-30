import Decimal from "decimal.js";
import {
  decimalStringSchema,
  quantitySchema,
  type Instant,
  type SessionDate,
} from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { isAtOrBefore } from "@/lib/instant";

import { holdingKey, type LedgerFill } from "./bookkeeping";

const NORMALIZED_PRICE_SCALE = 8;

// Mirrors packages/engine/src/internal/split-factor.ts's `splitFactorProduct` and
// `rebaseQuantity` by value: the engine's interface is frozen (ADR-0013) and does not export
// them, so the portfolio edge keeps its own copy rather than reaching into engine internals
// (CLAUDE.md "never depend on engine internals from outside the package").
export type BasisFactor = { value: Decimal; relativeError: Decimal };

export type BasisFactorResult =
  ({ ok: true } & BasisFactor) | { ok: false; reason: "non_positive_factor" };

// Stored factors carry 8 decimals, so each is up to half a unit of the 8th off (#505).
const FACTOR_ROUNDING = new Decimal("0.000000005");
// Half the smallest fraction one factor of denominator 100 or less can leave. Compounded factors
// or long-decimal ratios can leave a smaller one, which is then read as whole.
const MAX_SNAP = new Decimal("0.005");

export function splitFactorProduct(
  factors: readonly CorporateActionFactor[],
  openedAt: SessionDate,
  through: SessionDate,
): BasisFactorResult {
  let acc = new Decimal(1);
  let relativeError = new Decimal(0);
  for (const f of factors) {
    if (f.exDate <= openedAt || f.exDate > through) continue;
    const factor = new Decimal(f.factor);
    if (!factor.gt(0)) {
      return { ok: false, reason: "non_positive_factor" };
    }
    acc = acc.mul(factor);
    relativeError = relativeError.add(FACTOR_ROUNDING.div(factor));
  }
  return { ok: true, value: acc, relativeError };
}

// Forward is quantity ÷ factor and price × factor (ADR-0014 Q51); backward is its inverse,
// by its own multiplication and division because `1 ÷ F` does not terminate for 3, 6, 7 or 9.
// A result within the factors' rounding of a whole number is read as it: that moves the count by
// at most min(q' × r, 0.005), always to one some ratio inside the stored rounding gives. The price
// then comes from the two counts, multiplying before dividing, so the cost is unchanged.
export function rebaseByFactor(
  quantity: Decimal.Value,
  factor: BasisFactor,
  direction: "forward" | "backward",
): { quantity: Decimal; price: (recorded: Decimal.Value) => Decimal } {
  const nominal = new Decimal(quantity);
  const forward = direction === "forward";
  const rebased = forward ? nominal.div(factor.value) : nominal.mul(factor.value);
  const whole = rebased.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const tolerance = Decimal.min(rebased.abs().mul(factor.relativeError), MAX_SNAP);
  if (whole.isZero() || whole.eq(rebased) || whole.sub(rebased).abs().gt(tolerance)) {
    return {
      quantity: rebased,
      price: (recorded) =>
        forward ? new Decimal(recorded).mul(factor.value) : new Decimal(recorded).div(factor.value),
    };
  }
  return { quantity: whole, price: (recorded) => new Decimal(recorded).mul(nominal).div(whole) };
}

export function hasExDateBetween(
  factors: readonly Pick<CorporateActionFactor, "exDate">[],
  openedAt: SessionDate,
  through: SessionDate,
): boolean {
  return factors.some(({ exDate }) => exDate > openedAt && exDate <= through);
}

export interface NormalizeFillsResult<T extends LedgerFill> {
  fills: T[];
  // True when at least one fill's rebase was refused: a non-positive factor, or a rebased
  // quantity that is not a whole, in-bounds share count. Every fill of the group is then returned
  // unchanged, never partially or silently rounded, and the caller surfaces this so the user
  // knows the position may not reflect the corporate action.
  skipped: boolean;
}

// `null` when the rebased quantity is not a whole share count or falls outside `Quantity`'s
// bounds (`packages/contracts`).
function rebaseFill<T extends LedgerFill>(
  fill: T,
  factor: BasisFactor,
  direction: "forward" | "backward",
): T | null {
  if (factor.value.eq(1)) return fill;
  const rebased = rebaseByFactor(fill.quantity, factor, direction);
  if (!rebased.quantity.isInteger()) return null;
  const quantity = rebased.quantity.toNumber();
  if (!quantitySchema.safeParse(quantity).success) return null;
  return {
    ...fill,
    quantity,
    price: decimalStringSchema.parse(rebased.price(fill.price).toFixed(NORMALIZED_PRICE_SCALE)),
  };
}

// Recorded quantities compare only between fills with the same ex-dates behind them, so this
// proves a flat position without trusting any factor's value.
export function netsToZeroOnEachBasis(
  fills: readonly LedgerFill[],
  openedAt: SessionDate,
  factors: readonly CorporateActionFactor[],
): boolean {
  const net = new Map<string, number>();
  for (const fill of fills) {
    const epoch = factors.filter((f) => f.exDate > openedAt && f.exDate <= fill.session).length;
    const key = `${holdingKey(fill.ticker, fill.expiry)}|${String(epoch)}`;
    const signed = fill.side === "buy" ? fill.quantity : -fill.quantity;
    net.set(key, (net.get(key) ?? 0) + signed);
  }
  return [...net.values()].every((quantity) => quantity === 0);
}

// #271: "each fill is recorded as the broker showed it on its own date." A fill dated after an
// ex-date later than `openedAt` is already on the post-split basis; converting it back by the
// inverse of the engine's own factor puts every fill of the group on one nominal basis before
// netting, so the engine's own forward rebase at mark time reproduces the real, current quantity.
// A non-positive factor, or a rebase that does not land on a whole, in-bounds share count for any
// one fill, refuses the whole group (every fill returned unchanged), never partially applied.
export function normalizeFillsForOperationBasis<T extends LedgerFill>(
  fills: readonly T[],
  openedAt: SessionDate,
  factors: readonly CorporateActionFactor[],
): NormalizeFillsResult<T> {
  if (factors.length === 0) {
    return { fills: [...fills], skipped: false };
  }

  const normalized: T[] = [];
  for (const fill of fills) {
    const factorResult = splitFactorProduct(factors, openedAt, fill.session);
    if (!factorResult.ok) {
      return { fills: [...fills], skipped: true };
    }
    const rebased = rebaseFill(fill, factorResult, "backward");
    if (!rebased) {
      return { fills: [...fills], skipped: true };
    }
    normalized.push(rebased);
  }
  return { fills: normalized, skipped: false };
}

export interface NormalizeFillsForwardResult<T extends LedgerFill> {
  fills: T[];
  // The `holdingKey` of every (ticker, expiry) group whose rebase was refused, unchanged and
  // surfaced the same way `NormalizeFillsResult.skipped` is for an operation.
  skippedHoldingKeys: ReadonlySet<string>;
}

// #271 review round 1 item 3: a bare holding (ADR-0021 item 5's `Position[]`) has no operation
// for the engine to forward-rebase at mark time — `markToMarket` takes `Position.quantity` and
// `averageCost` as given. Each fill is normalized forward, straight to `asOf`, rather than
// backward to the group's own earliest session: quantity ÷ factor, price × factor, factor over
// `(fill.session, asOf]` — the same per-fill rebase `normalizeFillsForOperationBasis` uses, the
// opposite direction, and a shared target instead of a shared origin.
export function normalizeFillsForHoldingsBasis<T extends LedgerFill>(
  fills: readonly T[],
  asOf: SessionDate,
  underlyingOf: (fill: T) => string | null,
  corporateActionsByUnderlying: ReadonlyMap<string, readonly CorporateActionFactor[]>,
): NormalizeFillsForwardResult<T> {
  const groups = new Map<string, T[]>();
  for (const fill of fills) {
    const key = holdingKey(fill.ticker, fill.expiry);
    const group = groups.get(key);
    if (group) {
      group.push(fill);
    } else {
      groups.set(key, [fill]);
    }
  }

  const normalized: T[] = [];
  const skippedHoldingKeys = new Set<string>();
  for (const [key, group] of groups) {
    const [first] = group;
    const underlying = first ? underlyingOf(first) : null;
    const factors = underlying ? (corporateActionsByUnderlying.get(underlying) ?? []) : [];
    if (factors.length === 0) {
      normalized.push(...group);
      continue;
    }
    // Review round 2 item 4: an option holding never rebases forward past its own expiry, the
    // same cap the engine itself applies (ADR-0014 Q51 windows an option leg at `openedAt` through
    // its own expiry, never beyond); a stock holding (no expiry) has no such cap.
    const through = first?.expiry && first.expiry < asOf ? first.expiry : asOf;
    const rebasedGroup: T[] = [];
    let skipped = false;
    for (const fill of group) {
      const factorResult = splitFactorProduct(factors, fill.session, through);
      const rebased = factorResult.ok ? rebaseFill(fill, factorResult, "forward") : null;
      if (!rebased) {
        skipped = true;
        break;
      }
      rebasedGroup.push(rebased);
    }
    if (skipped) {
      skippedHoldingKeys.add(key);
      normalized.push(...group);
    } else {
      normalized.push(...rebasedGroup);
    }
  }
  return { fills: normalized, skippedHoldingKeys };
}

// docs/adr/0092 "Point in time": a past mark reads only the factors the market knew at that
// instant. "Now" reads every factor (ADR-0021 #271 addendum); a session's close does not.
export function factorsVisibleAt(
  corporateActionsByUnderlying: ReadonlyMap<string, readonly CorporateActionFactor[]>,
  at: Instant,
): Map<string, CorporateActionFactor[]> {
  return new Map(
    [...corporateActionsByUnderlying].map(([underlying, factors]) => [
      underlying,
      factors.filter((factor) => isAtOrBefore(factor.asOf, at)),
    ]),
  );
}
