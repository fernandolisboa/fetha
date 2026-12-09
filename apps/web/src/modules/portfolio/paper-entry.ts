import {
  optionRightSchema,
  sessionDateSchema,
  tickerSchema,
  type ContemplatedLeg,
  type DecimalString,
  type Instant,
  type Quantity,
  type RiskProfile,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";
import { engine } from "@fetha/engine";

import type { Database } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import {
  buildOperationMarketView,
  firstTradingSession,
  latestCandle,
  latestSessionOnOrBefore,
  optionSeriesForFills,
  previousTradingSession,
  seriesKey,
  tradingSessionForDate,
} from "@/modules/market-data";

import { fillPaperLegs, type PaperLeg, type PricedPaperLegs } from "./paper-leg-fill";
import type { AssetClass, FillSide } from "./schema";

export type { PaperLeg, PaperLegPrice, PricedPaperLegs } from "./paper-leg-fill";

// The session a paper fill may carry (docs/adr/0085 "Paper fills"): today once today's session
// has opened, otherwise the latest closed session, whose close is the reference price. Any earlier
// session belongs to backdated simulation (#406).
export interface PaperEntryWindow {
  latestClosed: { date: SessionDate; close: Instant };
  today: SessionDate | null;
}

export async function paperEntryWindow(
  db: Database,
  now: Date = new Date(),
): Promise<PaperEntryWindow | null> {
  const latestClosed = await latestSessionOnOrBefore(db, now);
  if (!latestClosed) return null;
  const today = todaySaoPauloDate(now);
  const todaySession = today === latestClosed.date ? null : await tradingSessionForDate(db, today);
  return {
    latestClosed: {
      date: sessionDateSchema.parse(latestClosed.date),
      close: nowInstant(latestClosed.close),
    },
    today: todaySession && new Date(todaySession.open) <= now ? today : null,
  };
}

export function isPaperEntrySession(window: PaperEntryWindow, session: SessionDate): boolean {
  return session === paperBookingSession(window);
}

export interface PaperInstrument {
  underlying: Ticker;
  role: ContemplatedLeg["role"];
  assetClass: AssetClass;
}

// A ticker the reference data knows on `session`: a listed option series, or a stock with a daily
// candle (ADR-0021 item 8's own rule for manual entry).
export async function paperInstrument(
  db: Database,
  ticker: Ticker,
  session: SessionDate,
): Promise<PaperInstrument | null> {
  const series = (await optionSeriesForFills(db, [{ ticker, session }])).get(
    seriesKey(ticker, session),
  );
  if (series) {
    return {
      underlying: tickerSchema.parse(series.underlying),
      role: optionRightSchema.parse(series.right),
      assetClass: "option",
    };
  }
  return (await latestCandle(db, ticker))
    ? { underlying: ticker, role: "stock", assetClass: "stock" }
    : null;
}

// docs/adr/0085 "Paper fills": the latest close is a default only while no newer session has
// opened. Once today's has, booking yesterday's close would trade on a move already seen.
export function referenceCloseIsCurrent(window: PaperEntryWindow): boolean {
  return window.today === null;
}

export function paperBookingSession(window: PaperEntryWindow): SessionDate {
  return window.today ?? window.latestClosed.date;
}

// docs/adr/0091 "Backdated fills": an entry or exit session runs from the first ingested session
// through the session before the one a forward paper fill books on.
export interface BackdatedSessionBounds {
  first: SessionDate;
  last: SessionDate;
}

export async function backdatedSessionBounds(
  db: Database,
  window: PaperEntryWindow,
): Promise<BackdatedSessionBounds | null> {
  const [first, last] = await Promise.all([
    firstTradingSession(db),
    previousTradingSession(db, paperBookingSession(window)),
  ]);
  if (!first || !last || last.date < first.date) return null;
  return { first: first.date, last: last.date };
}

export interface PaperRisk {
  riskProfile: RiskProfile | null;
  openOperationCount: number;
}

async function quoteLegs(
  db: Database,
  underlying: Ticker,
  legs: readonly PaperLeg[],
  at: Instant,
  risk?: PaperRisk,
) {
  const view = await buildOperationMarketView(db, underlying, at);
  return engine.priceOperation({
    view,
    at,
    legs: legs.map((leg) => ({
      role: leg.role,
      side: leg.side,
      ticker: leg.ticker,
      quantity: leg.quantity,
      ...(leg.price ? { price: leg.price } : {}),
    })),
    ...(risk?.riskProfile
      ? { riskProfile: risk.riskProfile, openOperationCount: risk.openOperationCount }
      : {}),
  });
}

// Each leg as a paper fill: at the user's own price when given, otherwise at the reference close
// of the session `at` closes, an option's slipped against its side like a backtest fill
// (ADR-0013 "Fills"), with the default cost model's charge at the fill's price (ADR-0040).
export async function pricePaperLegs(
  db: Database,
  underlying: Ticker,
  legs: readonly PaperLeg[],
  at: Instant,
  risk?: PaperRisk,
): Promise<PricedPaperLegs> {
  const pricing = await quoteLegs(db, underlying, legs, at, risk);
  if (!pricing.ok) return { ok: false, reason: "unpriced" };
  return fillPaperLegs(legs, pricing.value.legs, pricing.value.limitBreaches);
}

export interface LastClose {
  session: SessionDate;
  price: DecimalString;
}

// Each leg's newest close as of `at`, stale or not: shown beside a price the user must type, never
// used as one.
export async function lastCloses(
  db: Database,
  underlying: Ticker,
  legs: readonly PaperLeg[],
  at: Instant,
  closedSession: SessionDate,
): Promise<(LastClose | null)[]> {
  const pricing = await quoteLegs(
    db,
    underlying,
    legs.map(({ role, side, ticker, quantity }) => ({ role, side, ticker, quantity })),
    at,
  );
  return legs.map((_, index) => {
    const priced = pricing.ok ? pricing.value.legs[index] : undefined;
    if (!priced || priced.price === null) return null;
    return { session: priced.stale?.session ?? closedSession, price: priced.price };
  });
}

export interface PaperFillDefaults {
  session: SessionDate;
  // Null once today's session has opened, or when the series has no current close: the user
  // types the price.
  price: DecimalString | null;
  costsCentavos: number | null;
  lastClose: LastClose | null;
}

export type PaperFillDefaultsResult =
  | { ok: true; defaults: PaperFillDefaults; assetClass: AssetClass }
  | { ok: false; reason: "unknown_instrument" | "unpriced" };

// One paper fill's defaults: while the latest close is current, the reference close and the cost
// model's costs at the given size; after today's session opens, or for a series with no close at
// that session, only the last close as a hint.
export async function paperFillDefaults(
  db: Database,
  input: { ticker: Ticker; side: FillSide; quantity: Quantity },
  window: PaperEntryWindow,
): Promise<PaperFillDefaultsResult> {
  const closed = window.latestClosed;
  const instrument = await paperInstrument(db, input.ticker, closed.date);
  if (!instrument) return { ok: false, reason: "unknown_instrument" };
  const leg: PaperLeg = {
    role: instrument.role,
    side: input.side,
    ticker: input.ticker,
    quantity: input.quantity,
  };
  const [lastClose] = await lastCloses(db, instrument.underlying, [leg], closed.close, closed.date);
  const session = paperBookingSession(window);
  if (!referenceCloseIsCurrent(window)) {
    return {
      ok: true,
      defaults: { session, price: null, costsCentavos: null, lastClose: lastClose ?? null },
      assetClass: instrument.assetClass,
    };
  }
  const priced = await pricePaperLegs(db, instrument.underlying, [leg], closed.close);
  if (!priced.ok && priced.reason === "price_required") {
    return {
      ok: true,
      defaults: { session, price: null, costsCentavos: null, lastClose: lastClose ?? null },
      assetClass: instrument.assetClass,
    };
  }
  const [fill] = priced.ok ? priced.prices : [];
  if (!fill) return { ok: false, reason: "unpriced" };
  return {
    ok: true,
    defaults: {
      session,
      price: fill.price,
      costsCentavos: fill.costsCentavos,
      lastClose: lastClose ?? null,
    },
    assetClass: instrument.assetClass,
  };
}
