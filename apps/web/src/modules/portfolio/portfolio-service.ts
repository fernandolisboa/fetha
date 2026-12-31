import { Decimal } from "decimal.js";
import {
  decimalStringSchema,
  optionRightSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
  type Centavos,
  type Instant,
  type RiskProfile,
  type SessionDate,
} from "@fetha/contracts";
import {
  engine,
  type CorporateActionFactor,
  type Greeks,
  type LegValuation,
  type MarketView,
  type OperationPricing,
  type OperationValuation,
  type PortfolioValuation,
  type Result,
  type SettlementProposal,
} from "@fetha/engine";

import type { Database, Transaction } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import {
  buildOperationMarketView,
  buildPortfolioMarketView,
  corporateActionFactorsForUnderlying,
  distributionsForTickers,
  firstClosesFrom,
  isSeriesExpired,
  optionSeriesForFills,
  seriesFactsOf,
  seriesKey,
  tradingSessionForDate,
  type CashDistributionRecord,
} from "@/modules/market-data";

import {
  cashCentavos,
  cashEntriesCentavos,
  holdingKey,
  type Holding,
  type LedgerFill,
} from "./bookkeeping";
import { CashEntriesRepository } from "./cash-entries-repository";
import {
  factorsByFill,
  factorsVisibleAt,
  rollHoldings,
  underlyingBySeries,
  unpaidFractions,
  type Fraction,
} from "./corporate-action-basis";
import { ledgerBasis } from "./operation-correction";
import {
  creditPaperDistributions,
  paperCreditsCentavos,
  type PaperDistributionCredit,
} from "./paper-distributions";
import {
  creditPaperFractions,
  type FirstCloseFrom,
  type PaperFractionCredit,
} from "./paper-fractions";
import {
  heldExpiry,
  planOperation,
  toEngineOperation,
  type GroupRefusal,
  type OperationState,
  type SeriesByHolding,
  type SeriesFacts,
} from "./operation-plan";
import { entryPayoff, type EntryPayoff } from "./entry-payoff";
import {
  entrySourceFor,
  parseFillAmounts,
  resolveFillInstrument,
  type RawFillInput,
  type ResolveFillInstrumentInput,
  isBlankAmount,
} from "./fill-validation";
import {
  PortfolioRepository,
  type FillRecord,
  type NewFill,
  type OperationRecord,
} from "./portfolio-repository";
import { riskProfileFor, startingCashFor } from "./portfolio-capital";
import type { PortfolioRef } from "./portfolios-repository";
import type { CashEntryKind } from "./schema";
import { RecordedRepeats, type RepeatRefusal } from "./recorded-repeats";
import { NO_ANSWERS, type RepeatAnswers } from "./repeat-answers";
import { RiskProfileRepository } from "./risk-profile-repository";
import { legSeriesOf } from "./operation-legs";
import { coveringShares, type CoveringShares } from "./covering-shares";
import { realizedResultOf, type RealizedResult } from "./realized-result";
import { closingQuantities, legsAsRecorded } from "./settlement-plan";

export interface PositionRow {
  holding: Holding;
  series: SeriesFacts | null;
  valuation: PortfolioValuation["positions"][number] | null;
  fairValue: LegValuation["fairValue"];
  // An event on this holding could not be applied; the figures above are as recorded.
  corporateActionNormalizationSkipped: boolean;
}

export interface PendingSettlement {
  operation: OperationRecord;
  state: OperationState;
  fillIds: string[];
  // What the dialog was computed from: a confirmation sends it back.
  basis: string;
  proposal: SettlementProposal | null;
  // #282: the count each option leg closes at (`closingQuantities`), which the dialog shows and
  // the confirm action checks against; null when a corrupt factor leaves no storable count.
  closingQuantities: Record<string, number> | null;
  strikes: Record<string, string>;
}

export interface OperationRow {
  operation: OperationRecord;
  state: OperationState | null;
  heldExpiry: SessionDate | null;
  valuation: OperationValuation | null;
  entryPayoff: EntryPayoff;
  pendingSettlement: boolean;
  // Strike, right and expiry of each open option leg, by ticker, from the series reference data.
  legSeries: Record<string, SeriesFacts>;
  // Null while the operation is open or has no fills.
  realized: RealizedResult | null;
  coveringShares: CoveringShares;
}

