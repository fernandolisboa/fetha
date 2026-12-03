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
import { engine, type LegValuation, type LimitBreach } from "@fetha/engine";

import type { Database } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import {
  buildOperationMarketView,
  latestCandle,
  latestSessionOnOrBefore,
  optionSeriesForFills,
  seriesKey,
  tradingSessionForDate,
} from "@/modules/market-data";

import type { ResolveFillInstrumentInput } from "./fill-validation";
import { paperFillAt, paperFillCosts } from "./paper-costs";
import type { AssetClass, FillSide } from "./schema";

// The sessions a paper fill may carry (docs/adr/0085 "Paper fills"): the latest closed session,
// whose close is the reference price, or today once today's session has opened. Past sessions
// belong to backdated simulation (#406).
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
  return session === window.latestClosed.date || session === window.today;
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

export type PaperLegPrice = ResolveFillInstrumentInput;

// docs/adr/0085 "Paper fills": the latest close is a default only while no newer session has
// opened. Once today's has, booking yesterday's close would trade on a move already seen.
export function referenceCloseIsCurrent(window: PaperEntryWindow): boolean {
  return window.today === null;
}

export function paperBookingSession(window: PaperEntryWindow): SessionDate {
  return window.today ?? window.latestClosed.date;
}

export type PaperLeg = Pick<ContemplatedLeg, "role" | "side" | "ticker" | "quantity"> & {
  price?: DecimalString;
};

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

function legFill(leg: PaperLeg, priced: LegValuation | undefined): PaperLegPrice | null {
  const assetClass = leg.role === "stock" ? "stock" : "option";
  if (leg.price) {
    return {
      ticker: leg.ticker,
      side: leg.side,
      quantity: leg.quantity,
      price: leg.price,
      costsCentavos: paperFillCosts(assetClass, leg.side, leg.price, leg.quantity),
    };
  }
  // A reference only when the series traded at that very close (docs/adr/0085 "Paper fills"):
  // a close carried forward from an earlier session is no price anyone could have had.
  if (!priced || priced.price === null || priced.stale !== null) return null;
  const filled = paperFillAt(assetClass, leg.side, priced.price, leg.quantity, true);
  return {
    ticker: leg.ticker,
    side: leg.side,
    quantity: leg.quantity,
    price: filled.price,
    costsCentavos: filled.costs,
  };
}

export interface PricedPaperLegs {
  prices: PaperLegPrice[];
  // Advisory, as on the real portfolio: never blocks the write (ADR-0004).
  limitBreaches: LimitBreach[];
}

// Each leg as a paper fill: at the user's own price when given, otherwise at the reference close
// of the session `at` closes, an option's slipped against its side like a backtest fill
// (ADR-0013 "Fills"), with the default cost model's charge at the fill's price (ADR-0040). Null
// when a leg without a price of its own has no fresh reference.
export async function pricePaperLegs(
  db: Database,
  underlying: Ticker,
  legs: readonly PaperLeg[],
  at: Instant,
  risk?: PaperRisk,
): Promise<PricedPaperLegs | null> {
  const pricing = await quoteLegs(db, underlying, legs, at, risk);
  if (!pricing.ok) return null;
  const prices: PaperLegPrice[] = [];
  for (const [index, leg] of legs.entries()) {
    const fill = legFill(leg, pricing.value.legs[index]);
    if (!fill) return null;
    prices.push(fill);
  }
  return { prices, limitBreaches: pricing.value.limitBreaches };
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
  // Null once today's session has opened: the user types the price.
  price: DecimalString | null;
  costsCentavos: number | null;
  lastClose: LastClose | null;
}

export type PaperFillDefaultsResult =
  | { ok: true; defaults: PaperFillDefaults; assetClass: AssetClass }
  | { ok: false; reason: "unknown_instrument" | "unpriced" };

// One paper fill's defaults: while the latest close is current, the reference close and the cost
// model's costs at the given size; after today's session opens, only the last close as a hint.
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
  const [fill] = priced?.prices ?? [];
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
