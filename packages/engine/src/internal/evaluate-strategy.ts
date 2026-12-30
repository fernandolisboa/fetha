import Decimal from "decimal.js";
import type {
  AdjustmentRule,
  Condition,
  DecimalString,
  ExitRule,
  Instant,
  SessionDate,
  Ticker,
} from "@fetha/contracts";
import {
  ENGINE_VERSION,
  type Candle,
  type CorporateActionFactor,
  type EngineError,
  type Evaluation,
  type EvaluationOutcome,
  type EvaluationReason,
  type EvaluationRecord,
  type EvaluateStrategyInput,
  type ImpliedVolatilityIndexPoint,
  type IndicatorReading,
  type IndicatorSeries,
  type Leg,
  type LegInput,
  type MarketView,
  type Note,
  type Operation,
  type OperationLeg,
  type Result,
  type Signal,
  type TradingSession,
} from "../api";
import { batchTruncationReport } from "./batch-truncation";
import { buildCandleSeries, isPositiveDecimal, priceFields } from "./candle-series";
import { sessionAtOrBefore, sortedCalendar } from "./calendar";
import {
  collectIndicatorSpecs,
  collectSpecsFromCondition,
  dedupeIndicatorSpecs,
  indicatorSpecKey,
} from "./collect-indicator-specs";
import {
  evaluateCondition,
  type ConditionContext,
  type IndicatorLookup,
} from "./condition-evaluator";
import { tradingCalendar } from "./data-window";
import { CENTAVOS_PER_REAL, parseDecimal } from "./decimal";
import { invalidInput as invalidInputError } from "./errors";
import { computeIndicators } from "./indicators-computation";
import { compareInstants, instantMs, isAfter, isAtOrBefore } from "./instant";
import { assertDefined, assertPresent, invariant } from "./invariant";
import {
  OPTION_STRIKE_DERIVED_NOTE,
  OPTION_STRIKE_UNCONFIRMED_NOTE,
  ROLL_NO_SERIES_MATCH_NOTE,
  strikeAdjustmentNotesOf,
} from "./notes";
import { validateOperationCoherence } from "./operation-coherence";
import { codeUnitCompare, sortUnique } from "./order";
import { priceLegsAt, priceOperation } from "./price-operation";
import { resolveDividendYield, resolveRiskFreeRate } from "./rates";
import { readingAt } from "./reading-at";
import { resolveLegSelection } from "./resolve-leg-selection";
import { resolveUnderlyingSpotOnSessionScale } from "./resolve-market-price";
import { toQuantity } from "./scalars";
import { groupBy, upperBound } from "./search";
import { latestVisible } from "./visible";
import { sizeStockEntry } from "./sizing";
import {
  rebaseQuantity,
  rescaleStalePrice,
  splitFactorProduct,
  type SplitFactor,
} from "./split-factor";
import { priceStockLegs } from "./stock-pricing";
import { validateViewIntegrity } from "./validate-view-integrity";

function invalidInput<T = Evaluation>(path: string, message: string): Result<T> {
  return { ok: false, error: { code: "invalid_input", path, message } };
}

function record(
  ticker: Ticker,
  at: Instant,
  session: SessionDate,
  outcome: EvaluationOutcome,
  reason: EvaluationReason,
): EvaluationRecord {
  return { ticker, at, session, outcome, reason };
}

// Mirrored by `checkStrategyCoherence` in `packages/contracts/src/strategy-coherence.ts`
// (ADR-0013): this package cannot import that one at runtime, and that one
// cannot import this one, so the two copies are kept in sync by
// `apps/web/src/modules/strategies/coherence-conformance.test.ts` rather than
// by a shared function.
function validateCoherence(
  input: Pick<EvaluateStrategyInput, "strategy">,
): Result<Evaluation> | null {
  const { definition, structure } = input.strategy;
  if (definition.structureId !== structure.id) {
    return invalidInput(
      "strategy.definition.structureId",
      "definition.structureId must match structure.id",
    );
  }
  const hasOptionLegs = structure.legs.some((leg) => leg.role !== "stock");
  if (!hasOptionLegs) {
    if (definition.strikes.length > 0) {
      return invalidInput(
        "strategy.definition.strikes",
        "a stock-only structure cannot select strikes",
      );
    }
    if (definition.expiry !== undefined) {
      return invalidInput(
        "strategy.definition.expiry",
        "a stock-only structure has no expiry to select",
      );
    }
    if (definition.exit.some((rule) => rule.kind === "days_before_expiry")) {
      return invalidInput(
        "strategy.definition.exit",
        "days_before_expiry is meaningless for a stock-only structure",
      );
    }
    if (definition.adjustments.length > 0) {
      return invalidInput(
        "strategy.definition.adjustments",
        "roll is meaningless for a stock-only structure",
      );
    }
    return null;
  }
  if (definition.expiry === undefined) {
    return invalidInput(
      "strategy.definition.expiry",
      "a structure with option legs requires an expiry selection",
    );
  }
  const distinctRanks = new Set(
    structure.legs.filter((leg) => leg.role !== "stock").map((leg) => leg.strikeRank),
  ).size;
  if (definition.strikes.length !== distinctRanks) {
    return invalidInput(
      "strategy.definition.strikes",
      "strikes.length must equal the number of distinct strike ranks",
    );
  }
  for (const [index, rule] of definition.adjustments.entries()) {
    if (rule.strikes.length !== distinctRanks) {
      return invalidInput(
        `strategy.definition.adjustments[${String(index)}].strikes`,
        "a roll rule's strikes.length must equal the number of distinct strike ranks",
      );
    }
  }
  return null;
}

// Delegates the rest of an open operation's coherence to `validateOperationCoherence`:
// a hand-rolled copy here previously skipped `series.underlying`,
// `series.right` and `openedAt <= at`, so `evaluateStrategy` accepted an operation
// `markToMarket` would reject.
//
// A general open operation's own legs need not mirror `strategy.structure.legs` one for one —
// exit-rule evaluation works leg by leg, role by role, regardless of shape (deliberately
// exercised by evaluate-strategy.test.ts's own "delta neutral" fixture, a two-stock-leg
// operation evaluated against a one-leg stock structure) — so that is not checked here. A
// strategy that declares a roll rule is narrower: `resolveRollTarget` indexes `op.legs[index]`
// by the structure's own template index with no check of its own, so `checkRollLegConformance`
// below guards that assumption once a roll is actually about to run for a given op (#383),
// rather than reject every open operation's shape up front.
function validateOpenOperations(input: EvaluateStrategyInput): Result<Evaluation> | null {
  const instrumentSet = new Set(input.instruments);
  const openOperations = input.openOperations ?? [];
  for (const [index, op] of openOperations.entries()) {
    if (!instrumentSet.has(op.underlying)) {
      return invalidInput(
        `openOperations[${String(index)}].underlying`,
        "an open operation's underlying must be among the batch's instruments",
      );
    }
    const coherenceError = validateOperationCoherence(
      input.view,
      op,
      input.at,
      `openOperations[${String(index)}]`,
    );
    if (coherenceError) return { ok: false, error: coherenceError };
  }
  return null;
}

// Guards `resolveRollTarget`'s own assumption that `op.legs[index]` lines up with
// `structure.legs[index]`, one leg per template leg, same order, same role (#383): a malformed
// operation (wrong leg count or role order) fails with a typed
// `invalid_input` here, rather than reach that unchecked index and throw an untyped assertion.
function checkRollLegConformance(
  op: Operation,
  structure: EvaluateStrategyInput["strategy"]["structure"],
): EngineError | null {
  if (op.legs.length !== structure.legs.length) {
    return invalidInputError(
      "openOperations[].legs",
      "an operation with a roll rule must have one leg per the strategy's own structure leg",
    );
  }
  for (const [legIndex, leg] of op.legs.entries()) {
    const template = assertDefined(
      structure.legs[legIndex],
      "evaluateStrategy: structure.legs.length was just checked to equal op.legs.length",
    );
    if (leg.role !== template.role) {
      return invalidInputError(
        `openOperations[].legs[${String(legIndex)}].role`,
        "an operation with a roll rule must have each leg's role match the strategy's own structure leg, same order",
      );
    }
  }
  return null;
}

