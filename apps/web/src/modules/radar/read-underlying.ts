import {
  conditionIndicators,
  decimalStringSchema,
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
  type EvaluationReason,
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
import type { UncheckedReason, UncheckedRecipe } from "./unchecked";

export interface RadarMatch {
  recipeId: string;
  facts: RadarFacts;
  legs: RadarLeg[];
  suggestion: SuggestionDraft | null;
}

export type UnderlyingRead =
  | {
      ok: true;
      reading: AssetReading;
      matches: RadarMatch[];
      checks: RadarChecks;
      unchecked: UncheckedRecipe[];
    }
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

type EntryCheck =
  | { state: "held" | "conditions_not_met" }
  | {
      state: "not_evaluable";
      reason: EvaluationReason | `engine_error:${EngineErrorCode}` | "unresolved_recipe";
    };

async function checkEntry({
  recipe,
  view,
  ticker,
  at,
}: RecipeEvaluationInput): Promise<EntryCheck> {
  const resolved = resolveRecipe(recipe);
  if (!resolved) return { state: "not_evaluable", reason: "unresolved_recipe" };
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
  if (!evaluation.ok) {
    return { state: "not_evaluable", reason: `engine_error:${evaluation.error.code}` };
  }
  const record = evaluation.value.evaluations.findLast((entry) => entry.ticker === ticker);
  if (!record) return { state: "not_evaluable", reason: "no_candles" };
  const state = entryStateOf(record);
  return state === "not_evaluable" ? { state, reason: record.reason } : { state };
}

// The recipe's entry condition for `ticker` at `at`, exactly as the engine evaluates the recipe
// as a strategy.
export async function recipeEntryState(input: RecipeEvaluationInput): Promise<EntryState> {
  return (await checkEntry(input)).state;
}

// Below any value an indicator takes, so the probe's verdict is never "true": it is "unknown"
// exactly when the engine has no value for the indicator.
const UNREACHABLE_LOW = decimalStringSchema.parse("-1000000000000");

// `engine.indicators` computes over positions, while evaluation also blanks a window with a missing
// session (docs/adr/0050, 0051), so only an evaluation can say which value it lacked.
async function lacksValue(
  input: RecipeEvaluationInput,
  indicator: IndicatorSpec,
): Promise<boolean> {
  const probe = await checkEntry({
    ...input,
    recipe: {
      ...input.recipe,
      definition: {
        ...input.recipe.definition,
        entry: {
          kind: "compare",
          left: { kind: "indicator", indicator },
          comparator: "<",
          right: { kind: "constant", value: UNREACHABLE_LOW },
        },
      },
    },
  });
  return probe.state === "not_evaluable" && probe.reason === "entry_condition_warmup";
}

// `entry_condition_warmup` is the engine's one reason for any value it lacks, so it is narrowed to
// the entry indicators it has no value for. `probes` holds what one underlying already answered.
export async function uncheckedReasons(
  input: RecipeEvaluationInput,
  reason: Extract<EntryCheck, { state: "not_evaluable" }>["reason"],
  probes = new Map<string, Promise<boolean>>(),
): Promise<UncheckedReason[]> {
  if (reason !== "entry_condition_warmup") return [reason];
  const missing = new Set<UncheckedReason>();
  for (const indicator of entrySpecs(input.recipe)) {
    const key = indicatorSpecKey(indicator);
    const probe = probes.get(key) ?? lacksValue(input, indicator);
    probes.set(key, probe);
    if (await probe) missing.add(`missing:${indicator.kind}`);
  }
  return missing.size > 0 ? [...missing] : [reason];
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

async function matchRecipe(
  input: RecipeEvaluationInput,
  series: IndicatorSeries,
): Promise<RadarMatch | null> {
  const lot = await priceRecipeLot(input);
  const facts = factsFor(input.recipe, series);
  if (!lot || !facts) return null;
  return { recipeId: input.recipe.id, facts, legs: lot.legs, suggestion: lot.suggestion };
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
// condition held there and whose legs resolve to listed series, and every recipe whose condition
// could not be checked. Everything is the engine's.
export async function readUnderlying(
  view: MarketView,
  ticker: Ticker,
  at: Instant,
): Promise<UnderlyingRead> {
  const read = await recipeReadings(view, ticker, at);
  if (!read.ok) return read;

  const matches: RadarMatch[] = [];
  const checks: RadarChecks = { checked: 0, notEvaluable: [], unpriced: [] };
  const unchecked: UncheckedRecipe[] = [];
  const probes = new Map<string, Promise<boolean>>();
  for (const recipe of recipes) {
    const input = { recipe, view, ticker, at };
    const check = await checkEntry(input);
    if (check.state === "not_evaluable") {
      checks.notEvaluable.push(recipe.id);
      const reasons = await uncheckedReasons(input, check.reason, probes);
      unchecked.push({ recipeId: recipe.id, reasons });
      continue;
    }
    checks.checked += 1;
    if (check.state !== "held") continue;
    const match = await matchRecipe(input, read.series);
    if (match) matches.push(match);
    else checks.unpriced.push(recipe.id);
  }
  return { ok: true, reading: read.reading, matches, checks, unchecked };
}
