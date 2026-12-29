import { Decimal } from "decimal.js";
import {
  decimalStringSchema,
  instantSchema,
  quantitySchema,
  sessionDateSchema,
  type DecimalString,
  type SessionDate,
} from "@fetha/contracts";
import { engine, type MarketView } from "@fetha/engine";

import type { Database } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";

import { latestIngestedSession } from "./freshness";
import { latestSeriesRowByTicker, priceMatchesEpoch } from "./market-view";
import { moneyness, distanceToSpot, type Moneyness } from "./moneyness";
import {
  assembleOptionSeriesHistoryView,
  optionSeriesRows,
  UNRELIABLE_SOLVE_NOTES,
  type OptionSeriesHistoryRows,
  type OptionSeriesHistoryTarget,
} from "./option-series-history";
import { isSeriesExpired } from "./series-expiry";
import { latestCandle } from "./repositories/candle-repository";
import { sessionsInRange } from "./repositories/calendar-repository";
import { corporateActionsForTicker } from "./repositories/corporate-action-repository";
import { lastClosedOptionPrices } from "./repositories/option-repository";

const ONE_OPTION = quantitySchema.parse(1);

export type ValuationGap =
  | "expired"
  | "no_trades"
  | "no_underlying_close"
  | "rate_defaulted"
  | "strike_unadjusted"
  | "stale"
  | "not_converged"
  | "unpriced";

export type OptionSeriesValuation =
  | {
      kind: "solved";
      impliedVolatility: DecimalString;
      delta: DecimalString;
      gamma: DecimalString;
      // Reais per option, per session and per volatility point (ADR-0013).
      theta: DecimalString;
      vega: DecimalString;
      strikeDerived: boolean;
    }
  | { kind: "unavailable"; reason: ValuationGap };

export interface DatedClose {
  session: SessionDate;
  close: DecimalString;
}

export interface OptionSeriesSnapshot {
  expired: boolean;
  price: DatedClose | null;
  change: { amount: DecimalString; fraction: DecimalString; since: SessionDate } | null;
  sessionsToExpiry: number | null;
  underlying: DatedClose | null;
  moneyness: { status: Moneyness; distance: DecimalString } | null;
  // The series last traded before the underlying's newest close, so price and greeks are of
  // that older day.
  priceBehindUnderlying: boolean;
  // Quotation units per real of premium (ADR-0063): 1 for equity options.
  priceFactor: DecimalString;
  valuation: OptionSeriesValuation;
}

export interface OptionSeriesSnapshotTarget extends OptionSeriesHistoryTarget {
  strike: DecimalString;
}

export interface OptionSeriesSnapshotInput {
  target: OptionSeriesSnapshotTarget;
  // `prices`: the newest rows with a close, newest first; `calendar` reaches the expiry.
  rows: OptionSeriesHistoryRows;
  underlying: DatedClose | null;
  newestSession: SessionDate | null;
  now: Date;
}

const unavailable = (reason: ValuationGap): OptionSeriesValuation => ({
  kind: "unavailable",
  reason,
});

function adjustedBetween(rows: OptionSeriesHistoryRows, after: string, through: string): boolean {
  return rows.corporateActions.some(
    (action) =>
      action.exDate > after && action.exDate <= through && !new Decimal(action.factor).eq(1),
  );
}

async function valuationAt(
  view: MarketView,
  input: OptionSeriesSnapshotInput,
): Promise<OptionSeriesValuation> {
  const { target, rows } = input;
  const [row] = rows.prices;
  if (!row) return unavailable("no_trades");
  const session = sessionDateSchema.parse(row.session);
  if (
    !view.candles.some(
      (candle) => candle.ticker === target.underlying && candle.session === session,
    )
  ) {
    return unavailable("no_underlying_close");
  }
  const at = rows.calendar.find((day) => day.date === session)?.close;
  if (!at) return unavailable("unpriced");
  const epoch = latestSeriesRowByTicker(
    rows.epochs.filter((candidate) => candidate.asOf <= at),
  ).get(row.ticker);
  if (!epoch) return unavailable("unpriced");
  if (!priceMatchesEpoch(row, epoch)) return unavailable("strike_unadjusted");

  const result = await engine.priceOperation({
    view,
    at: instantSchema.parse(at.toISOString()),
    legs: [{ role: target.right, side: "buy", ticker: target.ticker, quantity: ONE_OPTION }],
  });
  if (!result.ok) return unavailable("unpriced");
  const leg = result.value.legs[0];
  if (!leg) return unavailable("unpriced");
  if (leg.stale !== null) return unavailable("stale");
  const codes = new Set([...result.value.notes, ...leg.notes].map((note) => note.code));
  if (codes.has("risk_free_rate_defaulted")) return unavailable("rate_defaulted");
  if ([...UNRELIABLE_SOLVE_NOTES].some((code) => codes.has(code))) {
    return unavailable("strike_unadjusted");
  }
  if (leg.impliedVolatility === null || leg.greeks === null) return unavailable("not_converged");
  return {
    kind: "solved",
    impliedVolatility: leg.impliedVolatility,
    delta: leg.greeks.delta,
    gamma: leg.greeks.gamma,
    theta: leg.greeks.theta,
    vega: leg.greeks.vega,
    strikeDerived: codes.has("option_strike_derived_across_corporate_action"),
  };
}

