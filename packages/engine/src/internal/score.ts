import Decimal from "decimal.js";
import type {
  Centavos,
  CostModel,
  DecimalString,
  Instant,
  SessionDate,
  Ticker,
} from "@fetha/contracts";
import type {
  EngineError,
  Fill,
  LegValuation,
  MarketView,
  Note,
  Operation,
  OperationLeg,
  PnlScore,
  Result,
  Score,
  ScoreInput,
  Side,
  ThesisScore,
  TradingSession,
} from "../api";
import { batchTruncationReport } from "./batch-truncation";
import { sessionAtOrBefore, sessionByDate, sortedCalendar } from "./calendar";
import {
  CENTAVOS_PER_REAL,
  PRICE_SCALE,
  RATIO_SCALE,
  parseDecimal,
  toDecimalString,
} from "./decimal";
import { evaluateStrategy as computeEvaluateStrategy } from "./evaluate-strategy";
import { fillCosts, isSafeCentavosAmount, resolveFillOpportunity } from "./fill-pricing";
import { invalidInput, err } from "./errors";
import { assertPresent, invariant } from "./invariant";
import { isAfter, isAtOrBefore } from "./instant";
import type { ResolvedMarketPrice } from "./option-pricing";
import { resolveOptionStrike } from "./option-strike";
import { computePayoffProfile, firstLegPastCentavosBound, type PricedLeg } from "./price-operation";
import { resolvePriceFactor } from "./price-factor";
import type { ProvenanceBase } from "./provenance";
import { proposeSettlement as computeProposeSettlement } from "./propose-settlement";
import {
  OPTION_STRIKE_DERIVED_NOTE,
  OPTION_STRIKE_UNCONFIRMED_NOTE,
  pushNoteOnce,
  STALE_MARK_RESCALED_ACROSS_CORPORATE_ACTION_NOTE,
  STRIKE_ADJUSTMENT_CODES,
} from "./notes";
import { resolveLegMarketPrice, resolveUnderlyingSpot } from "./resolve-market-price";
import { toCentavos, toQuantity } from "./scalars";
import {
  rebaseQuantity,
  rescaleStalePrice,
  splitFactorProduct,
  visibleFactorsFor,
  type SplitFactorResult,
} from "./split-factor";
import { validateOperationCoherence } from "./operation-coherence";
import { validateViewIntegrity } from "./validate-view-integrity";
import { latestVisible } from "./visible";

function opposite(side: Side): Side {
  return side === "buy" ? "sell" : "buy";
}

function sign(side: Side): 1 | -1 {
  return side === "buy" ? 1 : -1;
}

function legKind(leg: OperationLeg): "stock" | "option" {
  return leg.role === "stock" ? "stock" : "option";
}

// A leg with no visible price is never silently marked at its own entry price (that would
// report a fabricated zero P&L as if it were real): both the
// taken-operation mark and the counterfactual mark refuse instead, naming the ticker and the
// collection (`candles` for a stock leg, `optionPrices` for an option leg) the nightly job's
// retry needs.
function noMarketPriceError(
  ticker: Ticker,
  kind: "stock" | "option",
  horizonSession: TradingSession,
): EngineError {
  return {
    code: "insufficient_data",
    needed: {
      from: horizonSession.open,
      to: horizonSession.close,
      instruments: [ticker],
      timeframes: ["D1"],
      collections: [kind === "stock" ? "candles" : "optionPrices"],
    },
  };
}

const NO_OPERATION_NOTE: Note = {
  code: "no_operation",
  message: "no operation to score against; only the thesis claim contributes (ADR-0014 Q46)",
};
const NO_THESIS_CLAIM_NOTE: Note = {
  code: "no_thesis_claim",
  message: "no thesis claim recorded; the journal shows this thesis as unscored",
};
const UNBOUNDED_MAX_LOSS_NOTE: Note = {
  code: "unbounded_max_loss",
  message: "the operation's max loss is unbounded; normalizedPnl is not computed",
};
const ZERO_MAX_LOSS_NOTE: Note = {
  code: "zero_max_loss",
  message: "the operation's max loss is zero; there is nothing to normalize pnl by",
};
const MISSED_ENTRY_NOTE: Note = {
  code: "missed_entry",
  message:
    "no fill opportunity for the untaken operation before the horizon; counterfactualPnl is null",
};

// A leg marked at a session earlier than the one it is being marked to (`resolveLegMarketPrice`'s
// own `stale` flag, ADR-0014 Q42) is still a valid mark, but the score should say so rather than
// let a carried-forward price pass as a fresh one: reuses the `stale_price`
// `NoteCode` markToMarket already uses for the same situation, with the ticker and session named
// since a score can mark several legs across several calls.
function staleMarkNote(ticker: Ticker, session: SessionDate): Note {
  return {
    code: "stale_price",
    message: `${ticker} marked at its last trade on ${session} (ADR-0014 Q42), not a fresh price for the horizon`,
  };
}

// ADR-0014 Q51: `Operation.legs` stay nominal at every step, so every leg's own effective
// share count and effective entry price are rebased by the product of every split/reverse-split
// factor visible at `at` between the operation's `openedAt` and `through` (mark-to-market's own
// `rebasedLegs`), keyed on the operation's own `underlying` for every leg — stock and option
// alike.
function legSplitFactor(
  view: MarketView,
  underlying: string,
  openedAt: SessionDate,
  through: SessionDate,
  at: Instant,
): SplitFactorResult {
  return splitFactorProduct(
    visibleFactorsFor(view.corporateActions, underlying, at),
    openedAt,
    through,
  );
}