export interface ExpiredHolding {
  holding: Holding;
  fillIds: string[];
}

export type PortfolioDistribution = Omit<PaperDistributionCredit, "kind"> & {
  kind: PaperDistributionCredit["kind"] | CashEntryKind;
};

export interface PortfolioReadModel {
  at: Instant;
  portfolio: PortfolioRef;
  // The profile as this portfolio reads it: a paper portfolio's limits are fractions of its own
  // starting cash (docs/adr/0085 "Risk limits").
  riskProfile: RiskProfile | null;
  cash: number;
  valuation: Result<PortfolioValuation> | null;
  greeks: Greeks | null;
  positions: PositionRow[];
  unknownSeries: Holding[];
  expiredHoldings: ExpiredHolding[];
  operations: OperationRow[];
  pendingSettlements: PendingSettlement[];
  fills: FillRecord[];
  // Proventos credited to this portfolio, real (imported) or paper (derived), for the Carteira
  // "Proventos" panel (docs/adr/0091).
  distributions: PortfolioDistribution[];
  // Fractions a split or bonus left out of the holdings and no credit has paid yet (#564): an
  // imported auction credit, or for a paper portfolio the derived one (#567).
  pendingFractions: Fraction[];
}

// Everything `seriesByHolding` reads off a fill: a stored `FillRecord` or a not-yet-inserted
// `NewFill` share exactly this shape, so `recordFillsAsOperation` resolves series facts for a
// fresh set of fills without faking a `FillRecord` (review round 2, #381).
type SeriesLookupFill = Pick<FillRecord, "ticker" | "assetClass" | "expiry" | "session">;

// Facts for every option fill's series, keyed by `holdingKey(ticker,
// expiry)`: the expiry resolved when the fill was written (ADR-0021 item 3).
export async function seriesByHolding(
  db: Database,
  fills: readonly SeriesLookupFill[],
): Promise<Map<string, SeriesFacts>> {
  const optionFills = fills.filter((fill) => fill.assetClass === "option" && fill.expiry);
  const resolved = await optionSeriesForFills(db, optionFills);
  const facts = new Map<string, SeriesFacts>();
  for (const fill of optionFills) {
    const series = resolved.get(seriesKey(fill.ticker, fill.session));
    if (!series || series.expiry !== fill.expiry) {
      continue;
    }
    facts.set(holdingKey(fill.ticker, fill.expiry), {
      underlying: tickerSchema.parse(series.underlying),
      right: optionRightSchema.parse(series.right),
      strike: decimalStringSchema.parse(series.strike),
      expiry: sessionDateSchema.parse(series.expiry),
    });
  }
  return facts;
}

async function expiredBy(
  db: Database,
  expiries: readonly SessionDate[],
  at: Instant,
): Promise<Set<SessionDate>> {
  const expired = new Set<SessionDate>();
  const atDate = new Date(at);
  await Promise.all(
    [...new Set(expiries)].map(async (expiry) => {
      const session = await tradingSessionForDate(db, expiry);
      if (isSeriesExpired(expiry, session?.close, atDate)) {
        expired.add(expiry);
      }
    }),
  );
  return expired;
}

// The open operations `maxOpenOperations` counts, the same set the dashboard
// marks: one whose expiry session has closed is pending settlement, not open
// risk (ADR-0021 item 5). One left open with no legs counts on purpose: its
// options may still be open (#529). `excludeOperationId` leaves a held operation being
// re-priced out of its own count: `priceOperation` already adds the priced
// operation on top of this count (packages/engine/src/internal/price-operation.ts),
// so counting it twice would reach a false `maxOpenOperations` breach.
export async function countLiveOpenOperations(
  db: Database,
  user: ScopedUser,
  portfolio: PortfolioRef,
  at: Instant,
  excludeOperationId?: string,
): Promise<number> {
  const open = (await new PortfolioRepository(db, user, portfolio).listOperations()).filter(
    (operation) => operation.status === "open" && operation.id !== excludeOperationId,
  );
  const expired = await expiredBy(
    db,
    open.flatMap((operation) => (operation.expiry ? [operation.expiry] : [])),
    at,
  );
  return open.filter((operation) => !operation.expiry || !expired.has(operation.expiry)).length;
}