// Delegates the calendar/candle/optionPrices duplicate checks to validateViewIntegrity,
// the same seam markToMarket and proposeSettlement already share:
// this dropped its own candle-dupe copy and gained the optionPrices duplicate check it
// never had.
function validateIntegrity(view: MarketView): Result<Evaluation> | null {
  const viewIntegrityError = validateViewIntegrity(view);
  return viewIntegrityError ? { ok: false, error: viewIntegrityError } : null;
}

function validateInstruments(instruments: readonly Ticker[]): Result<Evaluation> | null {
  const instrumentDupe = sortUnique(instruments, (t) => t, codeUnitCompare);
  if (!instrumentDupe.ok) {
    return invalidInput("instruments", `duplicate instrument ${instrumentDupe.duplicateKey}`);
  }
  return null;
}

function validateOperationIds(openOperations: readonly Operation[]): Result<Evaluation> | null {
  const operationIdDupe = sortUnique(
    openOperations,
    (op) => op.id,
    (a, b) => codeUnitCompare(a.id, b.id),
  );
  if (!operationIdDupe.ok) {
    return invalidInput("openOperations", `duplicate operation id ${operationIdDupe.duplicateKey}`);
  }
  return null;
}

function validateViewContents(view: MarketView): Result<Evaluation> | null {
  for (const [index, c] of view.candles.entries()) {
    for (const field of priceFields) {
      if (!isPositiveDecimal(c[field])) {
        return invalidInput(
          `view.candles[${String(index)}].${field}`,
          "a candle's open, high, low and close must be strictly positive",
        );
      }
    }
  }

  // A duplicate (ticker, exDate) corporate-action row is now caught earlier, by
  // `validateIntegrity` (`corporateActionIntegrityError`, shared with every other caller that
  // resolves a strike or a split factor, which always
  // runs before this function — so this never needs its own copy of that check.
  for (const [index, f] of view.corporateActions.entries()) {
    if (!isPositiveDecimal(f.factor)) {
      return invalidInput(
        `view.corporateActions[${String(index)}].factor`,
        "a corporate-action factor must be strictly positive",
      );
    }
  }

  const macroDupe = sortUnique(
    view.macro,
    (m) => `${m.series}|${m.asOf}`,
    (a, b) => codeUnitCompare(a.series, b.series) || compareInstants(a.asOf, b.asOf),
  );
  if (!macroDupe.ok) {
    return invalidInput("view.macro", `duplicate macro point for ${macroDupe.duplicateKey}`);
  }

  const dividendDupe = sortUnique(
    view.dividendYields,
    (d) => `${d.underlying}|${d.asOf}`,
    (a, b) => codeUnitCompare(a.underlying, b.underlying) || compareInstants(a.asOf, b.asOf),
  );
  if (!dividendDupe.ok) {
    return invalidInput(
      "view.dividendYields",
      `duplicate dividend yield point for ${dividendDupe.duplicateKey}`,
    );
  }

  for (const [index, m] of view.macro.entries()) {
    if (parseDecimal(m.annualRate).lte(-1)) {
      return invalidInput(
        `view.macro[${String(index)}].annualRate`,
        "an annual rate of -100% or below makes ln(1 + rate) undefined",
      );
    }
  }

  for (const [index, d] of view.dividendYields.entries()) {
    if (parseDecimal(d.annualYield).lte(-1)) {
      return invalidInput(
        `view.dividendYields[${String(index)}].annualYield`,
        "an annual yield of -100% or below makes ln(1 + yield) undefined",
      );
    }
  }

  return null;
}

type ExitRuleBases = { premiumBase: Decimal; maxLossBase: Decimal; notes: Note[] };

const exitRuleProvenanceBase: {
  engineVersion: string;
  pricingModel: "bsm_continuous_yield";
  dataVersion: null;
  datasetNotes: string[];
} = {
  engineVersion: ENGINE_VERSION,
  pricingModel: "bsm_continuous_yield",
  dataVersion: null,
  datasetNotes: [],
};

// Both a stock-only and an option operation share one pricing path (priceLegsAt): every leg
// is priced "given" at its own entryPrice, so the base never drifts as the position moves
// (ADR-0014 Q50). `priceLegsAt` resolves the underlying's own current spot and rates itself
// (an earlier draft passed the first leg's own entryPrice as the spot, which
// for an option-led leg order priced an underlying against an option premium); called once
// per instant `c` a caller's evaluation batch visits, not once for the whole batch at `at`
// (an option leg's time-to-expiry and its rates both move within a since..at catch-up, so a
// base resolved once at the batch's own `at` would let an earlier instant see a later
// instant's rates). Pricing itself can still fail for an option leg whose series has fallen
// out of the view (a caller passing a stale or incomplete window for an operation it still
// holds open), or the underlying's own spot being momentarily unresolvable: that is reported
// to the caller as "cannot evaluate this operation's exit rules right now", not an invariant.
function computeExitRuleBases(op: Operation, view: MarketView, at: Instant): ExitRuleBases | null {
  const legs: LegInput[] = op.legs.map((leg) => ({
    role: leg.role,
    side: leg.side,
    ticker: leg.ticker,
    quantity: leg.quantity,
    price: leg.entryPrice,
  }));
  const result = priceLegsAt(
    view,
    at,
    op.underlying,
    legs,
    undefined,
    undefined,
    exitRuleProvenanceBase,
    "spot",
    { withEntryFigures: false },
  );
  if (!result.ok) return null;
  const pricing = result.value;
  const premiumBase = new Decimal(Math.abs(pricing.netPremium));
  const maxLossBase = pricing.maxLoss === "unbounded" ? premiumBase : new Decimal(pricing.maxLoss);
  return { premiumBase, maxLossBase, notes: strikeAdjustmentNotesOf(pricing.legs) };
}