// Issue #273's same gap, in this file's own horizon-mark path (`markLegsToHorizon`,
// `settlementPnl`'s "kept" branch): a carried-forward mark can predate a corporate-action ex-date
// the leg's own `effectiveEntry`/`effectiveQuantity` already rebase across, so it is rescaled by
// the shared `rescaleStalePrice` over the same visible factors `legSplitFactor` reads. Issue #279:
// a rescale is reported with the same note `runBacktest` emits, not only the generic stale one.
function rescaleStaleMark(
  view: MarketView,
  underlying: string,
  resolved: ResolvedMarketPrice,
  through: SessionDate,
  at: Instant,
  notes: Note[],
): { ok: true; value: Decimal } | { ok: false; error: EngineError } {
  const rescaled = rescaleStalePrice(
    visibleFactorsFor(view.corporateActions, underlying, at),
    parseDecimal(resolved.value),
    resolved.stale?.session ?? null,
    through,
  );
  if (!rescaled.ok) return rescaled;
  if (rescaled.value.rescaled)
    pushNoteOnce(notes, STALE_MARK_RESCALED_ACROSS_CORPORATE_ACTION_NOTE);
  return { ok: true, value: rescaled.value.price };
}

function dummyValuation(leg: OperationLeg): LegValuation {
  return {
    leg: { role: leg.role, side: leg.side, ticker: leg.ticker, quantity: leg.quantity },
    price: null,
    priceSource: null,
    stale: null,
    fairValue: null,
    impliedVolatility: null,
    volatilitySource: null,
    greeks: null,
    timeToExpiryYears: null,
    notes: [],
  };
}

function buildEntryPricedLegs(
  view: MarketView,
  at: Instant,
  underlying: Ticker,
  openedAt: SessionDate,
  through: SessionDate,
  legs: readonly OperationLeg[],
  expiry: SessionDate | null,
):
  | { ok: true; value: PricedLeg[]; legIndexes: number[]; notes: Note[] }
  | { ok: false; error: EngineError } {
  const priced: PricedLeg[] = [];
  const legIndexes: number[] = [];
  // a max loss built on a derived or unconfirmed
  // strike is flagged here too, not only once the operation has actually settled — the same two
  // notes `propose-settlement.ts`'s own forwarding uses, deduplicated so several legs sharing
  // the same adjustment do not repeat the note.
  let anyDerived = false;
  let anyUnconfirmed = false;
  for (const [legIndex, leg] of legs.entries()) {
    // An option leg ceases to exist at its own listed expiry (// the same cap mark-to-market.ts already applies): a corporate action ex-dated after it
    // rebases whatever stock position an exercise or assignment produced, never this leg's own
    // quantity. A stock leg has no expiry of its own and rebases all the way to `through`.
    const legThrough =
      leg.role !== "stock" && expiry !== null && expiry < through ? expiry : through;
    const factorResult = legSplitFactor(view, underlying, openedAt, legThrough, at);
    if (!factorResult.ok) return factorResult;
    const rebased = rebaseQuantity(leg.quantity, factorResult);
    const effectiveQuantity = rebased.quantity.floor().toNumber();
    // A factor large enough to dissolve a leg below one effective unit (stock or option alike,
    // #69 part 2) excludes it from this payoff's legs rather than aborting the whole call.
    if (effectiveQuantity <= 0) continue;
    if (!Number.isSafeInteger(effectiveQuantity)) {
      return {
        ok: false,
        error: invalidInput(
          `operation.legs[${String(legIndex)}]`,
          "a corporate-action factor produces a non-integer-safe effective quantity for this leg",
        ),
      };
    }
    const effectiveLeg: OperationLeg = {
      ...leg,
      quantity: toQuantity(effectiveQuantity),
      entryPrice: toDecimalString(
        parseDecimal(leg.entryPrice).mul(rebased.priceFactor),
        PRICE_SCALE,
      ),
    };
    if (leg.role === "stock") {
      legIndexes.push(legIndex);
      priced.push({
        valuation: dummyValuation(effectiveLeg),
        strike: null,
        premiumPerUnit: parseDecimal(effectiveLeg.entryPrice),
        priceFactor: new Decimal(1),
        model: null,
      });
      continue;
    }
    // option-strike.ts caps its own window at the series' own expiry internally, so `through`
    // (never `legThrough`) is passed here — the same uncapped `atSession` every other caller
    // passes, relying on that internal cap rather than re-deriving it.
    const resolvedStrike = resolveOptionStrike(view, leg.ticker, underlying, through, at);
    if (!resolvedStrike.ok) return { ok: false, error: resolvedStrike.error };
    if (resolvedStrike.value.adjustment === "derived") anyDerived = true;
    if (resolvedStrike.value.adjustment === "unconfirmed") anyUnconfirmed = true;
    const priceFactorResult = resolvePriceFactor(
      resolvedStrike.value.series.priceFactor,
      `operation.legs[${String(legIndex)}].priceFactor`,
    );
    if (!priceFactorResult.ok) return { ok: false, error: priceFactorResult.error };
    legIndexes.push(legIndex);
    priced.push({
      valuation: dummyValuation(effectiveLeg),
      strike: resolvedStrike.value.strike,
      premiumPerUnit: parseDecimal(effectiveLeg.entryPrice),
      priceFactor: priceFactorResult.value,
      model: null,
    });
  }
  const notes: Note[] = [];
  if (anyDerived) notes.push(OPTION_STRIKE_DERIVED_NOTE);
  if (anyUnconfirmed) notes.push(OPTION_STRIKE_UNCONFIRMED_NOTE);
  return { ok: true, value: priced, legIndexes, notes };
}

