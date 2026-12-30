import Decimal from "decimal.js";
import {
  decimalStringSchema,
  quantitySchema,
  type DecimalString,
  type Instant,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import { isAtOrBefore } from "@/lib/instant";

import {
  applyFill,
  chronological,
  holdingKey,
  holdingsFromFills,
  holdingsOf,
  openRunningHolding,
  type Holding,
  type LedgerFill,
  type RunningHolding,
} from "./bookkeeping";
import type { CashEntryKind } from "./schema";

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

export interface Fraction {
  ticker: Ticker;
  exDate: SessionDate;
  fraction: DecimalString;
}

export interface RolledHoldings {
  holdings: Holding[];
  // The `holdingKey` of each (ticker, expiry) group with an event that cannot be applied: a
  // non-positive factor, or a count outside `Quantity`. Such a group is netted as recorded.
  refused: ReadonlySet<string>;
  // What long stock holdings left behind, one per event: B3 auctions it and pays cash.
  fractions: Fraction[];
}

const FRACTION_SCALE = 4;

// A count left unsnapped that the stored factor's rounding could still make whole, at a size past
// MAX_SNAP: flooring it could lose a real share, so the event is refused.
function mayBeWhole(quantity: Decimal, { relativeError }: BasisFactor): boolean {
  if (quantity.isInteger()) return false;
  const distance = quantity.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).sub(quantity).abs();
  return distance.lte(quantity.abs().mul(relativeError));
}

interface Rolled {
  state: RunningHolding;
  fractions: Fraction[];
}

function applyExDate(
  { state, fractions }: Rolled,
  exDate: SessionDate,
  factors: readonly CorporateActionFactor[],
): boolean {
  if (state.quantity === 0) return true;
  const factor = splitFactorProduct(factors, state.first.session, exDate);
  if (!factor.ok) return false;
  const rebased = rebaseByFactor(state.quantity, factor, "forward");
  if (mayBeWhole(rebased.quantity, factor)) return false;
  // Whole shares are delivered; the rest leaves the holding (#564).
  const whole = rebased.quantity.trunc();
  if (!whole.isZero() && !quantitySchema.safeParse(whole.abs().toNumber()).success) return false;
  const rest = rebased.quantity.abs().sub(whole.abs());
  if (state.first.assetClass === "stock" && state.quantity > 0 && rest.gte(MAX_SNAP)) {
    fractions.push({
      ticker: state.first.ticker,
      exDate,
      fraction: decimalStringSchema.parse(rest.toDecimalPlaces(FRACTION_SCALE).toString()),
    });
  }
  state.quantity = whole.toNumber();
  state.averageCost = whole.isZero() ? new Decimal(0) : rebased.price(state.averageCost);
  return true;
}

// `null` when one of the holding's events cannot be applied.
function rollHolding(
  fills: readonly LedgerFill[],
  through: SessionDate,
  factors: readonly CorporateActionFactor[],
): Rolled | null {
  const [first] = fills;
  if (!first) return null;
  // An option takes no event after its own expiry (ADR-0014 Q51).
  const cap = first.expiry && first.expiry < through ? first.expiry : through;
  const events = factors.filter(({ exDate }) => exDate > first.session && exDate <= cap);
  const exDates = [...new Set(events.map(({ exDate }) => exDate))].sort();
  const rolled: Rolled = { state: openRunningHolding(first), fractions: [] };
  let next = 0;
  const applyThrough = (session: SessionDate): boolean => {
    for (let exDate = exDates[next]; exDate && exDate <= session; exDate = exDates[next]) {
      const onThatDate = events.filter((factor) => factor.exDate === exDate);
      if (!applyExDate(rolled, exDate, onThatDate)) return false;
      next += 1;
    }
    return true;
  };
  for (const fill of fills) {
    if (!applyThrough(fill.session)) return null;
    applyFill(rolled.state, fill);
  }
  return applyThrough(cap) ? rolled : null;
}

// ADR-0021 (#564): a split or bonus applies to what is held at the end of the last "com" session,
// not to each purchase, so the fills are netted up to each ex-date and the total is rebased.
export function rollHoldings<T extends LedgerFill>(
  fills: readonly T[],
  through: SessionDate,
  factorsOf: (fill: T) => readonly CorporateActionFactor[],
): RolledHoldings {
  const groups = new Map<string, T[]>();
  for (const fill of [...fills].sort(chronological)) {
    const key = holdingKey(fill.ticker, fill.expiry);
    const group = groups.get(key);
    if (group) group.push(fill);
    else groups.set(key, [fill]);
  }
  const running: RunningHolding[] = [];
  const asRecorded: LedgerFill[] = [];
  const refused = new Set<string>();
  const fractions: Fraction[] = [];
  for (const [key, group] of groups) {
    const [first] = group;
    if (!first) continue;
    const rolled = rollHolding(group, through, factorsOf(first));
    if (rolled) {
      running.push(rolled.state);
      fractions.push(...rolled.fractions);
    } else {
      refused.add(key);
      asRecorded.push(...group);
    }
  }
  const holdings = [...holdingsOf(running), ...holdingsFromFills(asRecorded)].sort((a, b) =>
    holdingKey(a.ticker, a.expiry).localeCompare(holdingKey(b.ticker, b.expiry)),
  );
  return { holdings, refused, fractions };
}

type Traded = Pick<LedgerFill, "assetClass" | "ticker" | "expiry">;

export function underlyingBySeries(
  series: ReadonlyMap<string, { underlying: Ticker }>,
): (fill: Traded) => Ticker | null {
  return (fill) =>
    fill.assetClass === "stock"
      ? fill.ticker
      : (series.get(holdingKey(fill.ticker, fill.expiry))?.underlying ?? null);
}

export function factorsByFill(
  underlyingOf: (fill: Traded) => Ticker | null,
  factors: ReadonlyMap<string, readonly CorporateActionFactor[]>,
): (fill: Traded) => readonly CorporateActionFactor[] {
  return (fill) => {
    const underlying = underlyingOf(fill);
    return underlying ? (factors.get(underlying) ?? []) : [];
  };
}

// Each auction credit pays the oldest fraction of its ticker that was already ex by then. The
// amount is never estimated: an unpaid fraction is only named.
export function unpaidFractions(
  fractions: readonly Fraction[],
  credits: readonly { ticker: Ticker; kind: CashEntryKind; creditedOn: SessionDate }[],
): Fraction[] {
  const unpaid = [...fractions].sort(
    (a, b) => a.exDate.localeCompare(b.exDate) || a.ticker.localeCompare(b.ticker),
  );
  const auctions = credits
    .filter((credit) => credit.kind === "fraction")
    .sort((a, b) => a.creditedOn.localeCompare(b.creditedOn));
  for (const auction of auctions) {
    const paid = unpaid.findIndex(
      (owed) => owed.ticker === auction.ticker && owed.exDate <= auction.creditedOn,
    );
    if (paid !== -1) unpaid.splice(paid, 1);
  }
  return unpaid;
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
