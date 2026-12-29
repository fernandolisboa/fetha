import { Decimal } from "decimal.js";
import type { Centavos, DecimalString, SessionDate, Ticker } from "@fetha/contracts";
import {
  engine,
  type Candle,
  type CorporateActionFactor,
  type MacroPoint,
  type MarketView,
  type Operation,
  type TradingSession,
} from "@fetha/engine";

import { isAtOrBefore } from "@/lib/instant";
import type { CashDistributionRecord } from "@/modules/market-data";
import { b3ExtraClosures } from "@/modules/market-data/client";

import { cashCentavos, holdingKey, holdingsFromFills, type Holding } from "./bookkeeping";
import { factorsVisibleAt, normalizeFillsForHoldingsBasis } from "./corporate-action-basis";
import { planOperation, toEngineOperation, type SeriesByHolding } from "./operation-plan";
import { cdiBenchmark, drawdowns, ibovBenchmark } from "./paper-curve-benchmarks";
import { creditPaperDistributions, paperDistributionCreditsCentavos } from "./paper-distributions";
import type { FillRecord, OperationRecord } from "./portfolio-repository";

// docs/adr/0092 "Splits without a factor".
const SPLIT_WARNING_MOVE = new Decimal("0.25");

export interface EquityCurveInput {
  // One view for the whole window, from before the first session through the last.
  view: MarketView;
  sessions: readonly TradingSession[];
  fills: readonly FillRecord[];
  operations: readonly OperationRecord[];
  series: SeriesByHolding;
  corporateActions: ReadonlyMap<string, readonly CorporateActionFactor[]>;
  startingCashCentavos: number;
  benchmark: Ticker;
  // Dated distributions of the held stocks, as `loadPortfolio` reads them.
  distributions: readonly CashDistributionRecord[];
  // Every CDI point of the window, one per bank day: `view.macro` keeps one per `asOf`.
  cdiPoints: readonly MacroPoint[];
}

export interface EquityCurvePoint {
  session: SessionDate;
  equity: Centavos;
  cash: Centavos;
  pnl: Centavos;
  drawdown: DecimalString;
}

export interface SplitWarning {
  ticker: Ticker;
  session: SessionDate;
}

export interface EquityCurve {
  points: EquityCurvePoint[];
  benchmarks: { cdi: Centavos[] | null; ibov: Centavos[] | null };
  splitWarnings: SplitWarning[];
  // Sessions on which an expired option leg is still held: it is out of the mark until its
  // settlement is confirmed (docs/adr/0021 item 6), so the panel says so instead of a silent drop.
  pendingSettlement: SessionDate[];
}

export type EquityCurveResult =
  { ok: true; curve: EquityCurve } | { ok: false; reason: "unpriced"; session: SessionDate };

interface SessionMark {
  session: TradingSession;
  cash: number;
  equity: number;
  heldUnderlyings: Set<string>;
  pendingSettlement: boolean;
}

// The candle of `ticker` on `session` as known at `at`: its newest version visible then.
function candleAt(
  candles: ReadonlyMap<string, readonly Candle[]>,
  ticker: string,
  session: string,
  at: TradingSession["close"],
): Candle | null {
  let latest: Candle | null = null;
  for (const candle of candles.get(`${ticker}|${session}`) ?? []) {
    if (!isAtOrBefore(candle.asOf, at)) continue;
    if (latest === null || !isAtOrBefore(candle.asOf, latest.asOf)) latest = candle;
  }
  return latest;
}

function candlesBySession(view: MarketView): Map<string, Candle[]> {
  const bySession = new Map<string, Candle[]>();
  for (const candle of view.candles) {
    if (candle.timeframe !== "D1") continue;
    const key = `${candle.ticker}|${candle.session}`;
    const list = bySession.get(key);
    if (list) list.push(candle);
    else bySession.set(key, [candle]);
  }
  return bySession;
}

function previousSessions(calendar: readonly TradingSession[]): Map<string, TradingSession> {
  const previousOf = new Map<string, TradingSession>();
  calendar.forEach((session, index) => {
    const previous = calendar[index - 1];
    if (previous) previousOf.set(session.date, previous);
  });
  return previousOf;
}