export async function hasExpired(db: Database, expiry: SessionDate, at: Instant): Promise<boolean> {
  return (await expiredBy(db, [expiry], at)).has(expiry);
}

function stateOf(
  fills: readonly LedgerFill[],
  series: SeriesByHolding,
  corporateActionsByUnderlying: ReadonlyMap<string, readonly CorporateActionFactor[]>,
  asOf: SessionDate,
): OperationState | null {
  const plan = planOperation(fills, series, corporateActionsByUnderlying, asOf);
  return plan.ok ? plan.state : null;
}

function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

// One batched lookup per distinct underlying (#271), shared by every path that nets fills into
// legs or holdings (held-operations.ts's own open-operation plans included) so none of them
// resolves a corporate action's factors a second, possibly inconsistent way.
export async function corporateActionsByUnderlying(
  db: Database,
  underlyings: Iterable<string | null | undefined>,
): Promise<Map<string, CorporateActionFactor[]>> {
  const tickers = [...new Set([...underlyings].filter(isDefined))];
  const lists = await Promise.all(
    tickers.map((ticker) => corporateActionFactorsForUnderlying(db, ticker)),
  );
  return new Map(tickers.map((ticker, index) => [ticker, lists[index] ?? []]));
}

// The view is built at the expiry session's close, the instant the engine
// settles at, so the reused ticker resolves to the cycle that expired.
export async function proposeSettlementFor(
  db: Database,
  id: string,
  state: OperationState,
  expiry: SessionDate,
  rolledFromOperationId: string | null = null,
): Promise<SettlementProposal | null> {
  const session = await tradingSessionForDate(db, expiry);
  if (!session) {
    return null;
  }
  const view = await buildOperationMarketView(db, state.underlying, session.close);
  const proposal = await engine.proposeSettlement({
    view,
    // An option leg never rolls past its own expiry, and the engine refuses an operation opened
    // after the expiry it settles.
    operation: toEngineOperation(
      id,
      { ...state, basisAt: state.basisAt < expiry ? state.basisAt : expiry },
      rolledFromOperationId,
    ),
  });
  return proposal.ok ? proposal.value : null;
}

async function priceOneLeg(
  view: MarketView,
  at: Instant,
  holding: Holding,
  series: SeriesByHolding,
): Promise<Result<OperationPricing> | null> {
  const facts = series.get(holdingKey(holding.ticker, holding.expiry));
  if (holding.assetClass !== "option" || !facts) {
    return null;
  }
  const quantity = holding.position.quantity;
  return engine.priceOperation({
    view,
    at,
    legs: [
      {
        role: facts.right,
        side: quantity > 0 ? "buy" : "sell",
        ticker: holding.ticker,
        quantity: quantitySchema.parse(Math.abs(quantity)),
      },
    ],
  });
}

// `markToMarket` leaves option positions out of its greeks (ADR-0013 #26 addendum); an option
// held outside any operation is added here from its own one-leg pricing, so the totals cover
// every open option exactly once.
function addGreeks(all: readonly Greeks[]): Greeks {
  const sum = (key: keyof Greeks) =>
    decimalStringSchema.parse(
      all.reduce((acc, greeks) => acc.add(greeks[key]), new Decimal(0)).toFixed(6),
    );
  return {
    delta: sum("delta"),
    gamma: sum("gamma"),
    theta: sum("theta"),
    vega: sum("vega"),
    rho: sum("rho"),
  };
}

// Everything the portfolio page reads for one portfolio, valued by the engine at `at`
// (ADR-0021 items 3, 5 and 6; docs/adr/0085).
// Every dated distribution of a stock the ledger ever held: what a paper portfolio is credited
// from, read once by `loadPortfolio` and by the equity curve alike.
export async function datedDistributionsOfStocks(
  db: Database,
  fills: readonly LedgerFill[],
): Promise<CashDistributionRecord[]> {
  const stockTickers = [
    ...new Set(fills.filter((fill) => fill.assetClass === "stock").map((fill) => fill.ticker)),
  ];
  if (stockTickers.length === 0) return [];
  return (await distributionsForTickers(db, stockTickers)).filter(
    (distribution) => distribution.paymentDate !== null,
  );
}

