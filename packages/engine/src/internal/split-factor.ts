import Decimal from "decimal.js";
import type { Instant, SessionDate } from "@fetha/contracts";
import type { CorporateActionFactor, EngineError } from "../api";
import { isAtOrBefore } from "./instant";

export type SplitFactor = { value: Decimal; relativeError: Decimal };

export type SplitFactorResult = ({ ok: true } & SplitFactor) | { ok: false; error: EngineError };

// Stored factors carry 8 decimals, so each is up to half a unit of the 8th off (#505).
const FACTOR_ROUNDING = new Decimal("0.000000005");
// Half the smallest fraction one factor of denominator 100 or less can leave. Compounded factors
// or long-decimal ratios can leave a smaller one, which is then read as whole.
const MAX_SNAP = new Decimal("0.005");

// The product of every split/reverse-split factor between an operation's own entry and a later
// session (exclusive of the entry, inclusive of `through`): the multiplier that turns the
// nominal share count and entry price recorded at entry into the effective count and price
// comparable with `through`'s own nominal candles (ADR-0013 "Candles and corporate actions";
// ADR-0014 Q51). Shared by evaluateStrategy (rebasing its own exit-rule comparisons),
// runBacktest (marks, fills and P&L on an open leg) and mark-to-market.ts / proposeSettlement
// (unrealized P&L) so none of them drift, per ADR-0013's #25 addendum. The caller is
// responsible for having already filtered `factors` down to what is visible at the instant in
// question — this function does not read `asOf`. A non-positive factor (a data-integrity issue
// in ingested corporate-action data, not a caller mistake) would silently zero or invert every
// price it touches, so it is rejected here once for every caller rather than
// validated twice.
export function splitFactorProduct(
  factors: readonly CorporateActionFactor[],
  openedAt: SessionDate,
  through: SessionDate,
): SplitFactorResult {
  let acc = new Decimal(1);
  let relativeError = new Decimal(0);
  for (const f of factors) {
    if (f.exDate <= openedAt || f.exDate > through) continue;
    const factor = new Decimal(f.factor);
    if (!factor.gt(0)) {
      return {
        ok: false,
        error: {
          code: "invalid_input",
          path: "corporateActions[].factor",
          message: "a corporate-action factor must be positive",
        },
      };
    }
    acc = acc.mul(factor);
    relativeError = relativeError.add(FACTOR_ROUNDING.div(factor));
  }
  return { ok: true, value: acc, relativeError };
}

export type RebasedQuantity = {
  quantity: Decimal;
  price: (recorded: Decimal.Value) => Decimal;
  cost: (recorded: Decimal.Value) => Decimal;
  gain: (recorded: Decimal.Value, current: Decimal.Value) => Decimal;
  amount: (atRecordedQuantity: Decimal.Value) => Decimal;
};

// Quantity divides by the factor. A result within the factors' rounding of a whole number is read
// as it: that moves the count by at most min(q' × r, 0.005), always to one some ratio inside the
// stored rounding gives. The price then comes from the two counts, multiplying before dividing,
// so price × quantity is exactly the recorded cost.
export function rebaseQuantity(quantity: Decimal.Value, splitFactor: SplitFactor): RebasedQuantity {
  const nominal = new Decimal(quantity);
  const rebased = nominal.div(splitFactor.value);
  const whole = rebased.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const tolerance = Decimal.min(rebased.abs().mul(splitFactor.relativeError), MAX_SNAP);
  if (whole.isZero() || whole.eq(rebased) || whole.sub(rebased).abs().gt(tolerance)) {
    const price = (recorded: Decimal.Value) => new Decimal(recorded).mul(splitFactor.value);
    return {
      quantity: rebased,
      price,
      cost: (recorded) => price(recorded).mul(rebased),
      gain: (recorded, current) => new Decimal(current).sub(price(recorded)).mul(rebased),
      amount: (value) => new Decimal(value).div(splitFactor.value),
    };
  }
  const cost = (recorded: Decimal.Value) => new Decimal(recorded).mul(nominal);
  return {
    quantity: whole,
    price: (recorded) => cost(recorded).div(whole),
    cost,
    gain: (recorded, current) => new Decimal(current).mul(whole).sub(cost(recorded)),
    amount: (value) => new Decimal(value).mul(whole).div(nominal),
  };
}

// A carried-forward price (`stale`, ADR-0014 Q42) sits on the scale of its own session, which a
// factor ex-dated since then has moved the rebased quantity away from; the product over
// `(staleSession, through]` puts it back on the scale of the caller's effective quantity. A
// `through` of null (no session known for the reading instant) leaves nothing to rescale against.
export function rescaleStalePrice(
  factors: readonly CorporateActionFactor[],
  price: Decimal,
  staleSession: SessionDate | null,
  through: SessionDate | null,
): { ok: true; value: { price: Decimal; rescaled: boolean } } | { ok: false; error: EngineError } {
  if (staleSession === null || through === null) {
    return { ok: true, value: { price, rescaled: false } };
  }
  const factor = splitFactorProduct(factors, staleSession, through);
  if (!factor.ok) return factor;
  if (factor.value.eq(1)) return { ok: true, value: { price, rescaled: false } };
  return { ok: true, value: { price: price.mul(factor.value), rescaled: true } };
}

export function visibleFactorsFor(
  corporateActions: readonly CorporateActionFactor[],
  underlying: string,
  at: Instant,
): CorporateActionFactor[] {
  return corporateActions.filter((f) => f.ticker === underlying && isAtOrBefore(f.asOf, at));
}
