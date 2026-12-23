import {
  instantSchema,
  sessionDateSchema,
  type Centavos,
  type Condition,
  type DecimalString,
  type Instant,
  type Recipe,
  type SessionDate,
  type Structure,
  type Ticker,
} from "@fetha/contracts";
import type { AssetReading, MarketView, OperationPricing } from "@fetha/engine";

import type { Database } from "@/db/client";
import { AccountRateLimitExceededError, enforceAccountRateLimit } from "@/modules/auth";
import { lessonHrefForStructure } from "@/modules/learning";
import {
  buildRadarView,
  latestCandle,
  latestIngestedSession,
  latestSessionOnOrBefore,
  optionRegistryBehindSince,
  tradingSessionForDate,
} from "@/modules/market-data";
import { DEFAULT_RISK_PROFILE, type RiskContext } from "@/modules/portfolio";
import { conditionLines, recipeSummary, type RuleLine } from "@/modules/recipes";
import { recipeById, recipes } from "@/modules/strategies";

import {
  entryParts,
  operationKind,
  placeHeldRecipe,
  type HeldOutReason,
  type OperationKind,
} from "./asset-operations-rules";
import { observeOperand } from "./components/radar-facts";
import type { LotLeg } from "./lot-legs";
import type { RadarFacts } from "./match";
import {
  factsFor,
  priceRecipeLot,
  recipeEntryState,
  recipeReadings,
  researchLot,
  type EntryState,
  type ResearchLot,
} from "./read-underlying";
import { recipeStructure } from "./recipe-structure";
import { assessIdea, sessionsAfter, type IdeaAlert } from "./research-rules";

export interface AssetOperation {
  recipeId: string;
  underlying: Ticker;
  structure: { id: string; name: string };
  kind: OperationKind;
  legCount: number;
  summary: string | null;
  lessonHref: string | null;
  expiry: SessionDate;
  sessionsToExpiry: number;
  legs: LotLeg[];
  netPremium: Centavos;
  maxLoss: Centavos;
  maxGain: Centavos | "unbounded";
  breakEvens: DecimalString[];
  alerts: IdeaAlert[];
  chart: Pick<OperationPricing, "payoff" | "spot">;
  probabilityOfProfit: DecimalString | null;
}

interface NamedRecipe {
  recipeId: string;
  name: string;
}

export interface RecipeHeldOut extends NamedRecipe {
  reason: HeldOutReason;
}

export interface RecipeOut extends NamedRecipe {
  kind: OperationKind;
  legCount: number;
  // One entry per part of the recipe's rule that failed, or that there was no data to check.
  conditions: RuleLine[][];
  figures: { maxLoss: Centavos; maxGain: Centavos | "unbounded" } | null;
}

export interface AssetOperations {
  close: SessionDate;
  // The registry's session when it trails the close: newer series are unknown to every recipe.
  registryBehindSince: SessionDate | null;
  options: Pick<AssetReading["options"], "label" | "tradedSeries">;
  recipesInBook: number;
  recipesChecked: number;
  holding: AssetOperation[];
  heldButOut: RecipeHeldOut[];
  notHolding: RecipeOut[];
  notEvaluable: RecipeOut[];
  usingDefaultProfile: boolean;
  timedOut: boolean;
}

export type AssetOperationsOutcome =
  | { status: "ok"; operations: AssetOperations }
  | { status: "no_data" }
  | { status: "stale"; lastClose: SessionDate; newestClose: SessionDate }
  | { status: "no_options"; close: SessionDate; registryBehindSince: SessionDate | null };

export const ASSET_OPERATIONS_BUDGET_MS = 30_000;
const RECIPE_LOT_RATE_LIMIT = { windowSeconds: 60, max: 30 };

export interface AssetOperationsInput extends RiskContext {
  now: Date;
  deadlineAt: number;
}

type ViewAtClose =
  | {
      status: "ok";
      view: MarketView;
      close: SessionDate;
      at: Instant;
      registryBehindSince: SessionDate | null;
    }
  | Exclude<AssetOperationsOutcome, { status: "ok" }>;