function computeOperationMaxLoss(
  view: MarketView,
  at: Instant,
  horizonSession: SessionDate,
  operation: Operation,
): { ok: true; value: Centavos | "unbounded"; notes: Note[] } | { ok: false; error: EngineError } {
  const spot = resolveUnderlyingSpot(view, operation.underlying, at);
  if (!spot)
    return { ok: false, error: { code: "missing_instrument", ticker: operation.underlying } };
  const legsResult = buildEntryPricedLegs(
    view,
    at,
    operation.underlying,
    operation.openedAt,
    horizonSession,
    operation.legs,
    operation.expiry,
  );
  if (!legsResult.ok) return legsResult;
  const overflowingLeg = firstLegPastCentavosBound(legsResult.value, spot);
  if (overflowingLeg !== null) {
    return {
      ok: false,
      error: invalidInput(
        `operation.legs[${String(legsResult.legIndexes[overflowingLeg])}]`,
        "a corporate-action factor makes this leg's max loss overflow a safe integer of centavos",
      ),
    };
  }
  const { maxLoss } = computePayoffProfile(legsResult.value, spot);
  return { ok: true, value: maxLoss, notes: legsResult.notes };
}

type LegClosure = { legIndex: number; closed: number };
type FillMatch = { closures: LegClosure[]; legIndexByFillIndex: number[] };

// A fill is matched to the leg it closes by ticker AND side: matching
// by ticker alone cannot tell two legs on the same ticker but opposite sides apart (a covered
// combination), and two legs that share both ticker and side make the match ambiguous — the
// fill could be closing either one, so it is refused rather than guessed.
function validateAndMatchRealizedFills(
  operation: Operation,
  decidedAt: Instant,
  horizonClose: Instant,
  realizedFills: readonly Fill[],
): { ok: true; value: FillMatch } | { ok: false; error: EngineError } {
  const closedByLeg = new Map<number, number>();
  const legIndexByFillIndex: number[] = [];
  for (const [index, fill] of realizedFills.entries()) {
    const path = `realizedFills[${String(index)}]`;
    if (!isAfter(fill.at, decidedAt)) {
      return {
        ok: false,
        error: invalidInput(`${path}.at`, "a realized fill must be after decidedAt"),
      };
    }
    if (!isAtOrBefore(fill.at, horizonClose)) {
      return {
        ok: false,
        error: invalidInput(`${path}.at`, "a realized fill must be at or before the horizon close"),
      };
    }
    const tickerMatches = operation.legs
      .map((leg, legIndex) => ({ leg, legIndex }))
      .filter(({ leg }) => leg.ticker === fill.ticker);
    if (tickerMatches.length === 0) {
      return {
        ok: false,
        error: invalidInput(`${path}.ticker`, "no operation leg matches this fill's ticker"),
      };
    }
    const sideMatches = tickerMatches.filter(({ leg }) => fill.side === opposite(leg.side));
    if (sideMatches.length === 0) {
      return {
        ok: false,
        error: invalidInput(`${path}.side`, "a realized fill must close its leg (opposite side)"),
      };
    }
    if (sideMatches.length > 1) {
      return {
        ok: false,
        error: invalidInput(
          `${path}.ticker`,
          "two operation legs share this fill's ticker and side; the fill cannot be matched unambiguously",
        ),
      };
    }
    const match = sideMatches[0];
    invariant(
      match !== undefined,
      "validateAndMatchRealizedFills: sideMatches has exactly one element here",
    );
    const { legIndex, leg } = match;
    const already = closedByLeg.get(legIndex) ?? 0;
    const total = already + fill.quantity;
    if (total > leg.quantity) {
      return {
        ok: false,
        error: invalidInput(
          `${path}.quantity`,
          "realized fills close more than the leg's quantity",
        ),
      };
    }
    closedByLeg.set(legIndex, total);
    legIndexByFillIndex.push(legIndex);
  }
  return {
    ok: true,
    value: {
      closures: [...closedByLeg.entries()].map(([legIndex, closed]) => ({ legIndex, closed })),
      legIndexByFillIndex,
    },
  };
}

