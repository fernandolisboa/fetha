import Decimal from "decimal.js";
import type { DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";
import type {
  EngineError,
  ImpliedVolatilityIndex,
  MarketView,
  OptionSeries,
  Provenance,
  Result,
} from "../api";
import { sessionAtOrBefore, sortedCalendar } from "./calendar";
import { calendarIntegrityError } from "./validate-view-integrity";
import { RATIO_SCALE, toDecimalString } from "./decimal";
import { solveImpliedVolatilityRaw } from "./implied-volatility";
import { invariant } from "./invariant";
import {
  IV_INDEX_STALE_ACROSS_CORPORATE_ACTION_NOTE,
  OPTION_STRIKE_DERIVED_NOTE,
  OPTION_STRIKE_UNCONFIRMED_NOTE,
} from "./notes";
import { createOptionStrikeResolver, type StrikeResolver } from "./option-strike";
import { resolvePriceFactor } from "./price-factor";
import { resolveDividendYield, resolveRiskFreeRate } from "./rates";
import { resolveLegMarketPrice, resolveUnderlyingSpotOnSessionScale } from "./resolve-market-price";
import { collapseSeriesByTicker, isEarlierByStrikeThenTicker } from "./resolve-series";
import { rescaleStalePrice, visibleFactorsFor } from "./split-factor";
import { resolveTimeToExpiryYears } from "./time-to-expiry";
import { err } from "./errors";

const CALENDAR_DAYS_TO_TARGET = 30;
// Far from the forward a premium is mostly intrinsic value or a tail price, so it no longer
// measures at-the-money volatility (ADR-0054, #484).
const MAX_ATM_STRIKE_DISTANCE = 0.2;

type ProvenanceBase = Pick<
  Provenance,
  "engineVersion" | "pricingModel" | "dataVersion" | "datasetNotes"
>;

function addCalendarDays(date: SessionDate, days: number): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

type AtmBracket = { expiry: SessionDate; years: number };
type AtmSolution = {
  volatility: number;
  seriesUsed: Ticker[];
  anyDerived: boolean;
  anyUnconfirmed: boolean;
};
type AtmOutcome = Result<AtmSolution | null>;

// Order-invariance (I3): `candidates` comes from filtering MarketView.optionSeries, whose row
// order is not meaningful. Reuses the shared strike-then-ticker tie-break so two tickers at
// one strike, or two equidistant strikes, resolve the same series regardless of array order.
// #270: compares each candidate's own corporate-action-adjusted strike, not the raw listed one -
// a factor ex-dated on the evaluation session itself (`resolveOptionStrike`'s "derived" case)
// moves which series is actually nearest the forward before a new epoch ever lists it.
function nearestByStrike(
  candidates: readonly OptionSeries[],
  forward: number,
  strikeOf: StrikeResolver,
): { ok: true; series: OptionSeries | null } | { ok: false; error: EngineError } {
  let best: OptionSeries | null = null;
  let bestStrike: DecimalString | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const series of candidates) {
    const resolved = strikeOf(series);
    if (!resolved.ok) return resolved;
    const strike = resolved.value.strike;
    const distance = Math.abs(Number(strike) - forward);
    const isBetter =
      distance < bestDistance ||
      (distance === bestDistance &&
        best !== null &&
        bestStrike !== null &&
        isEarlierByStrikeThenTicker(strike, series, bestStrike, best));
    if (isBetter) {
      best = series;
      bestStrike = strike;
      bestDistance = distance;
    }
  }
  return { ok: true, series: best };
}