export async function firstCloseLookup(
  db: Database,
  fractions: readonly Fraction[],
): Promise<FirstCloseFrom> {
  const rows = await firstClosesFrom(
    db,
    fractions.map(({ ticker, exDate }) => ({ ticker, from: exDate })),
  );
  const closes = new Map(
    rows.map((row) => [
      `${row.ticker}|${row.from}`,
      { session: row.session, asOf: nowInstant(row.asOf), close: row.close },
    ]),
  );
  return (ticker, exDate) => closes.get(`${ticker}|${exDate}`) ?? null;
}

export async function derivedPaperCredits(
  db: Database,
  fills: readonly LedgerFill[],
  corporateActions: ReadonlyMap<string, readonly CorporateActionFactor[]>,
  at: Instant,
): Promise<{ distributions: PaperDistributionCredit[]; fractions: PaperFractionCredit[] }> {
  const asOf = todaySaoPauloDate(new Date(at));
  const distributions = creditPaperDistributions(
    fills,
    await datedDistributionsOfStocks(db, fills),
    asOf,
    corporateActions,
  );
  const visible = factorsVisibleAt(corporateActions, at);
  const stockFills = fills.filter((fill) => fill.assetClass === "stock");
  const { fractions } = rollHoldings(stockFills, asOf, (fill) => visible.get(fill.ticker) ?? []);
  return {
    distributions,
    fractions: creditPaperFractions(fractions, await firstCloseLookup(db, fractions), at, visible),
  };
}

