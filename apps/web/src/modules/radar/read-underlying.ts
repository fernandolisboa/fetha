import {
  conditionIndicators,
  indicatorSpecKey,
  type Centavos,
  type ExpirySelection,
  type IndicatorSpec,
  type Instant,
  type Recipe,
  type RiskProfile,
  type SessionDate,
  type Structure,
  type Ticker,
} from "@fetha/contracts";
import {
  engine,
  type AssetReading,
  type EngineErrorCode,
  type EvaluationOutcome,
  type EvaluationRecord,
  type IndicatorSeries,
  type MarketView,
  type OperationPricing,
} from "@fetha/engine";

import { recipes } from "@/modules/strategies";

import { lotLegsOf, type LotLeg } from "./lot-legs";
import { type RadarChecks, type RadarFacts, type RadarLeg } from "./match";
import { recipeStructure } from "./recipe-structure";
import { SUGGESTION_LOT, suggestionFrom, type SuggestionDraft } from "./suggestion";

export interface RadarMatch {
  recipeId: string;
  facts: RadarFacts;
  legs: RadarLeg[];
  suggestion: SuggestionDraft | null;
}

export type UnderlyingRead =
  | { ok: true; reading: AssetReading; matches: RadarMatch[]; checks: RadarChecks }
  | { ok: false; code: EngineErrorCode };

// The outcomes ADR-0014 (Q45) records only after the entry condition held: the radar has no
// capital to size against, so `unsizeable` (no_declared_capital) is the usual one.
const conditionHeldOutcomes: ReadonlySet<EvaluationOutcome> = new Set([
  "signal",
  "unsizeable",
  "no_series_match",
  "degenerate_strikes",
]);

function entrySpecs(recipe: Recipe): IndicatorSpec[] {
  const unique = new Map(
    conditionIndicators(recipe.definition.entry).map((spec) => [indicatorSpecKey(spec), spec]),
  );
  return [...unique.values()];
}

export function factsFor(recipe: Recipe, series: IndicatorSeries): RadarFacts | null {
  const close = series.candles.at(-1)?.close;
  if (!close) return null;
  const last = new Map(
    series.series.map((entry) => [indicatorSpecKey(entry.indicator), entry.values.at(-1) ?? null]),
  );
  return {
    close,
    indicators: entrySpecs(recipe).map((indicator) => ({
      indicator,
      value: last.get(indicatorSpecKey(indicator)) ?? null,
    })),
  };
}

function legsOf(pricing: OperationPricing, view: MarketView, at: Instant): RadarLeg[] {
  return pricing.legs.map(({ leg }) => {
    if (leg.role === "stock") {
      return { role: "stock", side: leg.side, ticker: leg.ticker, strike: null, expiry: null };
    }
    const series = view.optionSeries
      .filter((candidate) => candidate.ticker === leg.ticker && candidate.asOf <= at)
      .reduce<MarketView["optionSeries"][number] | null>(
        (latest, candidate) => (!latest || candidate.asOf > latest.asOf ? candidate : latest),
        null,
      );
    return {
      role: leg.role,
      side: leg.side,
      ticker: leg.ticker,
      strike: series?.strike ?? null,
      expiry: series?.expiry ?? null,
    };
  });
}

interface ResolvedRecipe {
  structure: Structure;
  expiry: ExpirySelection;
}

function resolveRecipe(recipe: Recipe): ResolvedRecipe | null {
  const structure = recipeStructure(recipe);
  const { expiry } = recipe.definition;
  return structure && expiry ? { structure, expiry } : null;
}

export interface RecipeEvaluationInput {
  recipe: Recipe;
  view: MarketView;
  ticker: Ticker;
  at: Instant;
}

// `not_evaluable` is the engine saying it cannot tell (`insufficient_data`: a warm-up, a missing
// IV point), which is not the same as the conditions not holding.
export type EntryState = "held" | "conditions_not_met" | "not_evaluable";

export function entryStateOf({
  outcome,
  reason,
}: Pick<EvaluationRecord, "outcome" | "reason">): EntryState {
  if (conditionHeldOutcomes.has(outcome)) return "held";
  // The entry condition held and only the proposal lacked market data (docs/adr/0100).
  if (reason === "insufficient_market_data_for_proposal") return "held";
  return outcome === "conditions_not_met" ? "conditions_not_met" : "not_evaluable";
}

// The recipe's entry condition for `ticker` at `at`, exactly as the engine evaluates the recipe
// as a strategy.
export async function recipeEntryState({
  recipe,
  view,
  ticker,
  at,
}: RecipeEvaluationInput): Promise<EntryState> {
  const resolved = resolveRecipe(recipe);
  if (!resolved) return "not_evaluable";
  const evaluation = await engine.evaluateStrategy({
    view,
    strategy: {
      id: `recipe:${recipe.id}`,
      definition: recipe.definition,
      structure: resolved.structure,
    },
    instruments: [ticker],
    at,
  });
  if (!evaluation.ok) return "not_evaluable";
  const record = evaluation.value.evaluations.findLast((entry) => entry.ticker === ticker);
  return record ? entryStateOf(record) : "not_evaluable";
}