// The current side of a profit_target/stop_loss comparison prices every leg through the
// same `priceLegsAt` seam `computeExitRuleBases` already uses for the base side: one call,
// one spot (priceLegsAt's own quote-mid/last/close ladder), one rate
// resolution, per operation per instant — never a second, stale-unaware pricing ladder
// re-implemented here leg by leg against a different spot (`currentClose`) than the base
// was computed against. Every leg's current premium is rebased onto `op.legs[i].entryPrice`'s
// own scale before the diff (ADR-0013 "Exit rule evaluation", extended to option legs by #69
// part 2: B3 re-strikes a listed option series by the same factor as the underlying, rather
// than forcing a series rollover) — `splitFactor` is 1 when no corporate action is visible, so
// dividing by it is a no-op then. A premium carried from before an ex-date is first put on the
// session's own scale (#342), so the division never rescales it twice.
function evaluateNumericExitRule(
  rule: Extract<ExitRule, { kind: "profit_target" | "stop_loss" }>,
  op: Operation,
  view: MarketView,
  at: Instant,
  bases: ExitRuleBases,
  splitFactor: Decimal,
  visibleFactors: readonly CorporateActionFactor[],
  session: SessionDate,
): { fired: boolean; zeroBase: boolean; unknown: boolean; notes: Note[] } {
  const legs: LegInput[] = op.legs.map((leg) => ({
    role: leg.role,
    side: leg.side,
    ticker: leg.ticker,
    quantity: leg.quantity,
  }));
  const pricingResult = priceLegsAt(
    view,
    at,
    op.underlying,
    legs,
    undefined,
    undefined,
    exitRuleProvenanceBase,
    "spot",
    { withEntryFigures: false },
  );
  // This call shares its view, at, underlying and every leg's ticker with
  // computeExitRuleBases's own priceLegsAt call above it, which already gated this op on
  // `bases === null` before evaluateNumericExitRule is ever invoked: every hard failure
  // priceLegsAt can produce (missing_instrument, a non-positive spot/strike, an
  // already-expired leg, a macro/dividend read) depends only on those shared inputs, never
  // on whether a leg's own price is given (bases's own legs) or resolved (this call's), so
  // this branch cannot fail once bases has already succeeded for the same op at the same
  // instant.
  /* v8 ignore next */
  if (!pricingResult.ok) return { fired: false, zeroBase: false, unknown: true, notes: [] };
  const notes = strikeAdjustmentNotesOf(pricingResult.value.legs);
  let pnlCentavos = new Decimal(0);
  for (const [index, leg] of op.legs.entries()) {
    const valuation = pricingResult.value.legs[index];
    // `valueOneLeg` only ever produces a `fairValue` from a `sigma` it either solved from a
    // real market price (in which case `price` is already non-null, taking the branch
    // above) or was given directly on the `LegInput` (never true here: this call's own legs
    // never carry `volatility`) — so `fairValue` is provably always null whenever `price`
    // is, making that fallback dead for this caller specifically. Read here anyway, never
    // simplified away, to stay the same shape `price ?? fairValue` reads everywhere else in
    // the engine and to keep working if valueOneLeg ever gains another way
    // to produce a fairValue without a market price.
    const rawPremium = valuation?.price
      ? parseDecimal(valuation.price)
      : /* v8 ignore next */
        valuation?.fairValue
        ? parseDecimal(valuation.fairValue)
        : null;
    if (rawPremium === null) return { fired: false, zeroBase: false, unknown: true, notes: [] };
    const onSessionScale = rescaleStalePrice(
      visibleFactors,
      rawPremium,
      valuation?.stale?.session ?? null,
      session,
    );
    // validateViewContents already refused every non-positive factor in the view.
    invariant(onSessionScale.ok, "evaluateStrategy: a visible factor is non-positive");
    const currentPremium = onSessionScale.value.price.div(splitFactor);
    const legSign = leg.side === "buy" ? 1 : -1;
    const entry = parseDecimal(leg.entryPrice);
    pnlCentavos = pnlCentavos.add(
      currentPremium.sub(entry).mul(legSign).mul(CENTAVOS_PER_REAL).mul(leg.quantity),
    );
  }
  if (rule.kind === "profit_target") {
    if (bases.premiumBase.lte(0)) return { fired: false, zeroBase: true, unknown: false, notes };
    return {
      fired: pnlCentavos.gte(bases.premiumBase.mul(parseDecimal(rule.fractionOfPremium))),
      zeroBase: false,
      unknown: false,
      notes,
    };
  }
  if (bases.maxLossBase.lte(0)) return { fired: false, zeroBase: true, unknown: false, notes };
  return {
    fired: pnlCentavos.lte(bases.maxLossBase.mul(parseDecimal(rule.multipleOfMaxLoss)).neg()),
    zeroBase: false,
    unknown: false,
    notes,
  };
}

function businessDaysBeforeExpiry(
  calendar: readonly TradingSession[],
  at: Instant,
  expiry: SessionDate,
): number | null {
  const sorted = sortedCalendar(calendar);
  const atSession = sessionAtOrBefore(calendar, at);
  if (!atSession) return null;
  const expiryIndex = sorted.findIndex((session) => session.date === expiry);
  if (expiryIndex < 0) return null;
  const atIndex = sorted.indexOf(atSession);
  return expiryIndex - atIndex;
}

function zeroBaseReasonFor(kind: "profit_target" | "stop_loss"): EvaluationReason {
  return kind === "profit_target" ? "profit_target_zero_base" : "stop_loss_zero_base";
}

// Shared by both the exit loop's own switch and evaluateWhenRule below (#383): a fired
// condition rule's own signal carries the indicator readings its own condition
// tree referenced, the same way an entry signal's own `indicators` already does — duplicated
// before this extraction, and already drifted once (the roll path's own `adjust` signal always
// carried `indicators: []`, never this).
function conditionIndicatorReadings(
  condition: Condition,
  rawIndicatorValues: IndicatorLookup<DecimalString | null>,
): IndicatorReading[] {
  const specs = dedupeIndicatorSpecs(collectSpecsFromCondition(condition));
  return specs.map((spec) => ({
    indicator: spec,
    value: rawIndicatorValues.get(indicatorSpecKey(spec)) ?? null,
  }));
}

type WhenRuleOutcome = {
  fired: boolean;
  unknown: boolean;
  zeroBase: boolean;
  notes: Note[];
  indicators: IndicatorReading[];
};

// A roll rule's own `when` (#383) is itself an ExitRule, fired the same way an operation's own
// exit rules are (evaluateNumericExitRule/evaluateCondition/businessDaysBeforeExpiry above) —
// kept as its own small switch, rather than folded into the exit-rule loop above, so the exit
// path above is untouched by this addendum: a roll never emits an "exit" signal, and an exit
// rule never emits an "adjust" one, so the two stay independently testable. Returns the full
// outcome shape evaluateNumericExitRule already does (zeroBase, notes) plus the condition case's
// own indicator readings, so the caller can roll every one of them up exactly the way the exit
// loop's own switch already does, instead of silently dropping them.
function evaluateWhenRule(
  rule: ExitRule,
  op: Operation,
  view: MarketView,
  at: Instant,
  bases: ExitRuleBases,
  splitFactor: Decimal,
  visibleFactors: readonly CorporateActionFactor[],
  session: SessionDate,
  ctx: ConditionContext,
  rawIndicatorValues: IndicatorLookup<DecimalString | null>,
): WhenRuleOutcome {
  switch (rule.kind) {
    case "profit_target":
    case "stop_loss": {
      const outcome = evaluateNumericExitRule(
        rule,
        op,
        view,
        at,
        bases,
        splitFactor,
        visibleFactors,
        session,
      );
      return {
        fired: outcome.fired,
        unknown: outcome.unknown,
        zeroBase: outcome.zeroBase,
        notes: outcome.notes,
        indicators: [],
      };
    }
    case "condition": {
      const verdict = evaluateCondition(rule.condition, ctx);
      const fired = verdict === "true";
      return {
        fired,
        unknown: verdict === "unknown",
        zeroBase: false,
        notes: [],
        indicators: fired ? conditionIndicatorReadings(rule.condition, rawIndicatorValues) : [],
      };
    }
    case "days_before_expiry": {
      // Coherence rejects a roll rule on a stock-only structure (validateCoherence above), so
      // an operation whose adjustments are ever evaluated always carries an expiry.
      const expiry = assertPresent(
        op.expiry,
        "evaluateStrategy: an operation with a roll rule always carries an expiry",
      );
      const remaining = businessDaysBeforeExpiry(view.calendar, at, expiry);
      // Same reasoning as the exit loop's own identical check above: `bases` already resolved
      // a time to this same expiry, against this same `view.calendar` and `at`, for this op to
      // reach the roll evaluation at all, so the lookup here cannot fail.
      /* v8 ignore start */
      if (remaining === null) {
        return { fired: false, unknown: true, zeroBase: false, notes: [], indicators: [] };
      }
      /* v8 ignore stop */
      return {
        fired: remaining <= rule.businessDays,
        unknown: false,
        zeroBase: false,
        notes: [],
        indicators: [],
      };
    }
  }
}

type RollTargetResolution =
  | { outcome: "resolved"; legs: Leg[] }
  | { outcome: "unknown" }
  | { outcome: "no_series_match" }
  | { outcome: "error"; error: EngineError };