export async function loadPortfolio(
  db: Database,
  user: ScopedUser,
  portfolio: PortfolioRef,
  at: Instant,
): Promise<PortfolioReadModel> {
  const repository = new PortfolioRepository(db, user, portfolio);
  const [fills, operations, declaredProfile, cashEntries] = await Promise.all([
    repository.listFills(),
    repository.listOperations(),
    new RiskProfileRepository(db, user).current(),
    new CashEntriesRepository(db, user, portfolio).list(),
  ]);
  const riskProfile = riskProfileFor(portfolio, declaredProfile);
  const series = await seriesByHolding(db, fills);
  const underlyingOfFill = underlyingBySeries(series);
  const corporateActions = await corporateActionsByUnderlying(db, [
    ...operations.map((operation) => operation.underlying),
    ...fills.map(underlyingOfFill),
  ]);
  // A bare position (never grouped into an operation) has no Operation for the engine to rebase
  // at mark time, so each (ticker, expiry) holding is rolled to today's basis here.
  const asOf = todaySaoPauloDate(new Date(at));
  const visibleNow = factorsVisibleAt(corporateActions, at);
  const factorsOfFill = factorsByFill(underlyingOfFill, visibleNow);
  const rolled = rollHoldings(fills, asOf, factorsOfFill);
  const expired = await expiredBy(
    db,
    [
      ...fills.flatMap((fill) => (fill.expiry ? [fill.expiry] : [])),
      ...operations.flatMap((operation) => (operation.expiry ? [operation.expiry] : [])),
    ],
    at,
  );

  const isExpiredSeries = (holding: Holding) =>
    holding.assetClass === "option" &&
    holding.expiry !== null &&
    series.has(holdingKey(holding.ticker, holding.expiry)) &&
    expired.has(holding.expiry);

  const liveHoldings: Holding[] = [];
  const unknownSeries: Holding[] = [];
  for (const holding of rolled.holdings) {
    if (holding.assetClass === "stock") {
      liveHoldings.push(holding);
    } else if (!holding.expiry || !series.has(holdingKey(holding.ticker, holding.expiry))) {
      unknownSeries.push(holding);
    } else if (!isExpiredSeries(holding)) {
      liveHoldings.push(holding);
    }
  }

  // An expired series still held outside any operation: grouping these fills is the way to
  // its settlement (ADR-0021 item 6). One held inside an operation shows as that
  // operation's pending settlement instead.
  const unassigned = fills.filter((fill) => fill.operationId === null);
  const unassignedHoldings = rollHoldings(unassigned, asOf, factorsOfFill).holdings;
  const expiredHoldings: ExpiredHolding[] = unassignedHoldings
    .filter(isExpiredSeries)
    .map((holding) => ({
      holding,
      fillIds: unassigned
        .filter((fill) => fill.ticker === holding.ticker && fill.expiry === holding.expiry)
        .map((fill) => fill.id),
    }));

  const liveOperations: { record: OperationRecord; state: OperationState }[] = [];
  const entryPayoffs = new Map<string, EntryPayoff>();
  const pendingSettlements: PendingSettlement[] = [];
  const stateById = new Map<string, OperationState | null>();
  for (const operation of operations) {
    const operationFills = fills.filter((fill) => fill.operationId === operation.id);
    const state =
      operation.status === "open" ? stateOf(operationFills, series, visibleNow, asOf) : null;
    stateById.set(operation.id, state);
    if (!state) {
      continue;
    }
    if (state.legs.length === 0) {
      // Never sent to the engine. Only a corporate action leaves an open operation without legs,
      // so the payoff must not say market data is missing.
      entryPayoffs.set(operation.id, { kind: "adjusted" });
      continue;
    }
    const openOption = state.legs.some((leg) => leg.role !== "stock");
    if (openOption && state.expiry && expired.has(state.expiry)) {
      const proposal = await proposeSettlementFor(
        db,
        operation.id,
        state,
        state.expiry,
        operation.rolledFromOperationId,
      );
      const closing = proposal
        ? closingQuantities(
            proposal.legs,
            legsAsRecorded(state, state.expiry, visibleNow.get(operation.underlying) ?? []),
          )
        : null;
      pendingSettlements.push({
        operation,
        state,
        fillIds: operationFills.map((fill) => fill.id),
        basis: ledgerBasis(operation, operationFills),
        proposal,
        closingQuantities: closing ? Object.fromEntries(closing) : null,
        strikes: Object.fromEntries(
          state.legs.flatMap((leg) => {
            const facts = state.expiry
              ? series.get(holdingKey(leg.ticker, state.expiry))
              : undefined;
            return facts ? [[leg.ticker, facts.strike]] : [];
          }),
        ),
      });
    } else if (state.openedAt <= todaySaoPauloDate(new Date(at))) {
      // An operation opened after the mark date (a mis-dated imported fill)
      // would make the engine refuse the whole valuation; it stays listed
      // without a mark instead.
      liveOperations.push({ record: operation, state });
    }
  }

  // docs/adr/0091: the real portfolio's derived cash adds every cash entry's own credited
  // amount (the record of what was actually paid); a paper portfolio, with no import of its
  // own, adds the proventos and fraction credits derived from reference data.
  const paper =
    portfolio.kind === "paper" ? await derivedPaperCredits(db, fills, corporateActions, at) : null;
  const distributions: PortfolioDistribution[] = paper
    ? [...paper.distributions, ...paper.fractions]
    : cashEntries.map((entry) => ({
        ticker: entry.ticker,
        kind: entry.kind,
        creditedOn: entry.creditedOn,
        amountCentavos: entry.amountCentavos,
      }));
  const cash = (cashCentavos(startingCashFor(portfolio, declaredProfile), fills) +
    cashEntriesCentavos(cashEntries) +
    (paper ? paperCreditsCentavos(distributions) : 0)) as Centavos;
  const underlyings = [
    ...liveHoldings.map((holding) =>
      holding.assetClass === "stock"
        ? holding.ticker
        : (series.get(holdingKey(holding.ticker, holding.expiry))?.underlying ?? holding.ticker),
    ),
    ...liveOperations.map(({ state }) => state.underlying),
  ];

  let valuation: Result<PortfolioValuation> | null = null;
  let greeks: Greeks | null = null;
  const fairValues = new Map<string, LegValuation["fairValue"]>();
  let seriesInView: MarketView["optionSeries"] = [];
  if (underlyings.length > 0) {
    const view = await buildPortfolioMarketView(db, underlyings, at);
    seriesInView = view.optionSeries;
    valuation = await engine.markToMarket({
      view,
      at,
      positions: liveHoldings.map((holding) => holding.position),
      operations: liveOperations.map(({ record, state }) =>
        toEngineOperation(record.id, state, record.rolledFromOperationId),
      ),
      cash,
      ...(riskProfile ? { riskProfile } : {}),
    });
    const standalone = unassignedHoldings.filter(
      (holding) => holding.assetClass === "option" && !isExpiredSeries(holding),
    );
    const [, , standaloneGreeks] = await Promise.all([
      Promise.all(
        liveOperations.map(async ({ record, state }) => {
          entryPayoffs.set(
            record.id,
            await entryPayoff(
              view,
              at,
              toEngineOperation(record.id, state, record.rolledFromOperationId),
              asOf,
              state.basisAt !== state.openedAt,
            ),
          );
        }),
      ),
      Promise.all(
        liveHoldings.map(async (holding) => {
          const pricing = await priceOneLeg(view, at, holding, series);
          if (pricing?.ok) {
            fairValues.set(holding.ticker, pricing.value.legs[0]?.fairValue ?? null);
          }
        }),
      ),
      Promise.all(standalone.map((holding) => priceOneLeg(view, at, holding, series))),
    ]);
    if (valuation.ok) {
      greeks = addGreeks([
        valuation.value.totals.greeks,
        ...standaloneGreeks.flatMap((pricing) => (pricing?.ok ? [pricing.value.greeks] : [])),
      ]);
    }
  }

  const valued = valuation?.ok ? valuation.value : null;
  return {
    at,
    portfolio,
    riskProfile,
    cash,
    valuation,
    greeks,
    positions: liveHoldings.map((holding) => ({
      holding,
      series: holding.expiry
        ? (series.get(holdingKey(holding.ticker, holding.expiry)) ?? null)
        : null,
      valuation:
        valued?.positions.find((entry) => entry.position.ticker === holding.ticker) ?? null,
      fairValue: fairValues.get(holding.ticker) ?? null,
      corporateActionNormalizationSkipped: rolled.refused.has(
        holdingKey(holding.ticker, holding.expiry),
      ),
    })),
    unknownSeries,
    expiredHoldings,
    operations: operations.map((operation) => {
      const state = stateById.get(operation.id) ?? null;
      const operationFills = fills.filter((fill) => fill.operationId === operation.id);
      const factors = corporateActions.get(operation.underlying) ?? [];
      const realized =
        operation.status === "open" ? null : realizedResultOf(operationFills, operation, factors);
      const inForce = seriesFactsOf(
        (state?.legs ?? []).map((leg) => ({ leg })),
        seriesInView,
        at,
      );
      return {
        operation,
        state,
        // No plan (an unknown series) means no held expiry either: the
        // decision action refuses that operation anyway.
        heldExpiry: state ? heldExpiry(state) : null,
        valuation: valued?.operations.find((entry) => entry.operation.id === operation.id) ?? null,
        entryPayoff: entryPayoffs.get(operation.id) ?? { kind: "unpriced" },
        pendingSettlement: pendingSettlements.some(
          (pending) => pending.operation.id === operation.id,
        ),
        legSeries: Object.fromEntries(
          (state?.legs ?? []).flatMap((leg) => {
            const facts = legSeriesOf(leg.ticker, state?.expiry ?? null, inForce, series);
            return facts ? [[leg.ticker, facts]] : [];
          }),
        ),
        realized,
        coveringShares: coveringShares({
          operation,
          fills: operationFills,
          // A closed row carries no state; only its cover needs the plan.
          state:
            operation.status === "closed"
              ? stateOf(operationFills, series, visibleNow, asOf)
              : state,
          factors,
          expired,
        }),
      };
    }),
    pendingSettlements,
    fills,
    distributions,
    pendingFractions: unpaidFractions(rolled.fractions, paper ? paper.fractions : cashEntries),
  };
}