function solveAtmVolatility(
  view: MarketView,
  collapsedSeries: readonly OptionSeries[],
  underlying: Ticker,
  at: Instant,
  expiry: SessionDate,
  years: number,
  spot: number,
  riskFreeRate: number,
  dividendYield: number,
  strikeOf: StrikeResolver,
  atSession: SessionDate,
  premiumsLeftOut: Set<Ticker>,
): AtmOutcome {
  const listed = collapsedSeries.filter(
    (series) => series.underlying === underlying && series.expiry === expiry,
  );
  const forward = spot * Math.exp((riskFreeRate - dividendYield) * years);
  const callResult = nearestByStrike(
    listed.filter((series) => series.right === "call"),
    forward,
    strikeOf,
  );
  if (!callResult.ok) return callResult;
  const putResult = nearestByStrike(
    listed.filter((series) => series.right === "put"),
    forward,
    strikeOf,
  );
  if (!putResult.ok) return putResult;

  const samples: number[] = [];
  const seriesUsed: Ticker[] = [];
  let anyDerived = false;
  let anyUnconfirmed = false;
  for (const series of [callResult.series, putResult.series]) {
    if (!series) continue;
    const resolvedStrike = strikeOf(series);
    if (!resolvedStrike.ok) return resolvedStrike;
    const distance = Math.abs(Number(resolvedStrike.value.strike) / forward - 1);
    // The slack keeps a strike exactly on the bound inside it despite float division.
    if (distance > MAX_ATM_STRIKE_DISTANCE + 1e-12) continue;
    const marketPrice = resolveLegMarketPrice(view, series.ticker, at, undefined, atSession);
    if (!marketPrice) continue;
    // A premium last traded before an ex-date would read the split itself as a volatility move
    // against the rescaled spot and the derived strike; it is left out, as `valueOneLeg` does.
    const premium = rescaleStalePrice(
      visibleFactorsFor(view.corporateActions, underlying, at),
      new Decimal(marketPrice.value),
      marketPrice.stale?.session ?? null,
      atSession,
    );
    // `strikeOf` already refused every non-positive factor up to the session of at for this
    // series, a window that holds this one.
    invariant(premium.ok, "implied-volatility-index: strikeOf already refused this factor");
    if (premium.value.rescaled) {
      premiumsLeftOut.add(series.ticker);
      continue;
    }
    const priceFactorResult = resolvePriceFactor(
      series.priceFactor,
      `optionSeries[${series.ticker}].priceFactor`,
    );
    if (!priceFactorResult.ok) return priceFactorResult;
    // `spot`/`k` are on the series' quotation unit; the premium is already in reais per
    // contract (ADR-0063), scaled up to that same unit before the solve.
    const solved = solveImpliedVolatilityRaw({
      s: spot,
      k: Number(resolvedStrike.value.strike),
      t: years,
      r: riskFreeRate,
      q: dividendYield,
      right: series.right,
      price: Number(marketPrice.value) * priceFactorResult.value.toNumber(),
    });
    if (solved.ok) {
      samples.push(solved.sigma);
      seriesUsed.push(series.ticker);
      if (resolvedStrike.value.adjustment === "derived") anyDerived = true;
      if (resolvedStrike.value.adjustment === "unconfirmed") anyUnconfirmed = true;
    }
  }

  if (samples.length === 0) return { ok: true, value: null };
  const volatility = samples.reduce((a, b) => a + b, 0) / samples.length;
  return { ok: true, value: { volatility, seriesUsed, anyDerived, anyUnconfirmed } };
}

function notBracketed(
  underlying: Ticker,
  session: SessionDate,
  provenanceBase: ProvenanceBase,
): Result<ImpliedVolatilityIndex> {
  return {
    ok: true,
    value: {
      underlying,
      session,
      impliedVolatility: null,
      method: "atm_30d_variance_interpolated",
      seriesUsed: [],
      notes: [
        {
          code: "iv_index_not_bracketed",
          message:
            "no pair of expiries with a solvable at-the-money volatility brackets 30 calendar days ahead",
        },
      ],
      provenance: { ...provenanceBase, truncated: [] },
    },
  };
}

function toResult(
  underlying: Ticker,
  session: SessionDate,
  volatility: number,
  seriesUsed: Ticker[],
  provenanceBase: ProvenanceBase,
  anyDerived: boolean,
  anyUnconfirmed: boolean,
  anyStaleAcrossAction: boolean,
): Result<ImpliedVolatilityIndex> {
  const notes = [];
  if (anyDerived) notes.push(OPTION_STRIKE_DERIVED_NOTE);
  if (anyUnconfirmed) notes.push(OPTION_STRIKE_UNCONFIRMED_NOTE);
  if (anyStaleAcrossAction) notes.push(IV_INDEX_STALE_ACROSS_CORPORATE_ACTION_NOTE);
  return {
    ok: true,
    value: {
      underlying,
      session,
      impliedVolatility: toDecimalString(new Decimal(volatility), RATIO_SCALE),
      method: "atm_30d_variance_interpolated",
      seriesUsed,
      notes,
      provenance: { ...provenanceBase, truncated: [] },
    },
  };
}

type SolvedBracket = AtmBracket & { solution: AtmSolution };

function firstSolvable(
  nearestFirst: readonly AtmBracket[],
  solve: (bracket: AtmBracket) => AtmOutcome,
): Result<SolvedBracket | null> {
  for (const bracket of nearestFirst) {
    const solved = solve(bracket);
    if (!solved.ok) return solved;
    if (solved.value) return { ok: true, value: { ...bracket, solution: solved.value } };
  }
  return { ok: true, value: null };
}