// Resolves a fired roll's new legs (#383): the next eligible expiry and, per strike rank, the
// series `resolveLegSelection` picks for the adjustment's own `expiry`/`strikes` fields —
// the same seam an entry proposal's own strike/expiry selection already goes through — evaluated
// at the roll session against the series visible then (no look-ahead), excluding any series
// whose own expiry is at or before the held operation's own expiry: without this, a roll rule
// whose `expiry` window admits the operation's own series (or one older) rolls an operation into
// itself, or into the past, every session its `when` keeps firing instead of moving it forward
// exactly once. Every leg keeps the held operation's own side and ratio
// (ADR-0080): a roll never resizes the position by itself, only moves strikes/expiry — but a
// corporate-action factor between the operation's own entry and this roll session already moved
// its nominal quantity off the one the structure's ratio describes (ADR-0014 Q51's convention:
// `Operation.legs` stay nominal, rebased at point of use), so an option leg's own new quantity is
// rebased by that same `splitFactor` the caller already resolved for this op/session, the same
// floor-plus-safety-guard every other rebase in this file already applies, never the untouched
// nominal count a plain carry-forward would leave stale. A stock leg's `role` alone identifies it
// in `resolveLegSelection`'s own result, so it is carried through by the held operation's own leg
// at the same index, its own quantity untouched here; `runBacktest` is the one that actually
// keeps it out of the roll's closing fills and rebases its own cost basis onto the roll session
// (ADR-0080).
function resolveRollTarget(
  view: MarketView,
  op: Operation,
  structure: EvaluateStrategyInput["strategy"]["structure"],
  rule: Extract<AdjustmentRule, { kind: "roll" }>,
  at: Instant,
  splitFactor: SplitFactor,
): RollTargetResolution {
  const conformanceError = checkRollLegConformance(op, structure);
  if (conformanceError) return { outcome: "error", error: conformanceError };
  const heldExpiry = assertPresent(
    op.expiry,
    "evaluateStrategy: a roll rule is rejected by coherence on a stock-only structure, so an operation it ever fires for always carries an expiry",
  );
  // Every check below mirrors the call site's own `/* v8 ignore */` on this same outcome
  // (evaluateStrategy's main loop): `bases` already resolved this same op's spot and rates,
  // against this same `view` and `at`, for it to reach the roll evaluation at all — a
  // non-positive view.candles close is already rejected at validateViewContents, and a macro
  // or dividend row past -100% is already rejected there too — so none of these can fail here.
  /* v8 ignore start */
  const spotResult = resolveUnderlyingSpotOnSessionScale(view, op.underlying, at);
  if (!spotResult.ok || !spotResult.value) return { outcome: "unknown" };
  const spot = spotResult.value.spot;
  if (!isPositiveDecimal(spot)) return { outcome: "unknown" };
  const rfResult = resolveRiskFreeRate(view.macro, at);
  if (!rfResult.ok) return { outcome: "unknown" };
  const divResult = resolveDividendYield(view.dividendYields, op.underlying, at);
  if (!divResult.ok) return { outcome: "unknown" };
  /* v8 ignore stop */

  const rollView: MarketView = {
    ...view,
    optionSeries: view.optionSeries.filter((series) => series.expiry > heldExpiry),
  };

  const selection = resolveLegSelection({
    structure,
    underlying: op.underlying,
    strikes: rule.strikes,
    expiry: rule.expiry,
    view: rollView,
    at,
    spot,
    riskFreeRate: rfResult.value,
    dividendYield: divResult.value,
  });
  if (!selection.ok) {
    switch (selection.error.code) {
      case "no_series_matches":
      case "degenerate_strikes":
        return { outcome: "no_series_match" };
      // `insufficient_data` only comes from no calendar session at or before `at`, already
      // ruled out the same way the spot/rate checks above are (ADR-0014 Q39's own reasoning,
      // mirrored); `invalid_input` only comes from `rule.strikes.length` not matching the
      // structure's own distinct ranks, already rejected by validateCoherence's own roll-rule
      // check above, for this same `structure` and `rule.strikes`.
      /* v8 ignore start */
      case "insufficient_data":
        return { outcome: "unknown" };
      default:
        return { outcome: "error", error: selection.error };
      /* v8 ignore stop */
    }
  }

  const legs: Leg[] = [];
  for (const [index, resolved] of selection.legs.entries()) {
    const opLeg = assertDefined(
      op.legs[index],
      "evaluateStrategy: resolveLegSelection returns one leg per structure leg, same order op.legs was built in",
    );
    // Rebased the same way for every role (#383): a stock leg left at its
    // nominal quantity here, while the option legs beside it are already rebased, would price
    // this proposal — and so its own maxLoss and limit check — against a mismatched structure,
    // e.g. a covered call that reads as naked once the option leg's own effective count no
    // longer matches the stock leg's stale one. `runBacktest` rebases the SAME stock leg again,
    // independently, once the roll actually fills (ADR-0014 Q51: `Operation.legs` stay
    // nominal, every consumer rebases at its own point of use), so this is this proposal's own
    // point of use, not a second source of truth for the fill.
    const rawEffectiveQuantity = rebaseQuantity(opLeg.quantity, splitFactor).quantity;
    const floored = rawEffectiveQuantity.floor().toNumber();
    // A genuinely corrupt factor (one large enough to overflow a safe integer here) is still a
    // hard `invalid_input`; a factor that merely groups this leg below one effective unit is not
    // corrupt, only too aggressive a group for this position's own size to survive a roll — held
    // without rolling instead, the same `no_series_match` outcome a roll
    // whose own strike/expiry rule finds nothing already degrades to, never a run-wide error, and
    // never a path naming `openOperations[?]`, which a backtest's own pending roll never has.
    if (!Number.isSafeInteger(floored)) {
      return {
        outcome: "error",
        error: invalidInputError(
          `openOperations[?].legs[${String(index)}]`,
          "a corporate-action factor since this operation's entry leaves this leg with no safe effective quantity to roll",
        ),
      };
    }
    if (floored <= 0) {
      return { outcome: "no_series_match" };
    }
    if (resolved.role === "stock") {
      legs.push({
        role: "stock",
        side: opLeg.side,
        ticker: opLeg.ticker,
        quantity: toQuantity(floored),
      });
      continue;
    }
    legs.push({
      role: resolved.role,
      side: opLeg.side,
      ticker: resolved.series.ticker,
      quantity: toQuantity(floored),
    });
  }
  return { outcome: "resolved", legs };
}

type EvaluationBase = Pick<EvaluateStrategyInput, "view" | "strategy" | "instruments">;
export type EvaluationCall = Pick<
  EvaluateStrategyInput,
  "at" | "since" | "openOperations" | "riskProfile"
>;
export type StrategyEvaluator = (
  call: EvaluationCall,
) => Result<Pick<Evaluation, "signals" | "evaluations" | "notes">>;

type Readings = { candle: Candle; values: IndicatorLookup<DecimalString | null> };

function memoized<T>(compute: (key: string) => T | undefined): IndicatorLookup<T> {
  const memo = new Map<string, T | undefined>();
  return {
    get(key) {
      if (!memo.has(key)) memo.set(key, compute(key));
      return memo.get(key);
    },
  };
}

// One ticker's slice of the view, built once per evaluator (#58): its nominal series over every
// asOf, and its adjusted series with indicators per factor epoch (how many of its corporate
// actions are visible, taken in asOf order). The nominal series is sorted by asOf and every
// indicator is causal, so the readings at an instant `c` of the series built over every candle
// equal those of the series truncated at `c` while the same factors are visible; a factor
// published later starts a new epoch. An IV index whose points are not published in session
// order breaks that prefix property, so that ticker recomputes per instant instead.
type TickerState = {
  view: MarketView;
  nominal: Candle[];
  firstMs: number[];
  // Each slot's versions and every version, only for a ticker with a restated daily session
  // (#38, ADR-0055): a restatement makes the series at an instant stop being a prefix of the
  // series at a later one, so such a ticker never takes the #58 prefix cache.
  versions: { bySlot: Candle[][]; all: Candle[] } | null;
  factorMs: number[];
  factorsByAsOf: CorporateActionFactor[];
  prefixStable: boolean;
  ivSessions: SessionDate[];
  ivAsOfMs: number[];
  epochs: Map<number, Result<IndicatorSeries>>;
};