function underlyingOfNewFill(fill: SeriesLookupFill, series: SeriesByHolding): string | null {
  return fill.assetClass === "stock"
    ? fill.ticker
    : (series.get(holdingKey(fill.ticker, fill.expiry))?.underlying ?? null);
}

export type RecordFillsAsOperationResult =
  | { ok: true; operationId: string }
  | {
      ok: false;
      reason:
        | "invalid_input"
        | "not_a_session"
        | "unknown_instrument"
        | "index_stock_leg"
        | "fills_unavailable"
        | "operation_unavailable"
        | "mixed_backdated"
        | GroupRefusal;
    };

export type RecordTypedFillsResult =
  RecordFillsAsOperationResult | { ok: false; reason: "costs_required" } | RepeatRefusal;

// Portfolio's one entry point for turning a user's own raw leg input — ticker, side, quantity,
// and each price/costs still as the pt-BR string the user typed — into one new operation (review
// round 2, #381): validates every leg the same way `recordFillAction` validates its own one fill
// (`resolveFillInstrument`, so a stock leg gets the same unknown-instrument and market-index
// checks an option leg's series lookup already gave it, never a caller's own guess at asset
// class), then resolves series and corporate-action facts, inserts the fills and groups them into
// a new operation, all inside the caller's own transaction. "Executei" is the only caller today,
// and it reaches none of `PortfolioRepository`, `planOperation`, `seriesByHolding` or
// `resolveFillInstrument` directly anymore — this function is the seam.
export async function recordFillsAsOperation(
  db: Database,
  tx: Transaction,
  user: ScopedUser,
  portfolio: PortfolioRef,
  session: SessionDate,
  rawFills: readonly RawFillInput[],
  answers: RepeatAnswers = NO_ANSWERS,
): Promise<RecordTypedFillsResult> {
  const parsed: ResolveFillInstrumentInput[] = [];
  for (const rawFill of rawFills) {
    // The one caller books real fills, where a blank cost is unknown, not zero (ADR-0021).
    if (isBlankAmount(rawFill.costs)) return { ok: false, reason: "costs_required" };
    const amounts = parseFillAmounts(rawFill);
    if (!amounts) return { ok: false, reason: "invalid_input" };
    parsed.push({ ...rawFill, ...amounts });
  }
  const validated = await validatedNewFills(db, portfolio, session, parsed);
  if (!validated.ok) return validated;
  const repeats = new RecordedRepeats(db, user, portfolio);
  const checked = await repeats.check(tx, validated.fills, answers, "operation");
  if (!checked.ok) return checked;
  const grouped = await groupNewFillsAsOperation(db, tx, user, portfolio, checked.fills);
  if (grouped.ok) await repeats.replace(tx, checked.replacement);
  return grouped;
}

