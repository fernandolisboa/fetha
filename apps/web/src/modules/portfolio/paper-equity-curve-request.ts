import { tickerSchema, type SessionDate, type Ticker } from "@fetha/contracts";
import type { DataWindow } from "@fetha/engine";

import { getDb, type Database } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import { recordAccess } from "@/modules/audit";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  type CurrentUser,
} from "@/modules/auth";
import {
  cdiPointsInRange,
  ibovespa,
  latestSessionOnOrBefore,
  loadMarketView,
  MarketViewTooLargeError,
  MarketViewUnavailableError,
  previousTradingSession,
  tradingSessionForDate,
  tradingSessionOnOrAfter,
} from "@/modules/market-data";

import { holdingKey } from "./bookkeeping";
import {
  factorsByFill,
  factorsVisibleAt,
  rollHoldings,
  underlyingBySeries,
  type Fraction,
} from "./corporate-action-basis";
import { idSchema } from "./id-schema";
import { creditPaperDistributions, type PaperDistributionCredit } from "./paper-distributions";
import { buildEquityCurve, type EquityCurve, type EquityCurveResult } from "./paper-equity-curve";
import { startingCashFor } from "./portfolio-capital";
import { PortfolioRepository } from "./portfolio-repository";
import {
  corporateActionsByUnderlying,
  datedDistributionsOfStocks,
  firstCloseLookup,
  seriesByHolding,
} from "./portfolio-service";
import { PortfoliosRepository, type PortfolioRef } from "./portfolios-repository";

const EQUITY_CURVE_RATE_LIMIT = { windowSeconds: 60, max: 10 };
// Bounds one read's market-data load (candles of every underlying over the whole window); the
// rate limit alone does not bound a single request's cost.
const MAX_CURVE_UNDERLYINGS = 20;

export type PaperEquityCurveResult = EquityCurveResult | { ok: false; reason: "too_large" };

const EMPTY_CURVE: EquityCurve = {
  points: [],
  benchmarks: { cdi: null, ibov: null },
  splitWarnings: [],
  pendingSettlement: [],
};

const isTicker = (value: string | null): value is Ticker => value !== null;

// A fraction can be credited after the last fill: the curve reaches that session, or the latest
// closed one while no close exists, so its last cash is the Carteira's.
async function lastCreditSession(
  db: Database,
  fractions: readonly Fraction[],
  lastFill: SessionDate,
  latestClosed: SessionDate,
): Promise<SessionDate> {
  const firstCloseFrom = await firstCloseLookup(db, fractions);
  return fractions.reduce((last, { ticker, exDate }) => {
    const session = firstCloseFrom(ticker, exDate)?.session;
    const reached = session && session < latestClosed ? session : latestClosed;
    return reached > last ? reached : last;
  }, lastFill);
}

// A distribution can be paid after the last fill, on a day with or without a session (#570).
// `credits` are those paid by `latestClosed`, so the session found never passes it.
async function lastDistributionSession(
  db: Database,
  credits: readonly PaperDistributionCredit[],
  lastFill: SessionDate,
  latestClosed: SessionDate,
): Promise<SessionDate> {
  const paidOn = credits.reduce(
    (last, { creditedOn }) => (creditedOn > last ? creditedOn : last),
    lastFill,
  );
  if (paidOn === lastFill) return lastFill;
  return (await tradingSessionOnOrAfter(db, paidOn))?.date ?? latestClosed;
}