// Shared by the taken-operation path (computeOperationPnl) and the counterfactual's own
// expiry branch (ADR-0014 Q41): once an operation's expiry is at or before the horizon
// session, its legs settle rather than mark to an arbitrary post-expiry price — an expired
// option leg has no market price to mark at all. `proposeSettlement`'s own outcome (kept /
// exercised / assigned / expired_worthless) decides each leg's value at the expiry session
// close; a still-open stock leg (`kept`) is then carried forward to the horizon close, the
// only leg kind settlement leaves open.
function settlementPnl(
  view: MarketView,
  underlying: Ticker,
  expiry: SessionDate,
  legs: readonly OperationLeg[],
  openedAt: SessionDate,
  horizonSession: TradingSession,
  provenanceBase: ProvenanceBase,
): { ok: true; value: Decimal; notes: Note[] } | { ok: false; error: EngineError } {
  const syntheticOperation: Operation = {
    id: "settlement",
    underlying,
    legs: [...legs],
    expiry,
    openedAt,
    strategyVersionId: null,
    rolledFrom: null,
  };
  const settlement = computeProposeSettlement(
    { view, operation: syntheticOperation },
    provenanceBase,
  );
  if (!settlement.ok) return { ok: false, error: settlement.error };

  let pnl = new Decimal(0);
  // Forwarded here rather than re-derived: `computeProposeSettlement` already decided, per leg,
  // whether a strike was derived with confidence or merely kept and flagged — score's own settlement path surfaces the exact same notes a live
  // settlement proposal would.
  const notes: Note[] = settlement.value.notes.filter((n) => STRIKE_ADJUSTMENT_CODES.has(n.code));
  for (const legSettlement of settlement.value.legs) {
    const leg = legSettlement.leg;
    // A "kept" leg is a stock leg (never expires, rebased all the way to the horizon); every
    // other outcome is an option leg, which ceases to exist at its own listed `expiry` — a
    // corporate action ex-dated after it rebases the stock trade the exercise/assignment
    // produced, never this leg's own premium. `expiry` is always at or before `horizonSession`
    // here (both call sites only reach `settlementPnl` once the operation has expired by the
    // horizon), so capping at it is never a no-op shortened to the wrong side.
    const through = legSettlement.outcome === "kept" ? horizonSession.date : expiry;
    const factorResult = legSplitFactor(view, underlying, openedAt, through, horizonSession.close);
    if (!factorResult.ok) return factorResult;
    const { quantity: effectiveQuantity, priceFactor } = rebaseQuantity(leg.quantity, factorResult);
    const effectiveEntry = parseDecimal(leg.entryPrice).mul(priceFactor);

    if (legSettlement.outcome === "kept") {
      const resolved = resolveLegMarketPrice(
        view,
        leg.ticker,
        horizonSession.close,
        undefined,
        horizonSession.date,
        "stock",
      );
      // `leg.ticker` here is always the operation's own underlying (a `kept` leg is a stock
      // leg, and a stock leg's ticker must match the underlying, operation-coherence.ts): the
      // settlement above already resolved a visible candle for that same ticker at or before
      // `horizonSession.close` (proposeSettlement's own underlying-close lookup, truncated at
      // the expiry close, which is at or before the horizon close) to get this far, so this
      // ladder — visible at a later-or-equal instant on the identical ticker — can never come
      // back empty; the guard only documents the invariant markLegsToHorizon enforces for real
      // for every other caller.
      /* v8 ignore start */
      if (!resolved?.value) {
        return { ok: false, error: noMarketPriceError(leg.ticker, "stock", horizonSession) };
      }
      /* v8 ignore stop */
      if (resolved.stale) notes.push(staleMarkNote(leg.ticker, resolved.stale.session));
      const rescaled = rescaleStaleMark(
        view,
        underlying,
        resolved,
        through,
        horizonSession.close,
        notes,
      );
      if (!rescaled.ok) return rescaled;
      const mark = rescaled.value;
      pnl = pnl.add(
        mark.sub(effectiveEntry).mul(sign(leg.side)).mul(CENTAVOS_PER_REAL).mul(effectiveQuantity),
      );
      continue;
    }

    // `intrinsicValue` is already on the current (post-split) scale `settleLeg` resolved the
    // strike against — the same scale `mark` is on in the "kept"
    // branch above, so it is compared against `effectiveEntry` directly, with no factor of its
    // own to apply.
    const settleValue = parseDecimal(legSettlement.intrinsicValue);
    pnl = pnl.add(
      settleValue
        .sub(effectiveEntry)
        .mul(sign(leg.side))
        .mul(CENTAVOS_PER_REAL)
        .mul(effectiveQuantity),
    );
  }
  return { ok: true, value: pnl, notes };
}

function pnlCentavos(
  pnl: Decimal,
): { ok: true; value: Centavos } | { ok: false; error: EngineError } {
  if (!isSafeCentavosAmount(pnl)) {
    return {
      ok: false,
      error: invalidInput(
        "view.corporateActions",
        "a corporate-action factor makes this P&L overflow a safe integer of centavos",
      ),
    };
  }
  return { ok: true, value: toCentavos(pnl.round().toNumber()) };
}