export async function computeOptionSeriesSnapshot(
  input: OptionSeriesSnapshotInput,
): Promise<OptionSeriesSnapshot> {
  const { target, rows, underlying, newestSession, now } = input;
  const [latest, previous] = rows.prices.flatMap((row) =>
    row.close === null
      ? []
      : [
          {
            session: sessionDateSchema.parse(row.session),
            close: decimalStringSchema.parse(row.close),
          },
        ],
  );
  const price = latest ?? null;

  let change: OptionSeriesSnapshot["change"] = null;
  if (latest && previous && !adjustedBetween(rows, previous.session, latest.session)) {
    const amount = new Decimal(latest.close).minus(previous.close);
    const base = new Decimal(previous.close);
    if (!base.isZero()) {
      change = {
        amount: decimalStringSchema.parse(amount.toFixed(6)),
        fraction: decimalStringSchema.parse(amount.div(base).toFixed(6)),
        since: previous.session,
      };
    }
  }

  const epoch = latestSeriesRowByTicker(
    rows.epochs.filter((candidate) => candidate.asOf <= now),
  ).get(target.ticker);
  const priceFactor = decimalStringSchema.parse(epoch?.priceFactor ?? "1");

  const expiryClose = rows.calendar.find((day) => day.date === target.expiry)?.close;
  const expired = isSeriesExpired(target.expiry, expiryClose, now);

  const newest = [newestSession, underlying?.session, price?.session]
    .filter((session): session is SessionDate => Boolean(session))
    .sort()
    .at(-1);
  const sessionsAfter = (after: string, through: string): number =>
    rows.calendar.filter((day) => day.date > after && day.date <= through).length;

  const sessionsToExpiry =
    expired || !newest || !expiryClose ? null : sessionsAfter(newest, target.expiry);

  // The same rule as the builder's series picker: no distance against a close that trails the
  // calendar by more than one session or sits on the scale before a corporate action.
  const comparable =
    !expired &&
    underlying !== null &&
    newest !== undefined &&
    sessionsAfter(underlying.session, newest) <= 1 &&
    !adjustedBetween(rows, underlying.session, newest);
  const distance = comparable ? distanceToSpot(target.strike, underlying.close) : null;
  const status = moneyness(target.right, distance);

  return {
    expired,
    price,
    change,
    sessionsToExpiry,
    underlying,
    moneyness: distance !== null && status !== null ? { status, distance } : null,
    priceBehindUnderlying:
      price !== null && underlying !== null && price.session < underlying.session,
    priceFactor,
    valuation: expired
      ? unavailable("expired")
      : await valuationAt(assembleOptionSeriesHistoryView(rows), input),
  };
}

// The series' page summary: everything anchored on the newest session the series has a close.
export async function optionSeriesSnapshot(
  db: Database,
  target: OptionSeriesSnapshotTarget,
  now: Date = new Date(),
): Promise<OptionSeriesSnapshot> {
  const [prices, candle, ingested] = await Promise.all([
    lastClosedOptionPrices(db, target.ticker, target.expiry, 2),
    latestCandle(db, target.underlying),
    latestIngestedSession(db),
  ]);
  const underlying = candle
    ? {
        session: sessionDateSchema.parse(candle.session),
        close: decimalStringSchema.parse(candle.close),
      }
    : null;
  const newestSession = ingested === null ? null : sessionDateSchema.parse(ingested);
  const rows = await optionSeriesRows(db, target, prices);

  // The history rows stop at the sessions the series traded; sessions to expiry and a series
  // that never traded need the calendar from the underlying's close on.
  const from =
    [
      prices.at(-1)?.session,
      underlying?.session,
      newestSession,
      todaySaoPauloDate(now),
      target.expiry,
    ]
      .filter((session): session is string => Boolean(session))
      .sort()[0] ?? target.expiry;
  const calendar = await sessionsInRange(
    db,
    new Date(`${from}T00:00:00.000Z`),
    new Date(`${target.expiry}T23:59:59.999Z`),
  );

  return computeOptionSeriesSnapshot({
    target,
    rows: {
      ...rows,
      calendar,
      corporateActions:
        prices.length === 0
          ? await corporateActionsForTicker(db, target.underlying)
          : rows.corporateActions,
    },
    underlying,
    newestSession,
    now,
  });
}