async function viewAtNewestClose(db: Database, ticker: Ticker, now: Date): Promise<ViewAtClose> {
  const [latest, candle, ingested] = await Promise.all([
    latestSessionOnOrBefore(db, now),
    latestCandle(db, ticker),
    latestIngestedSession(db),
  ]);
  if (!latest || !candle) return { status: "no_data" };
  const session = candle.session < latest.date ? candle.session : latest.date;
  if (ingested && session < ingested) {
    return {
      status: "stale",
      lastClose: sessionDateSchema.parse(session),
      newestClose: sessionDateSchema.parse(ingested),
    };
  }
  const trading = await tradingSessionForDate(db, session);
  if (!trading) return { status: "no_data" };
  const at = instantSchema.parse(trading.close);
  const [view, registryBehindSince] = await Promise.all([
    buildRadarView(db, ticker, new Date(at)),
    optionRegistryBehindSince(db, trading.date),
  ]);
  if (view.optionSeries.length === 0) {
    return { status: "no_options", close: trading.date, registryBehindSince };
  }
  return { status: "ok", view, close: trading.date, at, registryBehindSince };
}

interface Evaluation {
  input: AssetOperationsInput;
  ticker: Ticker;
  view: MarketView;
  close: SessionDate;
  at: Instant;
  partStates: Map<string, EntryState>;
}

async function partsInState(
  evaluation: Evaluation,
  recipe: Recipe,
  wanted: EntryState,
): Promise<Condition[]> {
  const { view, ticker, at, partStates } = evaluation;
  const parts: Condition[] = [];
  for (const part of entryParts(recipe.definition.entry)) {
    const key = JSON.stringify(part);
    let state = partStates.get(key);
    if (state === undefined) {
      state = await recipeEntryState({
        recipe: { ...recipe, definition: { ...recipe.definition, entry: part } },
        view,
        ticker,
        at,
      });
      partStates.set(key, state);
    }
    if (state === wanted) parts.push(part);
  }
  return parts.length > 0 ? parts : [recipe.definition.entry];
}

function conditionTexts(parts: readonly Condition[], facts: RadarFacts | null): RuleLine[][] {
  return parts.map((part) =>
    conditionLines(part, 0, (operand) => {
      if (!facts) return null;
      const known = facts.indicators.filter((entry) => entry.value !== null);
      return observeOperand(operand, { ...facts, indicators: known });
    }),
  );
}

async function lotFor(
  evaluation: Evaluation,
  recipe: Recipe,
): Promise<{
  lot: ResearchLot;
  sessionsToExpiry: number;
  assessment: ReturnType<typeof assessIdea>;
} | null> {
  const { input, view, ticker, close, at } = evaluation;
  const profile = input.riskProfile ?? DEFAULT_RISK_PROFILE;
  const lot = researchLot(
    await priceRecipeLot({
      recipe,
      view,
      ticker,
      at,
      riskProfile: profile,
      openOperationCount: input.openOperationCount,
    }),
  );
  if (!lot) return null;
  const sessionsToExpiry = sessionsAfter(
    view.calendar.map((session) => session.date),
    close,
    lot.expiry,
  );
  const assessment = assessIdea({
    ruleHolds: true,
    foundOn: close,
    maxLoss: lot.maxLoss,
    sessionsToExpiry,
    declaredCapital: profile.declaredCapital,
    breaches: lot.pricing.limitBreaches,
  });
  return { lot, sessionsToExpiry, assessment };
}

function cardOf(
  ticker: Ticker,
  recipe: Recipe,
  structure: Structure,
  lot: ResearchLot,
  sessionsToExpiry: number,
  alerts: IdeaAlert[],
): AssetOperation {
  return {
    recipeId: recipe.id,
    underlying: ticker,
    structure: { id: structure.id, name: structure.name },
    kind: operationKind(lot.legs),
    legCount: lot.legs.length,
    summary: recipeSummary(recipe.id),
    lessonHref: lessonHrefForStructure(structure.id),
    expiry: lot.expiry,
    sessionsToExpiry,
    legs: lot.legs,
    netPremium: lot.pricing.netPremium,
    maxLoss: lot.maxLoss,
    maxGain: lot.pricing.maxGain,
    breakEvens: lot.pricing.breakEvens,
    alerts,
    chart: { payoff: lot.pricing.payoff, spot: lot.pricing.spot },
    probabilityOfProfit: lot.pricing.probabilityOfProfit?.probability ?? null,
  };
}