export interface PricedLot {
  pricing: OperationPricing;
  legs: RadarLeg[];
  suggestion: SuggestionDraft | null;
}

// One standard lot, never a position size: sizing to a capital is the user's (docs/adr/0067).
// The nightly scan passes no risk profile; the on-demand research (docs/adr/0075) passes the
// user's, so the engine reports the limits the lot breaches.
export async function priceRecipeLot({
  recipe,
  view,
  ticker,
  at,
  riskProfile,
  openOperationCount,
}: RecipeEvaluationInput & {
  riskProfile?: RiskProfile;
  openOperationCount?: number;
}): Promise<PricedLot | null> {
  const resolved = resolveRecipe(recipe);
  if (!resolved) return null;
  const pricing = await engine.priceOperation({
    view,
    at,
    legs: {
      structure: resolved.structure,
      underlying: ticker,
      strikes: recipe.definition.strikes,
      expiry: resolved.expiry,
      quantity: SUGGESTION_LOT,
    },
    ...(riskProfile ? { riskProfile } : {}),
    ...(openOperationCount === undefined ? {} : { openOperationCount }),
  });
  if (!pricing.ok) return null;
  const legs = legsOf(pricing.value, view, at);
  return { pricing: pricing.value, legs, suggestion: suggestionFrom(pricing.value, legs) };
}

export interface ResearchLot {
  pricing: OperationPricing;
  maxLoss: Centavos;
  legs: LotLeg[];
  expiry: SessionDate;
}

export function researchLot(lot: PricedLot | null): ResearchLot | null {
  const draft = lot?.suggestion;
  if (!lot || !draft) return null;
  const { maxLoss } = draft.pricing;
  const legs = lotLegsOf(
    draft.pricing.legs.map((valuation) => valuation.leg),
    draft.pricing.legs.map((valuation) => valuation.price),
    lot.legs,
  );
  if (maxLoss === "unbounded" || !legs) return null;
  return { pricing: draft.pricing, maxLoss, legs, expiry: draft.horizon };
}

type RecipeCheck =
  { state: Exclude<EntryState, "held"> | "unpriced" } | { state: "matched"; match: RadarMatch };

async function checkRecipe(
  input: RecipeEvaluationInput,
  series: IndicatorSeries,
): Promise<RecipeCheck> {
  const state = await recipeEntryState(input);
  if (state !== "held") return { state };
  const lot = await priceRecipeLot(input);
  const facts = factsFor(input.recipe, series);
  if (!lot || !facts) return { state: "unpriced" };
  return {
    state: "matched",
    match: { recipeId: input.recipe.id, facts, legs: lot.legs, suggestion: lot.suggestion },
  };
}

// The asset reading plus the series of every indicator any recipe of the book reads, at `at`.
export async function recipeReadings(
  view: MarketView,
  ticker: Ticker,
  at: Instant,
): Promise<
  | { ok: true; reading: AssetReading; series: IndicatorSeries }
  | { ok: false; code: EngineErrorCode }
> {
  const reading = await engine.assetReading({ view, ticker, at });
  if (!reading.ok) return { ok: false, code: reading.error.code };

  const specs = new Map(
    recipes.flatMap(entrySpecs).map((spec) => [indicatorSpecKey(spec), spec] as const),
  );
  const series = await engine.indicators({
    view,
    ticker,
    timeframe: "D1",
    indicators: [...specs.values()],
    at,
  });
  if (!series.ok) return { ok: false, code: series.error.code };
  return { ok: true, reading: reading.value, series: series.value };
}

// One underlying at one closed session: its asset reading and every recipe whose entry
// condition held there and whose legs resolve to listed series. Everything is the engine's.
export async function readUnderlying(
  view: MarketView,
  ticker: Ticker,
  at: Instant,
): Promise<UnderlyingRead> {
  const read = await recipeReadings(view, ticker, at);
  if (!read.ok) return read;

  const matches: RadarMatch[] = [];
  const checks: RadarChecks = { checked: 0, notEvaluable: [], unpriced: [] };
  for (const recipe of recipes) {
    const check = await checkRecipe({ recipe, view, ticker, at }, read.series);
    if (check.state === "not_evaluable") {
      checks.notEvaluable.push(recipe.id);
      continue;
    }
    checks.checked += 1;
    if (check.state === "unpriced") checks.unpriced.push(recipe.id);
    if (check.state === "matched") matches.push(check.match);
  }
  return { ok: true, reading: read.reading, matches, checks };
}
