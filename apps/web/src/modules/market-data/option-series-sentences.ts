import { Decimal } from "decimal.js";
import type { DecimalString, OptionRight, SessionDate } from "@fetha/contracts";

import { formatPriceBRL } from "@/lib/format/brl";
import { formatDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";

import { sessionDateToDisplayDate } from "./close-freshness";
import { isMarketIndex } from "./market-index";
import type { Moneyness } from "./moneyness";
import type { ValuationGap } from "./option-series-snapshot";
import { t } from "./strings";

const labels = t.optionSeries.summary;

const asDecimal = (value: Decimal): DecimalString => value.toFixed(8) as DecimalString;

export function sessionText(session: SessionDate): string {
  return formatDate(sessionDateToDisplayDate(session));
}

// The underlying's own unit: reais, or points for an index (ADR-0063).
export function underlyingText(underlying: string, value: DecimalString): string {
  return isMarketIndex(underlying) ? labels.points(formatDecimal(value)) : formatPriceBRL(value);
}

// The move the greek sentences speak of: one real, or a hundred points on an index.
function step(underlying: string): { size: Decimal; text: string } {
  return isMarketIndex(underlying)
    ? { size: new Decimal(100), text: labels.points("100") }
    : { size: new Decimal(1), text: formatPriceBRL("1" as DecimalString) };
}

// Null when the amount would read "R$ 0,00".
function amountText(value: Decimal): string | null {
  const rounded = value.abs().toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return rounded.isZero() ? null : formatPriceBRL(asDecimal(rounded));
}

interface Scale {
  underlying: string;
  priceFactor: DecimalString;
}

export function deltaSentence(delta: DecimalString, { underlying, priceFactor }: Scale): string {
  const move = step(underlying);
  const change = new Decimal(delta).times(move.size).div(priceFactor);
  const amount = amountText(change);
  if (amount === null) return labels.delta.flat(underlying, move.text);
  return change.isNegative()
    ? labels.delta.loses(underlying, move.text, amount)
    : labels.delta.gains(underlying, move.text, amount);
}

export function gammaSentence(
  gamma: DecimalString,
  right: OptionRight,
  { underlying, priceFactor }: Scale,
): string {
  const move = step(underlying);
  const change = new Decimal(gamma).times(move.size).times(move.size).div(priceFactor);
  const amount = amountText(change);
  if (amount === null) return labels.gamma.flat(underlying, move.text);
  // Gamma is positive for calls and puts alike: a rise takes a put's negative delta towards
  // zero, so the put reacts less while the call reacts more.
  return right === "call"
    ? labels.gamma.more(move.text, amount)
    : labels.gamma.less(move.text, amount);
}

export function thetaSentence(theta: DecimalString): string {
  const amount = amountText(new Decimal(theta));
  if (amount === null) return labels.theta.flat;
  return new Decimal(theta).isNegative() ? labels.theta.takes(amount) : labels.theta.adds(amount);
}

export function vegaSentence(vega: DecimalString, impliedVolatility: DecimalString): string {
  const from = formatPercent(impliedVolatility);
  const to = formatPercent(asDecimal(new Decimal(impliedVolatility).plus("0.01")));
  const amount = amountText(new Decimal(vega));
  return amount === null ? labels.vega.flat(from, to) : labels.vega.rises(from, to, amount);
}

export function volatilitySentence(impliedVolatility: DecimalString, underlying: string): string {
  return labels.volatility.sentence(underlying, formatPercent(impliedVolatility));
}

export function moneynessSentence(input: {
  status: Moneyness;
  distance: DecimalString;
  underlying: string;
  close: DecimalString;
  strike: DecimalString;
}): string {
  const { status, underlying } = input;
  const close = underlyingText(underlying, input.close);
  const strike = underlyingText(underlying, input.strike);
  if (status === "at") return labels.moneyness.atSentence(underlying, close, strike);
  // `distance` is strike over close: a positive one puts the close below the strike.
  const side = new Decimal(input.distance).isPositive()
    ? labels.moneyness.belowSide
    : labels.moneyness.aboveSide;
  return status === "in"
    ? labels.moneyness.inSentence(underlying, close, side, strike)
    : labels.moneyness.outSentence(underlying, close, side, strike);
}

export function distanceText(distance: DecimalString): string {
  const value = new Decimal(distance);
  const percent = formatPercent(asDecimal(value.abs()));
  return value.isNegative() ? labels.moneyness.below(percent) : labels.moneyness.above(percent);
}

export function gapSentence(reason: ValuationGap, underlying: string): string {
  return reason === "no_underlying_close"
    ? labels.unavailable.no_underlying_close(underlying)
    : labels.unavailable[reason];
}

export function signedChange(
  value: DecimalString,
  format: (value: DecimalString) => string,
): string {
  const sign = new Decimal(value).gt(0) ? "+" : "";
  return `${sign}${format(value)}`;
}
