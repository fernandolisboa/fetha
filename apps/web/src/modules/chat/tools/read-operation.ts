import { z } from "zod";
import type { OperationLeg } from "@fetha/engine";
import type { AnalysisFacts, ContemplatedLeg, PlanRules } from "@fetha/contracts";

import { formatBRL, formatPriceBRL } from "@/lib/format/brl";
import { formatDate, formatSessionDate } from "@/lib/format/date-time";
import { genericFact } from "@/modules/decisions";
import { getMyPlanRulesByOperation, planRulesFor } from "@/modules/plans";
import { getMyRollChain, type EntryPayoff, type HeldOperation } from "@/modules/portfolio";

import { operationSubject, readSubject, type OperationSubject } from "./operation-subject";
import {
  assumedPricesOf,
  operationPricingFacts,
  optionSeriesFacts,
  priceListFacts,
  pricesSchema,
  probabilityFact,
  readingError,
  refusedPrices,
  sessionsOf,
} from "./prices";
import { catalogMatch, resolveLegs, type ResolvedLeg } from "./resolve-legs";
import {
  assetCandle,
  clipped,
  CONTRACT_SIZE,
  defineTool,
  failed,
  MAX_FACT_TEXT,
  marketFacts,
  priceText,
  UNAVAILABLE,
  UNKNOWN_TICKER,
} from "./shared";

const MAX_ROLL_MONTHS = 60;
const MAX_SUMMARY_PARTS = 20;

// A plan's summary is longer than one fact may be: cut between words, never inside a figure.
function summaryParts(summary: string): string[] {
  const parts: string[] = [];
  for (const word of summary.split(" ")) {
    const last = parts.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= MAX_FACT_TEXT) {
      parts[parts.length - 1] = `${last} ${word}`;
    } else {
      parts.push(clipped(word));
    }
  }
  return parts.slice(0, MAX_SUMMARY_PARTS);
}

function rulesFacts(rules: Pick<PlanRules, "exitRules" | "roll">): AnalysisFacts {
  return {
    exitRules: rules.exitRules.map(({ rule, session }) => ({
      rule: genericFact(rule),
      session: session && formatSessionDate(session),
    })),
    roll: {
      applies: genericFact(rules.roll.applies),
      session: rules.roll.session && formatSessionDate(rules.roll.session),
    },
  };
}

function legFacts(leg: ContemplatedLeg): AnalysisFacts {
  return { role: leg.role, side: leg.side, ticker: leg.ticker, quantity: String(leg.quantity) };
}

function atPricesPaidFacts(atEntry: EntryPayoff): AnalysisFacts | null {
  if (atEntry.kind !== "priced") return null;
  const { maxLoss, maxGain, breakEvens } = atEntry.pricing;
  return {
    maxLoss: maxLoss === "unbounded" ? "ilimitada" : formatBRL(maxLoss),
    maxGain: maxGain === "unbounded" ? "ilimitado" : formatBRL(maxGain),
    breakEvens: breakEvens.map((price) => formatPriceBRL(price)),
  };
}

async function rollFacts(operationId: string): Promise<AnalysisFacts[] | null> {
  const rows = await getMyRollChain(operationId);
  if (rows.flatMap((row) => row.operationIds).length < 2) return null;
  return rows.slice(-MAX_ROLL_MONTHS).map((row) => ({
    month: `${row.month.slice(5, 7)}/${row.month.slice(0, 4)}`,
    net: formatBRL(row.netCentavos),
    open: genericFact(row.openOperationId !== null),
  }));
}

function planFacts(rules: PlanRules | undefined): AnalysisFacts | null {
  return rules ? { summary: summaryParts(rules.summary), ...rulesFacts(rules) } : null;
}

// A held leg is on today's basis unless an event could not be applied, and then the name says it
// is still on the opening's.
function heldLegFacts(held: HeldOperation, leg: OperationLeg, adjusted: boolean): AnalysisFacts {
  const price = priceText(held.underlying, leg.entryPrice);
  const quantity = String(leg.quantity);
  const names = { role: leg.role, side: leg.side, ticker: leg.ticker };
  return adjusted
    ? { ...names, quantityAtOpening: quantity, entryPriceAtOpening: price }
    : { ...names, quantity, entryPrice: price };
}