// The candle a call evaluates at `index`, and the instant it is evaluated at: a catch-up replays
// each session as it was first published, at that instant; a call without `since` reads the latest
// session's version visible at `at`, evaluated at the latest asOf visible then, which may be an
// earlier session's restatement. A restatement is never an instant of its own; later instants
// read it (ADR-0055).
function evaluatedAt(
  state: TickerState,
  index: number,
  readLatestVisible: boolean,
  at: Instant,
): { candle: Candle; at: Instant } {
  const nominal = assertDefined(state.nominal[index], "evaluateStrategy: instant index");
  if (state.versions === null) return { candle: nominal, at: nominal.asOf };
  const own = assertDefined(state.versions.bySlot[index], "evaluateStrategy: session versions");
  if (!readLatestVisible) {
    const first = assertDefined(own[0], "evaluateStrategy: first version");
    return { candle: first, at: first.asOf };
  }
  const latest = latestVisible(state.versions.all, at);
  // An unparseable `at` sees nothing, and the call reads the latest candle, as it always has.
  if (latest === null) return { candle: nominal, at: nominal.asOf };
  // The session at `index` is the last one first published by `at`, so a version of it is
  // visible; `own` is in asOf order with no two sharing an instant.
  const candle = assertDefined(
    own.filter((c) => isAtOrBefore(c.asOf, at)).at(-1),
    "evaluateStrategy: visible version",
  );
  return { candle, at: latest.asOf };
}

function latestAsOf(state: TickerState): Instant {
  return assertDefined(state.nominal.at(-1), "evaluateStrategy: non-empty series").asOf;
}

// The sessions of the IV points computeIndicators ranks up to the one it aligns to a candle at
// `candleMs`, when the series is built at `visibleAtMs`: buildIvIndexSeries leaves out the points
// published after `visibleAtMs`, and alignByInstant's walk stops at the first remaining point
// published after the candle.
function rankedIvSessionsAt(
  state: TickerState,
  visibleAtMs: number,
  candleMs: number,
): SessionDate[] {
  const ranked: SessionDate[] = [];
  for (const [i, ms] of state.ivAsOfMs.entries()) {
    if (ms > visibleAtMs) continue;
    if (!(ms <= candleMs)) break;
    ranked.push(assertDefined(state.ivSessions[i], "evaluateStrategy: missing IV session"));
  }
  return ranked;
}

function ivPublishedInSessionOrder(own: readonly ImpliedVolatilityIndexPoint[]): boolean {
  return own.every((p, i) => {
    const previous = own[i - 1];
    return previous === undefined || !isAfter(previous.asOf, p.asOf);
  });
}

// What an evaluator derives from the view alone, shared by every evaluator over the same view
// object: runBacktest builds one evaluator per call, and a caller running a backtest in chunks
// hands every chunk the same view. Keyed on the object's identity; the engine never mutates its
// inputs and treats them as immutable values (ADR-0013).
type ViewCache = {
  integrity?: Result<Evaluation> | null;
  contents?: Result<Evaluation> | null;
  candlesByTicker?: Map<Ticker, Candle[]>;
  actionsByTicker?: Map<Ticker, CorporateActionFactor[]>;
  calendarByDate?: TradingSession[];
  tickers: Map<string, Result<TickerState>>;
};

const viewCaches = new WeakMap<MarketView, ViewCache>();

function viewCache(view: MarketView): ViewCache {
  let cache = viewCaches.get(view);
  if (!cache) {
    cache = { tickers: new Map() };
    viewCaches.set(view, cache);
  }
  return cache;
}