function computeOperationPnl(
  view: MarketView,
  costModel: CostModel,
  decidedAt: Instant,
  horizonSession: TradingSession,
  operation: Operation,
  realizedFills: readonly Fill[],
  provenanceBase: ProvenanceBase,
): { ok: true; value: Centavos; notes: Note[] } | { ok: false; error: EngineError } {
  const matched = validateAndMatchRealizedFills(
    operation,
    decidedAt,
    horizonSession.close,
    realizedFills,
  );
  if (!matched.ok) return matched;
  const closedByLeg = new Map(matched.value.closures.map((c) => [c.legIndex, c.closed]));

  let pnl = new Decimal(0);
  for (const [fillIndex, fill] of realizedFills.entries()) {
    const legIndex = matched.value.legIndexByFillIndex[fillIndex];
    invariant(
      legIndex !== undefined,
      "computeOperationPnl: every realized fill has a matched leg index",
    );
    const leg = operation.legs[legIndex];
    invariant(
      leg !== undefined,
      "computeOperationPnl: a matched legIndex must resolve an operation leg",
    );
    // ADR-0014 Q51: the fill's own entry basis is rebased by every split factor visible
    // through the fill's own session, the same rebasing the marked remainder gets below —
    // a fill realized after a split must not compare a pre-split entry price to a
    // post-split fill price.
    const factorResult = legSplitFactor(
      view,
      operation.underlying,
      operation.openedAt,
      fill.session,
      fill.at,
    );
    if (!factorResult.ok) return factorResult;
    const rebased = rebaseQuantity(fill.quantity, factorResult);
    const effectiveEntry = parseDecimal(leg.entryPrice).mul(rebased.priceFactor);
    pnl = pnl.add(
      parseDecimal(fill.price)
        .sub(effectiveEntry)
        .mul(sign(leg.side))
        .mul(CENTAVOS_PER_REAL)
        .mul(rebased.quantity),
    );
    pnl = pnl.sub(fill.costs);
  }

  const remainingLegs: OperationLeg[] = [];
  for (const [legIndex, leg] of operation.legs.entries()) {
    const remaining = leg.quantity - (closedByLeg.get(legIndex) ?? 0);
    if (remaining <= 0) continue;
    remainingLegs.push({ ...leg, quantity: toQuantity(remaining) });
  }

  const notes: Note[] = [];
  if (remainingLegs.length > 0) {
    // Only an option leg settles: once realized fills have closed every option leg (an
    // assigned or exercised option closed at zero, ADR-0022), the stock legs left are kept
    // and marked like any stock leg, never passed to settlement as a stock-only operation
    // carrying an expiry, which the coherence check refuses.
    const optionLegRemains = remainingLegs.some((leg) => leg.role !== "stock");
    if (optionLegRemains && operation.expiry !== null && operation.expiry <= horizonSession.date) {
      const settled = settlementPnl(
        view,
        operation.underlying,
        operation.expiry,
        remainingLegs,
        operation.openedAt,
        horizonSession,
        provenanceBase,
      );
      if (!settled.ok) return settled;
      pnl = pnl.add(settled.value);
      notes.push(...settled.notes);
    } else {
      const marked = markLegsToHorizon(
        view,
        operation.underlying,
        remainingLegs,
        operation.openedAt,
        horizonSession,
      );
      if (!marked.ok) return marked;
      pnl = pnl.add(marked.value);
      notes.push(...marked.notes);
    }
  }

  // ADR-0014 Q54: the taken-operation pnl subtracts entry costs on the same fill-cost model
  // the counterfactual applies to its own entry (`fillCosts`) — the
  // full nominal quantity of every leg, at its entry price, regardless of how much of it a
  // realized fill later closes. Realized fills keep their own recorded `costs`; a mark to the
  // horizon (or a settlement) carries no exit cost on either path.
  let entryCosts = 0;
  for (const leg of operation.legs) {
    entryCosts += fillCosts(costModel, leg.entryPrice, leg.quantity, legKind(leg));
  }
  pnl = pnl.sub(entryCosts);

  const total = pnlCentavos(pnl);
  if (!total.ok) return total;
  return { ok: true, value: total.value, notes };
}

type FillLeg = { leg: OperationLeg; price: DecimalString; costs: Centavos };

function findFillSession(
  view: MarketView,
  costModel: ScoreInput["costModel"],
  legs: readonly OperationLeg[],
  calendar: readonly TradingSession[],
  afterSession: SessionDate,
  throughSession: SessionDate,
  tradeSideOf: (leg: OperationLeg) => Side,
): { session: TradingSession; fills: FillLeg[] } | null {
  const candidates = sortedCalendar(calendar).filter(
    (s) => s.date > afterSession && s.date <= throughSession,
  );
  for (const session of candidates) {
    const opportunities = legs.map((leg) =>
      resolveFillOpportunity(view, costModel, leg, session, tradeSideOf(leg)),
    );
    if (opportunities.every((o) => o.ready)) {
      const fills: FillLeg[] = legs.map((leg, i) => {
        const opportunity = opportunities[i];
        // Every element of opportunities is ready here (the `every` guard above), so its
        // price/kind are always present; this narrows the union for TypeScript.
        invariant(
          opportunity !== undefined && opportunity.ready,
          "findFillSession: unreachable, opportunity must be ready",
        );
        return {
          leg,
          price: opportunity.price,
          costs: fillCosts(costModel, opportunity.price, leg.quantity, opportunity.kind),
        };
      });
      return { session, fills };
    }
  }
  return null;
}