// `recordFillsAsOperation` past the parsing of the user's own strings: "Simular" (docs/adr/0085)
// starts from the engine's reference close and the cost model's costs, already typed.
export async function recordParsedFillsAsOperation(
  db: Database,
  tx: Transaction,
  user: ScopedUser,
  portfolio: PortfolioRef,
  session: SessionDate,
  inputs: readonly ResolveFillInstrumentInput[],
): Promise<RecordFillsAsOperationResult> {
  const validated = await validatedNewFills(db, portfolio, session, inputs);
  if (!validated.ok) return validated;
  return groupNewFillsAsOperation(db, tx, user, portfolio, validated.fills);
}

export interface BackdatedFillInput {
  session: SessionDate;
  fill: ResolveFillInstrumentInput;
}

// docs/adr/0092 "Backdated fills": entry and exit fills of one simulation, each on its own past
// session, written as `paper_backdated` and grouped into one operation inside the caller's
// transaction. The caller has already checked every session against the calendar.
export async function recordBackdatedFillsAsOperation(
  db: Database,
  tx: Transaction,
  user: ScopedUser,
  portfolio: PortfolioRef,
  inputs: readonly BackdatedFillInput[],
): Promise<RecordFillsAsOperationResult> {
  if (portfolio.kind !== "paper") return { ok: false, reason: "invalid_input" };
  const newFills: NewFill[] = [];
  for (const { session, fill } of inputs) {
    const resolved = await resolveFillInstrument(db, session, fill, "paper_backdated");
    if (!resolved.ok) return resolved;
    newFills.push(resolved.fill);
  }
  return groupNewFillsAsOperation(db, tx, user, portfolio, newFills);
}