// Every recipe of the book checked on one asset at its newest close (docs/adr/0100): the
// engine's answer only, nothing stored and no AI.
export async function findAssetOperations(
  db: Database,
  ticker: Ticker,
  input: AssetOperationsInput,
): Promise<AssetOperationsOutcome> {
  const resolved = await viewAtNewestClose(db, ticker, input.now);
  if (resolved.status !== "ok") return resolved;
  const { view, close, at, registryBehindSince } = resolved;
  const read = await recipeReadings(view, ticker, at);
  if (!read.ok) return { status: "no_data" };

  const evaluation: Evaluation = { input, ticker, view, close, at, partStates: new Map() };
  const operations: AssetOperations = {
    close,
    registryBehindSince,
    options: { label: read.reading.options.label, tradedSeries: read.reading.options.tradedSeries },
    recipesInBook: recipes.length,
    recipesChecked: 0,
    holding: [],
    heldButOut: [],
    notHolding: [],
    notEvaluable: [],
    usingDefaultProfile: input.riskProfile === null,
    timedOut: false,
  };

  for (const recipe of recipes) {
    if (Date.now() >= input.deadlineAt) {
      operations.timedOut = true;
      break;
    }
    const structure = recipeStructure(recipe);
    if (!structure) continue;
    operations.recipesChecked += 1;
    const named = { recipeId: recipe.id, name: recipe.definition.name };
    const state = await recipeEntryState({ recipe, view, ticker, at });
    const priced = state === "not_evaluable" ? null : await lotFor(evaluation, recipe);

    if (state === "held") {
      const placement = placeHeldRecipe(priced?.assessment ?? null);
      if (placement.group === "heldButOut") {
        operations.heldButOut.push({ ...named, reason: placement.reason });
      } else if (priced?.assessment.kind === "idea") {
        operations.holding.push(
          cardOf(
            ticker,
            recipe,
            structure,
            priced.lot,
            priced.sessionsToExpiry,
            priced.assessment.alerts,
          ),
        );
      }
      continue;
    }

    const parts = await partsInState(evaluation, recipe, state);
    const legs = priced?.lot.legs ?? structure.legs;
    const out: RecipeOut = {
      ...named,
      kind: operationKind(legs),
      legCount: legs.length,
      // A series ranks the points it has; the engine refuses a window with a gap. On a condition it
      // could not decide, that figure would contradict "missing data".
      conditions: conditionTexts(
        parts,
        state === "not_evaluable" ? null : factsFor(recipe, read.series),
      ),
      figures:
        priced?.assessment.kind === "idea"
          ? { maxLoss: priced.lot.maxLoss, maxGain: priced.lot.pricing.maxGain }
          : null,
    };
    (state === "conditions_not_met" ? operations.notHolding : operations.notEvaluable).push(out);
  }
  return { status: "ok", operations };
}

export interface RecipeLot {
  structureId: string;
  // Null when the lot cannot be priced at the newest close, or the account asked too often.
  legs: LotLeg[] | null;
}

// The lot the builder's `?receita=` link fills, priced again on the server at the same close as
// the card; no leg ever travels in the URL. Null when the book holds no such recipe.
export async function recipeLotFor(
  db: Database,
  email: string,
  ticker: Ticker,
  recipeId: string,
  now: Date = new Date(),
): Promise<RecipeLot | null> {
  const recipe = recipeById(recipeId);
  if (!recipe) return null;
  const { structureId } = recipe.definition;
  try {
    await enforceAccountRateLimit(db, email, "radar/recipe-lot", RECIPE_LOT_RATE_LIMIT);
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) return { structureId, legs: null };
    throw error;
  }
  const resolved = await viewAtNewestClose(db, ticker, now);
  if (resolved.status !== "ok") return { structureId, legs: null };
  const { view, at } = resolved;
  const lot = researchLot(await priceRecipeLot({ recipe, view, ticker, at }));
  return { structureId, legs: lot?.legs ?? null };
}