// CDI is paid per bank day, and 12-24 and 12-31 are bank days without a B3 session.
function bankDaysWithoutSession(after: string, before: string): string[] {
  const days: string[] = [];
  for (let year = Number(after.slice(0, 4)); year <= Number(before.slice(0, 4)); year += 1) {
    for (const day of b3ExtraClosures(year)) {
      const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay();
      if (day > after && day < before && weekday !== 0 && weekday !== 6) days.push(day);
    }
  }
  return days;
}

// The rates accruing into `session` are those of every bank day from the session before up to it,
// which SGS publishes by `session`'s close. With one of them missing the line would be silently
// under-accrued, so none is returned.
function cdiRatesInto(
  cdiPoints: readonly MacroPoint[],
  session: TradingSession,
  previous: TradingSession | undefined,
): DecimalString[] | null {
  if (!previous) return null;
  const points = cdiPoints.filter(
    (point) =>
      point.date >= previous.date &&
      point.date < session.date &&
      isAtOrBefore(point.asOf, session.close),
  );
  const dates = new Set<string>(points.map((point) => point.date));
  const required = [previous.date, ...bankDaysWithoutSession(previous.date, session.date)];
  if (!required.every((date) => dates.has(date))) return null;
  return points.map((point) => point.annualRate);
}

function expiredBy(calendar: readonly TradingSession[], at: TradingSession) {
  const closeOf = new Map(calendar.map((session) => [session.date, session.close]));
  return (expiry: SessionDate): boolean => {
    const close = closeOf.get(expiry);
    return close ? isAtOrBefore(close, at.close) : expiry < at.date;
  };
}

// The view as the engine reads it at `at`: only the factors visible then (docs/adr/0092). The
// array is reused while no new factor becomes visible, so the engine's per-array indexes are too.
function viewsAt(view: MarketView) {
  let visible: CorporateActionFactor[] = [];
  let current: MarketView = { ...view, corporateActions: visible };
  return (at: TradingSession["close"]): MarketView => {
    const next = view.corporateActions.filter((factor) => isAtOrBefore(factor.asOf, at));
    if (next.length !== visible.length) {
      visible = next;
      current = { ...view, corporateActions: visible };
    }
    return current;
  };
}