// Validation and every per-ticker series are computed once, on first use, and reused by every
// call: runBacktest evaluates the same view once per session (#58), which recomputed all of it
// from scratch each time. Each check still reports on the first call that would have reached it,
// in the same order, so an evaluator's results are exactly evaluateStrategy's.
export function createStrategyEvaluator(base: EvaluationBase): StrategyEvaluator {
  const { view, strategy, instruments } = base;
  const coherenceError = validateCoherence(base);
  const hasOptionLegs = strategy.structure.legs.some((leg) => leg.role !== "stock");
  const distinctSpecs = dedupeIndicatorSpecs(collectIndicatorSpecs(strategy.definition));
  const needsIv = distinctSpecs.some((spec) => spec.kind === "iv_rank");
  const timeframe = strategy.definition.timeframe;

  const cache = viewCache(view);
  const specsKey = distinctSpecs.map(indicatorSpecKey).join(",");
  let instrumentsError: { error: Result<Evaluation> | null } | null = null;

  function tickerState(ticker: Ticker): Result<TickerState> {
    const key = `${ticker}|${timeframe}|${specsKey}`;
    const cached = cache.tickers.get(key);
    if (cached) return cached;
    cache.candlesByTicker ??= groupBy(view.candles, (c) => c.ticker);
    cache.actionsByTicker ??= groupBy(view.corporateActions, (f) => f.ticker);
    const tickerView: MarketView = {
      ...view,
      candles: cache.candlesByTicker.get(ticker) ?? [],
      corporateActions: cache.actionsByTicker.get(ticker) ?? [],
    };
    // Built at the ticker's latest asOf so the series holds every candle; a call's own `at` is
    // applied as a prefix. None of buildCandleSeries's errors depend on `at`.
    const latest = tickerView.candles.reduce<Candle | null>(
      (acc, c) => (acc === null || isAfter(c.asOf, acc.asOf) ? c : acc),
      null,
    );
    const series = buildCandleSeries({
      candles: tickerView.candles,
      corporateActions: tickerView.corporateActions,
      ticker,
      timeframe,
      at: latest?.asOf ?? new Date(0).toISOString(),
    });
    let state: Result<TickerState>;
    if (!series.ok) {
      state = invalidInput(series.error.path, series.error.message);
    } else {
      // A factor whose asOf does not parse is never "after" any instant, so buildCandleSeries
      // applies it at every `at`: it sorts first and belongs to every epoch.
      const byAsOf = tickerView.corporateActions
        .map((factor) => {
          const ms = instantMs(factor.asOf);
          return { factor, ms: Number.isNaN(ms) ? -Infinity : ms };
        })
        .sort((a, b) => (a.ms < b.ms ? -1 : a.ms > b.ms ? 1 : 0));
      const factorsByAsOf = byAsOf.map((entry) => entry.factor);
      const restated = series.value.versions.some((own) => own.length > 1);
      const versions = restated
        ? { bySlot: series.value.versions, all: series.value.versions.flat() }
        : null;
      const ivPoints = needsIv
        ? view.impliedVolatilityIndex
            .filter((p) => p.underlying === ticker)
            .sort((a, b) => codeUnitCompare(a.session, b.session))
        : [];
      state = {
        ok: true,
        value: {
          view: tickerView,
          nominal: series.value.nominal,
          firstMs: series.value.firstAsOf.map(instantMs),
          versions,
          factorMs: byAsOf.map((entry) => entry.ms),
          factorsByAsOf,
          prefixStable: versions === null && (!needsIv || ivPublishedInSessionOrder(ivPoints)),
          ivSessions: ivPoints.map((p) => p.session),
          ivAsOfMs: ivPoints.map((p) => instantMs(p.asOf)),
          epochs: new Map(),
        },
      };
    }
    cache.tickers.set(key, state);
    return state;
  }

  function readingsAt(
    state: TickerState,
    index: number,
    c: Instant,
    windowEnd: Instant,
  ): Result<Readings> {
    const nominalCandle = assertDefined(state.nominal[index], "evaluateStrategy: instant");
    let indicators: Result<IndicatorSeries>;
    let position = index;
    let builtAt = c;
    if (state.prefixStable) {
      const epoch = upperBound(state.factorMs, instantMs(c));
      const cached = state.epochs.get(epoch);
      if (cached) {
        indicators = cached;
      } else {
        indicators = computeIndicators({
          view: { ...state.view, corporateActions: state.factorsByAsOf.slice(0, epoch) },
          ticker: nominalCandle.ticker,
          timeframe,
          indicators: distinctSpecs,
          at: latestAsOf(state),
          form: "adjusted",
        });
        state.epochs.set(epoch, indicators);
      }
      builtAt = latestAsOf(state);
    } else {
      indicators = computeIndicators({
        view: state.view,
        ticker: nominalCandle.ticker,
        timeframe,
        indicators: distinctSpecs,
        at: c,
        form: "adjusted",
      });
      if (indicators.ok) position = indicators.value.candles.length - 1;
    }
    if (!indicators.ok) return indicators;
    const { candles, series: allSeries } = indicators.value;
    const candle = assertDefined(
      candles[position],
      "evaluateStrategy: missing current adjusted candle",
    );
    let rankedIv: SessionDate[] | null = null;
    const rankedIvSessions = () =>
      (rankedIv ??= rankedIvSessionsAt(
        state,
        instantMs(builtAt),
        assertDefined(state.firstMs[index], "evaluateStrategy: instant"),
      ));
    const seriesByKey = new Map(
      allSeries.map((series) => [indicatorSpecKey(series.indicator), series]),
    );
    // Read on demand: a recursive reading costs its whole trailing window, and an instant only
    // reads the specs of the condition it actually evaluates (entry, or an open operation's rules).
    const values = memoized((key) => {
      const series = assertDefined(seriesByKey.get(key), "evaluateStrategy: unknown indicator");
      return readingAt(
        series.indicator,
        series.values,
        candles,
        position,
        tradingCalendar(view.calendar),
        timeframe,
        windowEnd,
        rankedIvSessions,
      );
    });
    return {
      ok: true,
      value: {
        candle,
        values,
      },
    };
  }

  // The session for a record at `at` is the last calendar session whose `open <= at`, the same
  // rule dataWindow uses; when the view carries no calendar row for `at`, this falls back to
  // slicing the instant's own date (ADR-0013 "Missing instrument").
  function sessionForInstant(at: Instant): SessionDate {
    // Sorted by date, not by open, and scanned until the first session opening after `at`: the
    // rule evaluateStrategy has always applied, which differs from sessionAtOrBefore's only on a
    // calendar whose dates and opens disagree in order.
    cache.calendarByDate ??= [...view.calendar].sort((a, b) => codeUnitCompare(a.date, b.date));
    let found: SessionDate | null = null;
    for (const session of cache.calendarByDate) {
      if (isAtOrBefore(session.open, at)) found = session.date;
      else break;
    }
    return found ?? at.slice(0, 10);
  }

  return (call) => {
    if (coherenceError) return coherenceError;

    if (call.since !== undefined && compareInstants(call.since, call.at) >= 0) {
      return invalidInput("since", "since must be strictly before at");
    }

    const openOperationsError = validateOpenOperations({ ...base, ...call });
    if (openOperationsError) return openOperationsError;

    if (cache.integrity === undefined) cache.integrity = validateIntegrity(view);
    if (cache.integrity) return cache.integrity;
    instrumentsError ??= { error: validateInstruments(instruments) };
    if (instrumentsError.error) return instrumentsError.error;
    const openOperations = call.openOperations ?? [];
    const operationIdError = validateOperationIds(openOperations);
    if (operationIdError) return operationIdError;
    if (cache.contents === undefined) cache.contents = validateViewContents(view);
    if (cache.contents) return cache.contents;

    const signals: Signal[] = [];
    const evaluations: EvaluationRecord[] = [];
    // Rolled up from every exit-rule base's, exit-rule current-side pricing's and entry
    // proposal's own per-leg strike adjustment, across every op/ticker and every instant this
    // call visits (issue #269) — the same dedup-by-code `score.ts` already applies to its own
    // entry-priced legs.
    const strikeAdjustmentCodes = new Set<Note["code"]>();
    const atMs = instantMs(call.at);

    for (const ticker of instruments) {
      const tickerResult = tickerState(ticker);
      if (!tickerResult.ok) return tickerResult;
      const state = tickerResult.value;
      // An unparseable `at` or `since` compares false both ways, as in isAfter/isAtOrBefore:
      // nothing is "after" an unparseable `at`, and nothing is "at or before" it or after `since`
      // either. A candle's own asOf is a validated Instant (instantSchema), so firstMs has no
      // NaN to place.
      const upToAt = upperBound(state.firstMs, atMs);
      const visible = Number.isNaN(atMs) ? state.nominal.length : upToAt;

      if (visible === 0) {
        evaluations.push(
          record(ticker, call.at, sessionForInstant(call.at), "insufficient_data", "no_candles"),
        );
        continue;
      }

      const instants: number[] = [];
      if (call.since !== undefined) {
        const sinceMs = instantMs(call.since);
        const from = Number.isNaN(sinceMs) ? upToAt : upperBound(state.firstMs, sinceMs);
        for (let i = from; i < upToAt; i += 1) instants.push(i);
      } else {
        instants.push(visible - 1);
      }

      if (instants.length === 0) {
        evaluations.push(
          record(
            ticker,
            call.at,
            sessionForInstant(call.at),
            "insufficient_data",
            "no_candles_in_catch_up_window",
          ),
        );
        continue;
      }

      const opsForTicker = openOperations.filter((op) => op.underlying === ticker);

      for (const index of instants) {
        const evaluated = evaluatedAt(state, index, call.since === undefined, call.at);
        const nominalCandle = evaluated.candle;
        const c = evaluated.at;
        const activeOps = opsForTicker.filter((op) => op.openedAt <= nominalCandle.session);

        // Without `since` the call reads the latest candle at `at`, which may be older than `at`'s
        // session (a halt): its window then ends at `at`, the anchor dataWindow's view starts
        // from, so that view always holds it. With `since`, every candle read is after it, and a
        // window ending at the candle never starts before the one ending at `since`.
        const readings = readingsAt(state, index, c, call.since === undefined ? call.at : c);
        if (!readings.ok) return { ok: false, error: readings.error };
        const currentAdjusted = readings.value.candle;
        const rawIndicatorValues = readings.value.values;
        const decimalIndicatorValues = memoized((key) => {
          const value = rawIndicatorValues.get(key);
          return value ? parseDecimal(value) : null;
        });
        const ctx: ConditionContext = {
          candle: currentAdjusted,
          indicatorValues: decimalIndicatorValues,
        };

        if (activeOps.length === 0) {
          const entryVerdict = evaluateCondition(strategy.definition.entry, ctx);
          if (entryVerdict === "unknown") {
            evaluations.push(
              record(
                ticker,
                c,
                nominalCandle.session,
                "insufficient_data",
                "entry_condition_warmup",
              ),
            );
            continue;
          }
          if (entryVerdict === "false") {
            evaluations.push(
              record(ticker, c, nominalCandle.session, "conditions_not_met", "conditions_not_met"),
            );
            continue;
          }

          const openOperationCount = openOperations.filter(
            (op) => op.openedAt <= nominalCandle.session,
          ).length;
          const entrySpecs = dedupeIndicatorSpecs(
            collectSpecsFromCondition(strategy.definition.entry),
          );
          const indicators: IndicatorReading[] = entrySpecs.map((spec) => ({
            indicator: spec,
            value: rawIndicatorValues.get(indicatorSpecKey(spec)) ?? null,
          }));

          if (hasOptionLegs) {
            // Strike/expiry selection and pricing for an option structure are priceOperation's
            // own job (ADR-0013's #23 addendum): evaluateStrategy never re-implements
            // resolveLegSelection or the payoff model, it builds the same LegSelection a
            // human-priced proposal would use and calls the one public pricing seam.
            const expiry = assertDefined(
              strategy.definition.expiry,
              "evaluateStrategy: coherence guarantees an expiry selection for option legs",
            );
            const entryPricing = priceOperation(
              {
                view: view,
                at: c,
                legs: {
                  structure: strategy.structure,
                  underlying: ticker,
                  strikes: strategy.definition.strikes,
                  expiry,
                  quantity: strategy.definition.sizing,
                },
                openOperationCount,
                ...(call.riskProfile !== undefined ? { riskProfile: call.riskProfile } : {}),
              },
              {
                engineVersion: ENGINE_VERSION,
                pricingModel: "bsm_continuous_yield",
                dataVersion: view.dataVersion ?? null,
                datasetNotes: view.datasetNotes ?? [],
              },
            );
            if (!entryPricing.ok) {
              switch (entryPricing.error.code) {
                case "no_series_matches":
                  evaluations.push(
                    record(ticker, c, nominalCandle.session, "no_series_match", "no_series_match"),
                  );
                  continue;
                case "degenerate_strikes":
                  evaluations.push(
                    record(
                      ticker,
                      c,
                      nominalCandle.session,
                      "degenerate_strikes",
                      "degenerate_strikes",
                    ),
                  );
                  continue;
                case "unsizeable":
                  evaluations.push(
                    record(
                      ticker,
                      c,
                      nominalCandle.session,
                      "unsizeable",
                      entryPricing.error.reason,
                    ),
                  );
                  continue;
                case "insufficient_data":
                  evaluations.push(
                    record(
                      ticker,
                      c,
                      nominalCandle.session,
                      "insufficient_data",
                      "insufficient_market_data_for_proposal",
                    ),
                  );
                  continue;
                default:
                  return { ok: false, error: entryPricing.error };
              }
            }
            const pricing = entryPricing.value;
            // This proposal's own per-leg strike adjustment is not rolled into
            // `strikeAdjustmentCodes` here: `createStrategyEvaluator`'s own result is shared by
            // `runBacktest` (which may still refuse this exact signal — a limit breach, an
            // exhausted retry count — and must only roll a code up once a fill is actually
            // accepted) and by the public `evaluateStrategy` below (which has no such concept and
            // rolls every proposed entry's own notes up unconditionally, over `result.value
            // .signals`, once `createStrategyEvaluator` returns). Issue #269.
            signals.push({
              kind: "entry",
              strategyVersionId: strategy.id,
              ticker,
              timeframe,
              at: c,
              session: nominalCandle.session,
              indicators,
              proposal: { legs: pricing.legs.map((legValuation) => legValuation.leg), pricing },
            });
            evaluations.push(record(ticker, c, nominalCandle.session, "signal", "signal"));
            continue;
          }

          const legs = strategy.structure.legs;
          const sizingResult = sizeStockEntry({
            sizing: strategy.definition.sizing,
            declaredCapital: call.riskProfile?.declaredCapital ?? null,
            legs: legs.map((leg) => ({ side: leg.side, ratio: leg.ratio })),
            price: nominalCandle.close,
          });
          if (!sizingResult.ok) {
            evaluations.push(
              record(ticker, c, nominalCandle.session, "unsizeable", sizingResult.detail),
            );
            continue;
          }

          const operationLegs: OperationLeg[] = legs.map((leg) => ({
            role: "stock",
            side: leg.side,
            ticker,
            quantity: toQuantity(leg.ratio * sizingResult.units),
            entryPrice: nominalCandle.close,
          }));
          const stockPricingResult = priceStockLegs({
            at: c,
            underlying: ticker,
            spot: nominalCandle.close,
            legs: operationLegs.map((leg) => ({ ...leg, priceSource: "close" as const })),
            view: view,
            riskProfile: call.riskProfile,
            openOperationCount,
            provenanceBase: {
              engineVersion: ENGINE_VERSION,
              pricingModel: "bsm_continuous_yield",
              dataVersion: view.dataVersion ?? null,
              datasetNotes: view.datasetNotes ?? [],
            },
          });
          // validateBatchInvariants rejects any macro/dividendYields point with an annual
          // rate at or below -1 before this loop prices an entry, so priceStockLegs cannot
          // fail here.
          invariant(
            stockPricingResult.ok,
            "signal pricing: view invariants were already validated",
          );
          const pricing = stockPricingResult.value;
          signals.push({
            kind: "entry",
            strategyVersionId: strategy.id,
            ticker,
            timeframe,
            at: c,
            session: nominalCandle.session,
            indicators,
            proposal: {
              legs: operationLegs.map((leg) => ({
                role: leg.role,
                side: leg.side,
                ticker: leg.ticker,
                quantity: leg.quantity,
              })),
              pricing,
            },
          });
          evaluations.push(record(ticker, c, nominalCandle.session, "signal", "signal"));
          continue;
        }

        let instantFired = false;
        let instantUnknown = false;
        let zeroBaseReason: EvaluationReason | null = null;
        for (const op of activeOps) {
          // Resolved at this same instant `c`, not once for the whole since..at batch at
          // `input.at`: an option leg's time-to-expiry and rates both move
          // within a catch-up batch, so a base resolved once at the batch's own end would let
          // an earlier instant see a later instant's rates.
          const bases = computeExitRuleBases(op, view, c);
          if (bases === null) {
            instantUnknown = true;
            continue;
          }
          for (const note of bases.notes) strikeAdjustmentCodes.add(note.code);
          const visibleFactors = state.view.corporateActions.filter((f) => isAtOrBefore(f.asOf, c));
          const splitFactorResult = splitFactorProduct(
            visibleFactors,
            op.openedAt,
            nominalCandle.session,
          );
          if (!splitFactorResult.ok) return { ok: false, error: splitFactorResult.error };
          const splitFactor = splitFactorResult.value;
          let fired = false;
          for (const rule of strategy.definition.exit) {
            if (fired) break;
            switch (rule.kind) {
              case "profit_target":
              case "stop_loss": {
                const outcome = evaluateNumericExitRule(
                  rule,
                  op,
                  view,
                  c,
                  bases,
                  splitFactor,
                  visibleFactors,
                  nominalCandle.session,
                );
                for (const note of outcome.notes) strikeAdjustmentCodes.add(note.code);
                if (outcome.unknown) {
                  instantUnknown = true;
                  break;
                }
                if (outcome.zeroBase && zeroBaseReason === null) {
                  zeroBaseReason = zeroBaseReasonFor(rule.kind);
                }
                if (outcome.fired) {
                  signals.push({
                    kind: "exit",
                    strategyVersionId: strategy.id,
                    ticker,
                    timeframe,
                    at: c,
                    session: nominalCandle.session,
                    indicators: [],
                    operationId: op.id,
                    rule,
                  });
                  fired = true;
                }
                break;
              }
              case "condition": {
                const verdict = evaluateCondition(rule.condition, ctx);
                if (verdict === "true") {
                  const indicators = conditionIndicatorReadings(rule.condition, rawIndicatorValues);
                  signals.push({
                    kind: "exit",
                    strategyVersionId: strategy.id,
                    ticker,
                    timeframe,
                    at: c,
                    session: nominalCandle.session,
                    indicators,
                    operationId: op.id,
                    rule,
                  });
                  fired = true;
                } else if (verdict === "unknown") {
                  instantUnknown = true;
                }
                break;
              }
              case "days_before_expiry": {
                // Coherence rejects days_before_expiry on a stock-only definition, so an
                // active operation reaching this branch always carries an expiry.
                const expiry = assertPresent(
                  op.expiry,
                  "evaluateStrategy: an operation with option legs always carries an expiry",
                );
                const remaining = businessDaysBeforeExpiry(view.calendar, c, expiry);
                // computeExitRuleBases already resolved a time to expiry for this same
                // operation's option leg(s), against this same view.calendar and instant, so
                // the session-index lookup here cannot fail once activeOps reaches this op:
                // any calendar or expiry that could make it fail would have already made
                // computeExitRuleBases return null and this op never reach this switch.
                /* v8 ignore start */
                if (remaining === null) {
                  instantUnknown = true;
                  break;
                }
                /* v8 ignore stop */
                if (remaining <= rule.businessDays) {
                  signals.push({
                    kind: "exit",
                    strategyVersionId: strategy.id,
                    ticker,
                    timeframe,
                    at: c,
                    session: nominalCandle.session,
                    indicators: [],
                    operationId: op.id,
                    rule,
                  });
                  fired = true;
                }
                break;
              }
            }
          }

          // A roll is evaluated only once no exit rule already fired for this op at this same
          // instant (#383): the two are mutually exclusive signals for one op/instant, exit
          // taking priority, the same one-signal-per-op-per-instant discipline the exit loop
          // above already follows for its own four rule kinds.
          if (!fired) {
            for (const rule of strategy.definition.adjustments) {
              if (fired) break;
              const whenOutcome = evaluateWhenRule(
                rule.when,
                op,
                view,
                c,
                bases,
                splitFactor,
                visibleFactors,
                nominalCandle.session,
                ctx,
                rawIndicatorValues,
              );
              for (const note of whenOutcome.notes) strikeAdjustmentCodes.add(note.code);
              if (whenOutcome.unknown) {
                instantUnknown = true;
                continue;
              }
              if (
                whenOutcome.zeroBase &&
                zeroBaseReason === null &&
                (rule.when.kind === "profit_target" || rule.when.kind === "stop_loss")
              ) {
                zeroBaseReason = zeroBaseReasonFor(rule.when.kind);
              }
              if (!whenOutcome.fired) continue;

              const target = resolveRollTarget(
                view,
                op,
                strategy.structure,
                rule,
                c,
                splitFactorResult,
              );
              // Shares its spot/rate resolution with `bases` above it (same view, `c` and
              // underlying), which already gated this op into the loop: this op's spot and
              // rates were already resolvable at this same instant, so this branch cannot
              // fail here (mirrors the `/* v8 ignore */` on `rollPricing` below).
              /* v8 ignore start */
              if (target.outcome === "unknown") {
                instantUnknown = true;
                continue;
              }
              /* v8 ignore stop */
              if (target.outcome === "no_series_match") {
                strikeAdjustmentCodes.add(ROLL_NO_SERIES_MATCH_NOTE.code);
                continue;
              }
              if (target.outcome === "error") {
                return { ok: false, error: target.error };
              }

              const openOperationCountNow = openOperations.filter(
                (o) => o.openedAt <= nominalCandle.session,
              ).length;
              const rollPricing = priceLegsAt(
                view,
                c,
                op.underlying,
                target.legs,
                call.riskProfile,
                openOperationCountNow,
                {
                  engineVersion: ENGINE_VERSION,
                  pricingModel: "bsm_continuous_yield",
                  dataVersion: view.dataVersion ?? null,
                  datasetNotes: view.datasetNotes ?? [],
                },
                "spot",
                { withEntryFigures: false },
              );
              // This call shares its view, c and underlying with resolveRollTarget's own spot
              // resolution above it, which already gated `target.outcome === "resolved"` before
              // this is ever reached: every hard failure priceLegsAt can produce (missing
              // spot, a non-positive one) depends only on those shared inputs, so this branch
              // cannot fail once resolveRollTarget has already succeeded for the same op at the
              // same instant (mirrors evaluateNumericExitRule's own `/* v8 ignore */` above, a
              // missing market price degrades to a `no_market_price` note, never a hard error).
              /* v8 ignore start */
              if (!rollPricing.ok) {
                if (
                  rollPricing.error.code === "missing_instrument" ||
                  rollPricing.error.code === "insufficient_data"
                ) {
                  instantUnknown = true;
                  continue;
                }
                return { ok: false, error: rollPricing.error };
              }
              /* v8 ignore stop */
              for (const note of strikeAdjustmentNotesOf(rollPricing.value.legs)) {
                strikeAdjustmentCodes.add(note.code);
              }
              signals.push({
                kind: "adjust",
                strategyVersionId: strategy.id,
                ticker,
                timeframe,
                at: c,
                session: nominalCandle.session,
                indicators: whenOutcome.indicators,
                operationId: op.id,
                rule,
                proposal: { legs: target.legs, pricing: rollPricing.value },
              });
              fired = true;
            }
          }
          if (fired) instantFired = true;
        }
        evaluations.push(
          record(
            ticker,
            c,
            nominalCandle.session,
            instantFired ? "signal" : instantUnknown ? "insufficient_data" : "conditions_not_met",
            instantFired
              ? "signal"
              : instantUnknown
                ? "exit_rule_unknown"
                : (zeroBaseReason ?? "conditions_not_met"),
          ),
        );
      }
    }

    const notes: Note[] = [];
    if (strikeAdjustmentCodes.has(OPTION_STRIKE_DERIVED_NOTE.code))
      notes.push(OPTION_STRIKE_DERIVED_NOTE);
    if (strikeAdjustmentCodes.has(OPTION_STRIKE_UNCONFIRMED_NOTE.code)) {
      notes.push(OPTION_STRIKE_UNCONFIRMED_NOTE);
    }
    if (strikeAdjustmentCodes.has(ROLL_NO_SERIES_MATCH_NOTE.code)) {
      notes.push(ROLL_NO_SERIES_MATCH_NOTE);
    }
    return { ok: true, value: { signals, evaluations, notes } };
  };
}