function markLegsToHorizon(
  view: MarketView,
  underlying: Ticker,
  legs: readonly OperationLeg[],
  openedAt: SessionDate,
  horizonSession: TradingSession,
): { ok: true; value: Decimal; notes: Note[] } | { ok: false; error: EngineError } {
  let pnl = new Decimal(0);
  const notes: Note[] = [];
  for (const leg of legs) {
    const factorResult = legSplitFactor(
      view,
      underlying,
      openedAt,
      horizonSession.date,
      horizonSession.close,
    );
    if (!factorResult.ok) return factorResult;
    const rebased = rebaseQuantity(leg.quantity, factorResult);
    const kind = legKind(leg);
    const resolved = resolveLegMarketPrice(
      view,
      leg.ticker,
      horizonSession.close,
      undefined,
      horizonSession.date,
      kind,
    );
    if (!resolved?.value) {
      return { ok: false, error: noMarketPriceError(leg.ticker, kind, horizonSession) };
    }
    if (resolved.stale) notes.push(staleMarkNote(leg.ticker, resolved.stale.session));
    const rescaled = rescaleStaleMark(
      view,
      underlying,
      resolved,
      horizonSession.date,
      horizonSession.close,
      notes,
    );
    if (!rescaled.ok) return rescaled;
    const effectiveEntry = parseDecimal(leg.entryPrice).mul(rebased.priceFactor);
    const mark = rescaled.value;
    pnl = pnl.add(
      mark.sub(effectiveEntry).mul(sign(leg.side)).mul(CENTAVOS_PER_REAL).mul(rebased.quantity),
    );
  }
  return { ok: true, value: pnl, notes };
}

// The counterfactual's own close-out at the horizon (ADR-0014 Q41), shared by the manual-origin
// path and every signal-origin fallback that reaches the horizon without an exit fill: an
// operation whose expiry is at or before the horizon session settles rather than
// marks, on the same rule `computeOperationPnl` applies to the taken operation — a counterfactual
// is not exempt from Q41 just because nothing was actually held.
function settleOrMarkCounterfactualToHorizon(
  view: MarketView,
  provenanceBase: ProvenanceBase,
  operation: Operation,
  filledLegs: OperationLeg[],
  entryOpportunitySession: SessionDate,
  horizonSession: TradingSession,
  entryCosts: number,
): { ok: true; pnl: Centavos; notes: Note[] } | { ok: false; error: EngineError } {
  if (operation.expiry !== null && operation.expiry <= horizonSession.date) {
    const settled = settlementPnl(
      view,
      operation.underlying,
      operation.expiry,
      filledLegs,
      entryOpportunitySession,
      horizonSession,
      provenanceBase,
    );
    if (!settled.ok) return { ok: false, error: settled.error };
    const pnl = pnlCentavos(settled.value.sub(entryCosts));
    if (!pnl.ok) return pnl;
    return { ok: true, pnl: pnl.value, notes: settled.notes };
  }
  const marked = markLegsToHorizon(
    view,
    operation.underlying,
    filledLegs,
    entryOpportunitySession,
    horizonSession,
  );
  if (!marked.ok) return marked;
  const pnl = pnlCentavos(marked.value.sub(entryCosts));
  if (!pnl.ok) return pnl;
  return { ok: true, pnl: pnl.value, notes: marked.notes };
}

function computeCounterfactual(
  input: ScoreInput,
  operation: Operation,
  horizonSession: TradingSession,
  provenanceBase: ProvenanceBase,
): { ok: true; pnl: Centavos | null; notes: Note[] } | { ok: false; error: EngineError } {
  // Already validated non-null by the caller.
  const decidedAtSession = assertPresent(
    sessionAtOrBefore(input.view.calendar, input.decidedAt),
    "computeCounterfactual: decidedAt must resolve a session",
  );

  const entryOpportunity = findFillSession(
    input.view,
    input.costModel,
    operation.legs,
    input.view.calendar,
    decidedAtSession.date,
    horizonSession.date,
    (leg) => leg.side,
  );
  if (!entryOpportunity) return { ok: true, pnl: null, notes: [MISSED_ENTRY_NOTE] };

  const entryCosts = entryOpportunity.fills.reduce((acc, f) => acc + f.costs, 0);
  const filledLegs: OperationLeg[] = entryOpportunity.fills.map((f) => ({
    role: f.leg.role,
    side: f.leg.side,
    ticker: f.leg.ticker,
    quantity: f.leg.quantity,
    entryPrice: f.price,
  }));

  if (input.origin.kind === "manual") {
    return settleOrMarkCounterfactualToHorizon(
      input.view,
      provenanceBase,
      operation,
      filledLegs,
      entryOpportunity.session.date,
      horizonSession,
      entryCosts,
    );
  }

  const instruments = [...new Set([operation.underlying, ...filledLegs.map((l) => l.ticker)])];
  const syntheticOperation: Operation = {
    id: "counterfactual",
    underlying: operation.underlying,
    legs: filledLegs,
    expiry: operation.expiry,
    openedAt: entryOpportunity.session.date,
    strategyVersionId: input.origin.strategy.id,
    rolledFrom: null,
  };

  const evaluation = computeEvaluateStrategy({
    view: input.view,
    strategy: input.origin.strategy,
    instruments,
    at: horizonSession.close,
    since: entryOpportunity.session.open,
    openOperations: [syntheticOperation],
  });
  if (!evaluation.ok) return { ok: false, error: evaluation.error };

  const exitSignals = evaluation.value.signals
    .filter((s) => s.kind === "exit" && s.operationId === "counterfactual")
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const exitSignal = exitSignals[0];

  if (exitSignal) {
    const exitOpportunity = findFillSession(
      input.view,
      input.costModel,
      filledLegs,
      input.view.calendar,
      exitSignal.session,
      horizonSession.date,
      (leg) => opposite(leg.side),
    );
    if (exitOpportunity) {
      const exitCosts = exitOpportunity.fills.reduce((acc, f) => acc + f.costs, 0);
      let pnl = new Decimal(0);
      for (const f of exitOpportunity.fills) {
        const factorResult = legSplitFactor(
          input.view,
          operation.underlying,
          entryOpportunity.session.date,
          exitOpportunity.session.date,
          exitOpportunity.session.close,
        );
        if (!factorResult.ok) return factorResult;
        const rebased = rebaseQuantity(f.leg.quantity, factorResult);
        pnl = pnl.add(
          parseDecimal(f.price)
            .sub(parseDecimal(f.leg.entryPrice).mul(rebased.priceFactor))
            .mul(sign(f.leg.side))
            .mul(CENTAVOS_PER_REAL)
            .mul(rebased.quantity),
        );
      }
      const total = pnlCentavos(pnl.sub(entryCosts).sub(exitCosts));
      if (!total.ok) return total;
      return { ok: true, pnl: total.value, notes: [] };
    }
    return settleOrMarkCounterfactualToHorizon(
      input.view,
      provenanceBase,
      operation,
      filledLegs,
      entryOpportunity.session.date,
      horizonSession,
      entryCosts,
    );
  }

  return settleOrMarkCounterfactualToHorizon(
    input.view,
    provenanceBase,
    operation,
    filledLegs,
    entryOpportunity.session.date,
    horizonSession,
    entryCosts,
  );
}