// docs/adr/0092 "The equity curve": each session marked from the ledger as it stood at that
// session's close, with every input cut at that close, as `loadPortfolio` marks today: its cash
// includes the proventos `creditPaperDistributions` derives with `t` as today (docs/adr/0091).
export async function buildEquityCurve(input: EquityCurveInput): Promise<EquityCurveResult> {
  const { view, series } = input;
  const candles = candlesBySession(view);
  const viewAt = viewsAt(view);
  const underlyingOf = (fill: Pick<FillRecord, "assetClass" | "ticker" | "expiry">) =>
    fill.assetClass === "stock"
      ? fill.ticker
      : (series.get(holdingKey(fill.ticker, fill.expiry))?.underlying ?? null);

  const marks: SessionMark[] = [];
  for (const session of input.sessions) {
    const fills = input.fills.filter((fill) => fill.session <= session.date);
    const factors = factorsVisibleAt(input.corporateActions, session.close);
    const isExpired = expiredBy(view.calendar, session);
    const { fills: normalized } = normalizeFillsForHoldingsBasis(
      fills,
      session.date,
      underlyingOf,
      factors,
    );
    const live = (holding: Holding) =>
      holding.assetClass === "stock" ||
      (holding.expiry !== null &&
        series.has(holdingKey(holding.ticker, holding.expiry)) &&
        !isExpired(holding.expiry));
    const held = holdingsFromFills(normalized);
    const holdings = held.filter(live);
    const pendingSettlement = held.some(
      (holding) =>
        holding.assetClass === "option" && holding.expiry !== null && isExpired(holding.expiry),
    );

    const operations: Operation[] = [];
    for (const record of input.operations) {
      const own = fills.filter((fill) => fill.operationId === record.id);
      if (own.length === 0) continue;
      const plan = planOperation(own, series, factors);
      if (!plan.ok || plan.state.status !== "open") continue;
      const { state } = plan;
      const openOption = state.legs.some((leg) => leg.role !== "stock");
      if (openOption && state.expiry && isExpired(state.expiry)) continue;
      if (state.openedAt > session.date) continue;
      operations.push(toEngineOperation(record.id, state, record.rolledFromOperationId));
    }

    const cash = (cashCentavos(input.startingCashCentavos, fills) +
      paperDistributionCreditsCentavos(
        creditPaperDistributions(fills, input.distributions, session.date, factors),
      )) as Centavos;
    const valuation = await engine.markToMarket({
      view: viewAt(session.close),
      at: session.close,
      positions: holdings.map((holding) => holding.position),
      operations,
      cash,
    });
    // The engine totals an unpriced position at zero; a curve would read that as a premium-sized
    // loss or gain. A held series with no visible trade has no fair value either: its implied
    // volatility is solved from that trade.
    if (!valuation.ok || valuation.value.positions.some((position) => position.value === null)) {
      return { ok: false, reason: "unpriced", session: session.date };
    }
    // The engine does not rebase a bare position's stale price across a factor, while the
    // holding's quantity already is: the mark would be off by the factor.
    const staleAcrossFactor = valuation.value.positions.some(({ stale }, index) => {
      const holding = holdings[index];
      if (stale === null || holding?.assetClass !== "option") return false;
      const underlying = underlyingOf(holding);
      return (underlying ? (factors.get(underlying) ?? []) : []).some(
        ({ exDate }) => exDate > stale.session && exDate <= session.date,
      );
    });
    if (staleAcrossFactor) return { ok: false, reason: "unpriced", session: session.date };

    const heldUnderlyings = new Set<string>();
    for (const holding of holdings) {
      const underlying = underlyingOf(holding);
      if (underlying) heldUnderlyings.add(underlying);
    }
    for (const operation of operations) heldUnderlyings.add(operation.underlying);
    marks.push({
      session,
      cash,
      equity: valuation.value.totals.equity,
      heldUnderlyings,
      pendingSettlement,
    });
  }

  const equities = marks.map((mark) => mark.equity);
  const dd = drawdowns(equities);
  const points: EquityCurvePoint[] = marks.map((mark, index) => ({
    session: mark.session.date,
    equity: mark.equity as Centavos,
    cash: mark.cash as Centavos,
    pnl: (mark.equity - input.startingCashCentavos) as Centavos,
    drawdown: dd[index] ?? ("0.000000" as DecimalString),
  }));

  const start = equities[0] ?? input.startingCashCentavos;
  const previousOf = previousSessions(view.calendar);
  const cdi = cdiBenchmark(
    start,
    marks.map((mark) =>
      cdiRatesInto(input.cdiPoints, mark.session, previousOf.get(mark.session.date)),
    ),
  );
  const ibov = ibovBenchmark(
    start,
    marks.map(
      (mark) =>
        candleAt(candles, input.benchmark, mark.session.date, mark.session.close)?.close ?? null,
    ),
  );

  return {
    ok: true,
    curve: {
      points,
      benchmarks: { cdi: cdi as Centavos[] | null, ibov: ibov as Centavos[] | null },
      splitWarnings: splitWarnings(previousOf, candles, marks, input.corporateActions),
      pendingSettlement: marks
        .filter((mark) => mark.pendingSettlement)
        .map((mark) => mark.session.date),
    },
  };
}

function splitWarnings(
  previousOf: ReadonlyMap<string, TradingSession>,
  candles: ReadonlyMap<string, readonly Candle[]>,
  marks: readonly SessionMark[],
  corporateActions: ReadonlyMap<string, readonly CorporateActionFactor[]>,
): SplitWarning[] {
  const warnings: SplitWarning[] = [];
  for (const { session, heldUnderlyings } of marks) {
    const previous = previousOf.get(session.date);
    if (!previous) continue;
    for (const underlying of [...heldUnderlyings].sort()) {
      const close = candleAt(candles, underlying, session.date, session.close);
      const prior = candleAt(candles, underlying, previous.date, session.close);
      if (!close || !prior || new Decimal(prior.close).lte(0)) continue;
      const move = new Decimal(close.close).div(prior.close).sub(1).abs();
      const hasFactor = (corporateActions.get(underlying) ?? []).some(
        (factor) => factor.exDate === session.date,
      );
      if (move.gt(SPLIT_WARNING_MOVE) && !hasFactor) {
        warnings.push({ ticker: underlying, session: session.date });
      }
    }
  }
  return warnings;
}