export function evaluateStrategy(input: EvaluateStrategyInput): Result<Evaluation> {
  const result = createStrategyEvaluator(input)(input);
  if (!result.ok) return result;
  const needsIv = dedupeIndicatorSpecs(collectIndicatorSpecs(input.strategy.definition)).some(
    (spec) => spec.kind === "iv_rank",
  );
  // Every proposed entry's own strike-adjustment notes roll up here, unconditionally — unlike
  // `runBacktest`'s own internal use of `createStrategyEvaluator`, this function has no later
  // step that could still refuse the signal, so there is no "rejected proposal" to exclude
  // (issue #269). Concatenated with `createStrategyEvaluator`'s own exit-rule-base notes and
  // deduped by code, not filtered through `strikeAdjustmentNotesOf`'s own two-code whitelist a
  // second time: `result.value.notes` happens to carry only those two codes today, but this
  // merge must survive a future note type joining it there unfiltered.
  const entryLegs = result.value.signals
    .filter((signal): signal is Extract<Signal, { kind: "entry" }> => signal.kind === "entry")
    .flatMap((signal) => signal.proposal.pricing.legs);
  const notesByCode = new Map<Note["code"], Note>();
  for (const note of [...result.value.notes, ...strikeAdjustmentNotesOf(entryLegs)]) {
    notesByCode.set(note.code, note);
  }
  const notes = [...notesByCode.values()];
  return {
    ok: true,
    value: {
      ...result.value,
      notes,
      provenance: {
        engineVersion: ENGINE_VERSION,
        pricingModel: "bsm_continuous_yield",
        truncated: batchTruncationReport({
          candles: input.view.candles,
          corporateActions: input.view.corporateActions,
          impliedVolatilityIndex: input.view.impliedVolatilityIndex,
          macro: input.view.macro,
          dividendYields: input.view.dividendYields,
          instruments: input.instruments,
          at: input.at,
          needsIv,
        }),
        dataVersion: input.view.dataVersion ?? null,
        datasetNotes: input.view.datasetNotes ?? [],
      },
    },
  };
}