async function groupNewFillsAsOperation(
  db: Database,
  tx: Transaction,
  user: ScopedUser,
  portfolio: PortfolioRef,
  newFills: readonly NewFill[],
): Promise<RecordFillsAsOperationResult> {
  if (newFills.length === 0) {
    return { ok: false, reason: "fills_unavailable" };
  }
  const series = await seriesByHolding(db, newFills);
  const corporateActions = await corporateActionsByUnderlying(
    db,
    newFills.map((fill) => underlyingOfNewFill(fill, series)),
  );
  const repository = new PortfolioRepository(db, user, portfolio);
  const { ids } = await repository.insertFills(newFills, tx);
  return repository.group(
    null,
    ids,
    (fillRows) => {
      const plan = planOperation(fillRows, series, corporateActions);
      if (!plan.ok) return plan;
      const { underlying, expiry, openedAt, status, closedAt } = plan.state;
      return { ok: true, state: { underlying, expiry, openedAt, status, closedAt } };
    },
    tx,
  );
}

type ValidatedNewFills =
  | { ok: true; fills: NewFill[] }
  | {
      ok: false;
      reason:
        | "invalid_input"
        | "not_a_session"
        | "unknown_instrument"
        | "index_stock_leg"
        | "fills_unavailable";
    };

async function validatedNewFills(
  db: Database,
  portfolio: PortfolioRef,
  session: SessionDate,
  inputs: readonly ResolveFillInstrumentInput[],
): Promise<ValidatedNewFills> {
  if (inputs.length === 0) {
    return { ok: false, reason: "fills_unavailable" };
  }
  if (session > todaySaoPauloDate()) {
    return { ok: false, reason: "invalid_input" };
  }
  // A fill dated on a day the market has not opened yet (recordFillAction's own guard): it would
  // open an operation after the mark session, which the engine refuses outright.
  const tradingSession = await tradingSessionForDate(db, session);
  if (!tradingSession || new Date(tradingSession.open) > new Date(nowInstant())) {
    return { ok: false, reason: "not_a_session" };
  }
  const fills: NewFill[] = [];
  for (const input of inputs) {
    const resolved = await resolveFillInstrument(db, session, input, entrySourceFor(portfolio));
    if (!resolved.ok) return resolved;
    fills.push(resolved.fill);
  }
  return { ok: true, fills };
}

export type RecordStandaloneFillsResult =
  { ok: true; ids: string[] } | Extract<ValidatedNewFills, { ok: false }> | RepeatRefusal;

// Every hand-recorded write outside an operation: the imported fills that look like the same
// trades are asked about first (ADR-0021).
export async function insertRecordedFills(
  db: Database,
  tx: Transaction,
  user: ScopedUser,
  portfolio: PortfolioRef,
  newFills: readonly NewFill[],
  answers: RepeatAnswers = NO_ANSWERS,
): Promise<{ ok: true; ids: string[] } | RepeatRefusal> {
  const repeats = new RecordedRepeats(db, user, portfolio);
  const checked = await repeats.check(tx, newFills, answers, "standalone");
  if (!checked.ok) return checked;
  const { ids } = await new PortfolioRepository(db, user, portfolio).insertFills(checked.fills, tx);
  await repeats.replace(tx, checked.replacement);
  return { ok: true, ids };
}

// Fills that form no operation (docs/adr/0093: a rebalance spans several underlyings), validated
// exactly as `recordParsedFillsAsOperation` validates its own, inside the caller's transaction.
export async function recordStandaloneFills(
  db: Database,
  tx: Transaction,
  user: ScopedUser,
  portfolio: PortfolioRef,
  session: SessionDate,
  inputs: readonly ResolveFillInstrumentInput[],
  answers: RepeatAnswers = NO_ANSWERS,
): Promise<RecordStandaloneFillsResult> {
  const validated = await validatedNewFills(db, portfolio, session, inputs);
  if (!validated.ok) return validated;
  return insertRecordedFills(db, tx, user, portfolio, validated.fills, answers);
}