function computeThesis(
  input: ScoreInput,
  horizonSession: TradingSession,
  pnl: Centavos | null,
  counterfactualPnl: Centavos | null,
): { ok: true; value: ThesisScore } | { ok: false; error: EngineError } {
  const claim = input.claim;
  if (claim === null) return { ok: true, value: { claim: null } };

  let held: boolean;
  switch (claim.kind) {
    case "close_above":
    case "close_below": {
      const rows = input.view.candles.filter(
        (c) =>
          c.ticker === claim.instrument &&
          c.timeframe === "D1" &&
          c.session === horizonSession.date,
      );
      const candle = latestVisible(rows, horizonSession.close);
      if (!candle) {
        return {
          ok: false,
          error: {
            code: "insufficient_data",
            needed: {
              from: horizonSession.open,
              to: horizonSession.close,
              instruments: [claim.instrument],
              timeframes: ["D1"],
              collections: ["candles"],
            },
          },
        };
      }
      const close = parseDecimal(candle.close);
      const level = parseDecimal(claim.level);
      held = claim.kind === "close_above" ? close.gt(level) : close.lt(level);
      break;
    }
    case "operation_pnl_positive": {
      const basis = input.subject === "do_not_enter" ? counterfactualPnl : pnl;
      if (basis === null) {
        return {
          ok: false,
          error: {
            code: "insufficient_data",
            needed: {
              from: horizonSession.open,
              to: horizonSession.close,
              instruments: [],
              timeframes: [],
              collections: [],
            },
          },
        };
      }
      held = basis > 0;
      break;
    }
    /* v8 ignore start */
    default: {
      const exhaustive: never = claim;
      throw new Error(`computeThesis: unhandled claim kind ${JSON.stringify(exhaustive)}`);
    }
    /* v8 ignore stop */
  }

  const heldValue = held ? 1 : 0;
  const brier = parseDecimal(input.confidence).sub(heldValue).pow(2);
  return { ok: true, value: { claim, held, brier: toDecimalString(brier, RATIO_SCALE) } };
}

function buildPnlScore(
  pnl: Centavos | null,
  maxLoss: Centavos | "unbounded" | null,
  normalizedPnl: DecimalString | null,
): PnlScore {
  if (pnl === null || maxLoss === null) return { pnl: null, maxLoss: null, normalizedPnl: null };
  if (maxLoss === "unbounded") return { pnl, maxLoss: "unbounded", normalizedPnl: null };
  return { pnl, maxLoss, normalizedPnl };
}