// ADR-0013 "impliedVolatilityIndex" (atm_30d_variance_interpolated): interpolate linearly in
// total variance (Ts^2), the standard fixed-tenor construction (cf. VIX), between the nearest
// solvable expiries around 30 calendar days (ADR-0054, #484).
export function computeImpliedVolatilityIndex(
  view: MarketView,
  underlying: Ticker,
  at: Instant,
  provenanceBase: ProvenanceBase,
): Result<ImpliedVolatilityIndex> {
  const calendarError = calendarIntegrityError(view.calendar);
  if (calendarError) return err(calendarError);
  const spotResult = resolveUnderlyingSpotOnSessionScale(view, underlying, at);
  if (!spotResult.ok) return err(spotResult.error);
  if (!spotResult.value) return err({ code: "missing_instrument", ticker: underlying });

  const riskFreeRateResolution = resolveRiskFreeRate(view.macro, at);
  if (!riskFreeRateResolution.ok) return err(riskFreeRateResolution.error);
  const dividendResolution = resolveDividendYield(view.dividendYields, underlying, at);
  if (!dividendResolution.ok) return err(dividendResolution.error);

  const spot = Number(spotResult.value.spot);
  const spotRescaled = spotResult.value.rescaled;
  const riskFreeRate = Number(riskFreeRateResolution.value);
  const dividendYield = Number(dividendResolution.value);

  const calendar = sortedCalendar(view.calendar);
  const atSession = sessionAtOrBefore(calendar, at);
  if (!atSession) {
    return err({
      code: "insufficient_data",
      needed: {
        from: at,
        to: at,
        instruments: [underlying],
        timeframes: [],
        collections: ["candles"],
      },
    });
  }
  const targetDate = addCalendarDays(atSession.date, CALENDAR_DAYS_TO_TARGET);
  const targetSession = calendar.find((session) => session.date >= targetDate) ?? null;
  if (!targetSession) return notBracketed(underlying, atSession.date, provenanceBase);
  // t30 must share the exact-tenor basis with every bracket below (resolveTimeToExpiryYears,
  // which includes the intraday (1 - f) term): a whole-session count here bracketed the same
  // view differently at the session's open than at its close.
  const t30Resolution = resolveTimeToExpiryYears(view.calendar, at, targetSession.date);
  if (!t30Resolution.ok) return notBracketed(underlying, atSession.date, provenanceBase);
  const t30 = t30Resolution.years;

  const collapsedSeries = collapseSeriesByTicker(view.optionSeries, at);
  const listedExpiries = [
    ...new Set(
      collapsedSeries
        .filter((series) => series.underlying === underlying)
        .map((series) => series.expiry),
    ),
  ];

  const brackets: AtmBracket[] = [];
  for (const expiry of listedExpiries) {
    const tte = resolveTimeToExpiryYears(view.calendar, at, expiry);
    if (tte.ok) brackets.push({ expiry, years: tte.years });
  }
  brackets.sort((a, b) => a.years - b.years);

  const premiumsLeftOut = new Set<Ticker>();
  const staleAcrossAction = (): boolean => spotRescaled || premiumsLeftOut.size > 0;
  const strikeOf = createOptionStrikeResolver(view, underlying, atSession.date, at);
  const solve = (bracket: AtmBracket): AtmOutcome =>
    solveAtmVolatility(
      view,
      collapsedSeries,
      underlying,
      at,
      bracket.expiry,
      bracket.years,
      spot,
      riskFreeRate,
      dividendYield,
      strikeOf,
      atSession.date,
      premiumsLeftOut,
    );

  const exact = brackets.find((b) => Math.abs(b.years - t30) < 1e-12);
  if (exact) {
    const solved = solve(exact);
    if (!solved.ok) return err(solved.error);
    if (solved.value) {
      return toResult(
        underlying,
        atSession.date,
        solved.value.volatility,
        solved.value.seriesUsed,
        provenanceBase,
        solved.value.anyDerived,
        solved.value.anyUnconfirmed,
        staleAcrossAction(),
      );
    }
  }

  const others = brackets.filter((bracket) => bracket !== exact);
  const lowerResult = firstSolvable(others.filter((b) => b.years <= t30).reverse(), solve);
  if (!lowerResult.ok) return err(lowerResult.error);
  const lower = lowerResult.value;
  if (!lower) return notBracketed(underlying, atSession.date, provenanceBase);
  const upperResult = firstSolvable(
    others.filter((b) => b.years > t30),
    solve,
  );
  if (!upperResult.ok) return err(upperResult.error);
  const upper = upperResult.value;
  if (!upper) return notBracketed(underlying, atSession.date, provenanceBase);

  const w = (upper.years - t30) / (upper.years - lower.years);
  const variance =
    (w * lower.solution.volatility ** 2 * lower.years +
      (1 - w) * upper.solution.volatility ** 2 * upper.years) /
    t30;

  return toResult(
    underlying,
    atSession.date,
    Math.sqrt(variance),
    [...lower.solution.seriesUsed, ...upper.solution.seriesUsed],
    provenanceBase,
    lower.solution.anyDerived || upper.solution.anyDerived,
    lower.solution.anyUnconfirmed || upper.solution.anyUnconfirmed,
    staleAcrossAction(),
  );
}