// docs/adr/0092 "The equity curve": from the first fill's session to the latest closed session,
// or, once every operation and holding is closed, to the last fill's session or a later fraction
// or distribution credit. One market view covers the whole window, from the session before the
// first (its close is the first move's base, its CDI point the first session's visible rate)
// through the last.
export async function loadPaperEquityCurve(
  db: Database,
  user: ScopedUser,
  portfolio: PortfolioRef,
  now: Date,
): Promise<PaperEquityCurveResult> {
  const repository = new PortfolioRepository(db, user, portfolio);
  const [fills, operations, latestClosed] = await Promise.all([
    repository.listFills(),
    repository.listOperations(),
    latestSessionOnOrBefore(db, now),
  ]);
  const first = fills[0]?.session;
  if (!first || !latestClosed || first > latestClosed.date) return { ok: true, curve: EMPTY_CURVE };

  const series = await seriesByHolding(db, fills);
  const underlyingOf = underlyingBySeries(series);
  const underlyings = [
    ...new Set([
      ...operations.map((operation) => operation.underlying),
      ...fills.map(underlyingOf),
    ]),
  ].filter(isTicker);
  if (underlyings.length > MAX_CURVE_UNDERLYINGS) return { ok: false, reason: "too_large" };
  const [corporateActions, distributions] = await Promise.all([
    corporateActionsByUnderlying(db, underlyings),
    datedDistributionsOfStocks(db, fills),
  ]);

  const { holdings, fractions } = rollHoldings(
    fills,
    latestClosed.date,
    factorsByFill(underlyingOf, corporateActions),
  );
  const open = operations.some((operation) => operation.status === "open") || holdings.length > 0;
  const lastFill = fills.reduce((last, fill) => (fill.session > last ? fill.session : last), first);
  let last = latestClosed.date;
  if (!open && lastFill <= latestClosed.date) {
    const paid = creditPaperDistributions(
      fills,
      distributions,
      latestClosed.date,
      factorsVisibleAt(corporateActions, nowInstant(latestClosed.close)),
    );
    const [fraction, distribution] = await Promise.all([
      lastCreditSession(db, fractions, lastFill, latestClosed.date),
      lastDistributionSession(db, paid, lastFill, latestClosed.date),
    ]);
    last = fraction > distribution ? fraction : distribution;
  }

  const [lead, end] = await Promise.all([
    previousTradingSession(db, first),
    tradingSessionForDate(db, last),
  ]);
  const start = lead ?? (await tradingSessionForDate(db, first));
  if (!start || !end) return { ok: true, curve: EMPTY_CURVE };

  const window: DataWindow = {
    from: start.open,
    to: end.close,
    instruments: [...underlyings.map((ticker) => tickerSchema.parse(ticker)), ibovespa.ticker],
    timeframes: ["D1"],
    collections: [
      "candles",
      "corporateActions",
      "macro",
      "optionSeries",
      "optionPrices",
      "impliedVolatilityIndex",
    ],
  };
  const heldSeries = new Map<string, { ticker: string; expiry: string }>();
  for (const { assetClass, ticker, expiry } of fills) {
    if (assetClass === "option" && expiry)
      heldSeries.set(holdingKey(ticker, expiry), { ticker, expiry });
  }
  const [view, cdiPoints] = await Promise.all([
    loadMarketView(db, window, { optionSeries: [...heldSeries.values()] }),
    cdiPointsInRange(db, start.date, end.date),
  ]);

  return buildEquityCurve({
    view,
    sessions: view.calendar.filter((session) => session.date >= first && session.date <= last),
    fills,
    operations,
    series,
    corporateActions,
    startingCashCentavos: startingCashFor(portfolio, null),
    benchmark: ibovespa.ticker,
    distributions,
    cdiPoints,
  });
}

export type PaperEquityCurveResponse =
  | { httpStatus: 200; body: { status: "ok"; curve: EquityCurve } }
  | { httpStatus: 404; body: { status: "not_found" } }
  | { httpStatus: 429; body: { status: "rate_limited" } }
  | { httpStatus: 422; body: { status: "unpriced"; session: string } }
  | { httpStatus: 422; body: { status: "too_large" } }
  | { httpStatus: 422; body: { status: "unavailable" } };

// The curve route's whole body (docs/adr/0092): a paper portfolio this user owns, rate-limited
// and access-logged like any portfolio read. The real portfolio and another user's id are both
// simply not found.
export async function handlePaperEquityCurveRequest(
  user: CurrentUser,
  rawPortfolioId: string,
  now: Date,
): Promise<PaperEquityCurveResponse> {
  const db = getDb();
  try {
    await enforceAccountRateLimit(
      db,
      user.email,
      "portfolio/equity-curve",
      EQUITY_CURVE_RATE_LIMIT,
    );
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) {
      return { httpStatus: 429, body: { status: "rate_limited" } };
    }
    throw error;
  }
  const portfolioId = idSchema.safeParse(rawPortfolioId);
  const portfolio = portfolioId.success
    ? await new PortfoliosRepository(db, user).resolve(portfolioId.data)
    : null;
  if (portfolio?.kind !== "paper") return { httpStatus: 404, body: { status: "not_found" } };
  await recordAccess("portfolio_read");

  try {
    const result = await loadPaperEquityCurve(db, user, portfolio, now);
    if (result.ok) return { httpStatus: 200, body: { status: "ok", curve: result.curve } };
    switch (result.reason) {
      case "unpriced":
        return { httpStatus: 422, body: { status: "unpriced", session: result.session } };
      case "too_large":
        return { httpStatus: 422, body: { status: "too_large" } };
    }
  } catch (error) {
    if (error instanceof MarketViewTooLargeError) {
      return { httpStatus: 422, body: { status: "too_large" } };
    }
    if (error instanceof MarketViewUnavailableError) {
      return { httpStatus: 422, body: { status: "unavailable" } };
    }
    throw error;
  }
}