export function score(input: ScoreInput, provenanceBase: ProvenanceBase): Result<Score> {
  const viewIntegrityError = validateViewIntegrity(input.view);
  if (viewIntegrityError) return err(viewIntegrityError);

  const horizonSession = sessionByDate(input.view.calendar, input.horizon);
  if (!horizonSession)
    return err(invalidInput("horizon", "the horizon session is not in the calendar"));

  const decidedAtSession = sessionAtOrBefore(input.view.calendar, input.decidedAt);
  if (!decidedAtSession) {
    return err(invalidInput("decidedAt", "no calendar session covers decidedAt"));
  }
  if (horizonSession.date < decidedAtSession.date) {
    return err(invalidInput("horizon", "the horizon must not be before the session of decidedAt"));
  }
  // A claim judged on a close already public at decision time is look-ahead, not a forward
  // score: the horizon session's own close must fall strictly after decidedAt, not merely
  // on the same or a later calendar date.
  if (!isAfter(horizonSession.close, input.decidedAt)) {
    return err(
      invalidInput(
        "horizon",
        "the horizon session close must be strictly after decidedAt; it would otherwise be scored on a close already public at decision time",
      ),
    );
  }

  if (input.claim?.kind === "operation_pnl_positive" && !input.operation) {
    return err(invalidInput("claim", "operation_pnl_positive needs an operation to score against"));
  }

  const operation = input.operation;
  if (!operation) {
    if (input.realizedFills.length > 0) {
      return err(invalidInput("realizedFills", "realizedFills must be empty without an operation"));
    }
  } else {
    const coherenceError = validateOperationCoherence(
      input.view,
      operation,
      horizonSession.close,
      "operation",
    );
    if (coherenceError) return err(coherenceError);
    if (input.subject === "do_not_enter" && input.realizedFills.length > 0) {
      return err(
        invalidInput(
          "realizedFills",
          "do_not_enter must not carry realized fills; nothing was held",
        ),
      );
    }
  }

  const notes: Note[] = [];
  let pnl: Centavos | null = null;
  let maxLoss: Centavos | "unbounded" | null = null;
  let normalizedPnl: DecimalString | null = null;
  let counterfactualPnl: Centavos | null = null;

  if (!operation) {
    notes.push(NO_OPERATION_NOTE);
  } else {
    const maxLossResult = computeOperationMaxLoss(
      input.view,
      horizonSession.close,
      horizonSession.date,
      operation,
    );
    if (!maxLossResult.ok) return err(maxLossResult.error);
    maxLoss = maxLossResult.value;
    notes.push(...maxLossResult.notes);

    if (input.subject === "do_not_enter") {
      pnl = toCentavos(0);
    } else {
      const pnlResult = computeOperationPnl(
        input.view,
        input.costModel,
        input.decidedAt,
        horizonSession,
        operation,
        input.realizedFills,
        provenanceBase,
      );
      if (!pnlResult.ok) return err(pnlResult.error);
      pnl = pnlResult.value;
      // A settled operation's own strike-adjustment note (forwarded from `settlementPnl`,
      // computed against the same leg/session) can be the exact one `maxLossResult` already
      // pushed above; never repeat it. Only the two strike-adjustment codes and the run-wide
      // stale-mark rescale (#279) are deduped, by `code` alone: those are unparameterized, the
      // first two forwarded from a settlement computed
      // against the very same leg/session, so two notes sharing that code really are the same
      // note (`Note` is plain, shared, immutable data per code, `notes.ts`). Every other code
      // (e.g. `stale_price`, one per leg) is parameterized per leg and must never be collapsed
      // across legs — deduping those by code alone silently dropped every stale leg after the
      // first in a multi-leg operation.
      for (const note of pnlResult.notes) {
        const alreadyNoted =
          (STRIKE_ADJUSTMENT_CODES.has(note.code) ||
            note.code === STALE_MARK_RESCALED_ACROSS_CORPORATE_ACTION_NOTE.code) &&
          notes.some((n) => n.code === note.code);
        if (!alreadyNoted) notes.push(note);
      }
    }

    if (maxLoss === "unbounded") {
      notes.push(UNBOUNDED_MAX_LOSS_NOTE);
    } else if (maxLoss === 0) {
      notes.push(ZERO_MAX_LOSS_NOTE);
    } else {
      normalizedPnl = toDecimalString(new Decimal(pnl).div(maxLoss), RATIO_SCALE);
    }

    if (input.subject === "do_not_enter") {
      const counterfactual = computeCounterfactual(
        input,
        operation,
        horizonSession,
        provenanceBase,
      );
      if (!counterfactual.ok) return err(counterfactual.error);
      counterfactualPnl = counterfactual.pnl;
      // Same strike-adjustment-only dedup as the taken-operation path above: a do_not_enter
      // counterfactual that settles can forward the exact same strike-adjustment note
      // `maxLossResult` already pushed for the (never-taken) operation's own max loss.
      for (const note of counterfactual.notes) {
        const alreadyNoted =
          (STRIKE_ADJUSTMENT_CODES.has(note.code) ||
            note.code === STALE_MARK_RESCALED_ACROSS_CORPORATE_ACTION_NOTE.code) &&
          notes.some((n) => n.code === note.code);
        if (!alreadyNoted) notes.push(note);
      }
    }
  }

  const thesisResult = computeThesis(input, horizonSession, pnl, counterfactualPnl);
  if (!thesisResult.ok) return err(thesisResult.error);
  const thesis = thesisResult.value;
  if (thesis.claim === null) notes.push(NO_THESIS_CLAIM_NOTE);

  const instruments = new Set<string>();
  if (operation) {
    instruments.add(operation.underlying);
    for (const leg of operation.legs) instruments.add(leg.ticker);
  }
  if (input.claim && input.claim.kind !== "operation_pnl_positive") {
    instruments.add(input.claim.instrument);
  }

  const truncated = batchTruncationReport({
    candles: input.view.candles,
    corporateActions: input.view.corporateActions,
    impliedVolatilityIndex: input.view.impliedVolatilityIndex,
    macro: input.view.macro,
    dividendYields: input.view.dividendYields,
    instruments: [...instruments],
    at: horizonSession.close,
    needsIv: false,
  });

  return {
    ok: true,
    value: {
      ...buildPnlScore(pnl, maxLoss, normalizedPnl),
      thesis,
      counterfactualPnl,
      notes,
      provenance: { ...provenanceBase, truncated },
    },
  };
}