async function kindFacts(
  operation: OperationSubject,
  resolved: readonly ResolvedLeg[] | null,
  adjusted: boolean,
): Promise<AnalysisFacts> {
  switch (operation.kind) {
    case "held_operation": {
      const { held } = operation;
      const plans = [...(await getMyPlanRulesByOperation()).values()];
      return {
        openedAt: formatSessionDate(held.openedAt),
        legs: held.legs.map((leg) => heldLegFacts(held, leg, adjusted)),
        rules: planFacts(plans.find((plan) => plan.operationId === held.id)?.rules),
        rolls: await rollFacts(held.id),
      };
    }
    case "contemplated_operation": {
      const rules = (await getMyPlanRulesByOperation()).get(operation.operation.id)?.rules;
      return {
        savedAt: formatDate(operation.operation.createdAt),
        legs: operation.legs.map(legFacts),
        rules: planFacts(rules),
      };
    }
    case "suggestion": {
      const { suggestion, underlying } = operation;
      const { recipe } = suggestion;
      return {
        foundOn: formatSessionDate(suggestion.session),
        expiry: formatSessionDate(suggestion.horizon),
        legs: operation.legs.map((leg) => {
          const entry = suggestion.entryLegs.find(
            (candidate) => candidate.ticker === leg.ticker && candidate.side === leg.side,
          );
          return {
            ...legFacts(leg),
            entryPrice: entry ? priceText(underlying, entry.entryPrice) : null,
          };
        }),
        recipe: {
          expectedMove: recipe.expectedMove,
          ivRegime: recipe.ivRegime,
          entry: genericFact(recipe.definition.entry),
          exit: genericFact(recipe.definition.exit),
        },
      };
    }
    case "draft_operation": {
      const { recipeId } = operation.draft;
      const expiry = resolved?.find((leg) => leg.expiry)?.expiry ?? null;
      const rules = recipeId ? await planRulesFor(recipeId, expiry) : null;
      return {
        legs: operation.legs.map(legFacts),
        rules: rules && rulesFacts(rules),
      };
    }
  }
}

export const readOperationTool = defineTool({
  name: "read_operation",
  description:
    "The operation on the screen (held, saved or planned, suggested by Fetha, or still being " +
    "built): its legs, its value and risk at the latest close, and what is known about how it " +
    "was opened and when to leave it. Optional prices replace closes with prices the investor " +
    "wrote in this conversation, never any other; an option left out while the underlying's " +
    "price is given is estimated. It takes no identifier and changes nothing.",
  schema: z.strictObject({ prices: pricesSchema }),
  async execute(context, { prices: typed = [] }) {
    const found = await operationSubject(context);
    if (!found.ok) return failed(found.error);
    const { operation } = found;
    const { underlying, legs } = operation;
    const refused = refusedPrices(context, typed, [underlying, ...legs.map((leg) => leg.ticker)]);
    if (refused) return failed(refused);
    const candle = await assetCandle(context.db, underlying);
    if (!candle) return failed(UNKNOWN_TICKER);

    const result = await readSubject(operation, typed);
    if (result.status !== "ok") return failed(readingError(result.status));
    const { reading, held } = result;
    const current = reading.pricing.legs.map((valuation) => valuation.leg);
    if (current.length === 0) return failed(UNAVAILABLE);
    const resolved = await resolveLegs(context.db, context.now, underlying, current);
    const match = await catalogMatch(underlying, resolved);

    return marketFacts(
      underlying,
      [
        { ticker: underlying, session: candle.session },
        ...sessionsOf(reading.prices).filter((read) => read.ticker !== underlying),
      ],
      {
        kind: operation.kind,
        underlying,
        session: formatSessionDate(candle.session),
        structure: match.name,
        contractSize: String(CONTRACT_SIZE),
        optionSeries: optionSeriesFacts(underlying, resolved ?? [], reading.prices),
        prices: priceListFacts(underlying, reading.prices),
        pricing: withoutPriceSource(operationPricingFacts(reading)),
        probabilityOfProfit: probabilityFact(reading),
        ...(await kindFacts(
          operation,
          resolved,
          operation.kind === "held_operation" &&
            held?.atEntry.kind === "adjusted" &&
            operation.held.basisAt === operation.held.openedAt,
        )),
        ...(held
          ? {
              resultSoFar: held.unrealizedPnl === null ? null : formatBRL(held.unrealizedPnl),
              atPricesPaid: atPricesPaidFacts(held.atEntry),
              notes: held.atEntry.kind === "adjusted" ? ["adjusted_since_opening"] : [],
            }
          : {}),
      },
      match.structure,
      assumedPricesOf(reading.prices),
    );
  },
});

function withoutPriceSource(pricing: AnalysisFacts): AnalysisFacts {
  return {
    ...pricing,
    legs: (pricing.legs as AnalysisFacts[]).map((leg) =>
      Object.fromEntries(Object.entries(leg).filter(([key]) => key !== "priceSource")),
    ),
  };
}
