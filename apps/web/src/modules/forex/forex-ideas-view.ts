import type { ForexPair, ForexStrategyEvidence } from "@fetha/contracts";

import type { ForexBrlRisk } from "./brl-equivalent";
import { engineErrorCopy } from "./engine-error-copy";
import type { ForexIdeaFound, ForexIdeaOutcome } from "./find-forex-ideas";
import { forexCandleSlots } from "./forex-calendar";
import { forexPairLabel } from "./forex-types";
import type { StoredForexIdeaRow } from "./forex-ideas-repository";
import { forexIdeaCardModel, type ForexIdeaCardModel } from "./idea-card-model";
import { forexStrategyById } from "./strategy-catalog";
import { t } from "./strings";

export type ForexIdeaOutcomeCopy = {
  strategyId: string;
  pair: ForexPair;
  message: string;
};

export type ForexIdeasActionView = {
  // `continuesAt` is the instant of *this click's* signal bar when the run reported a side that
  // already had an open idea (docs/adr/0090 section 8): the row the engine refused to write, kept
  // here only so the display can say "o sinal continua" at that newer time. `null` for a brand
  // new idea (`isNew: true`), which is simply open, not continuing anything yet.
  cards: {
    ideaId: string;
    isNew: boolean;
    continuesAt: string | null;
    model: ForexIdeaCardModel;
  }[];
  openIdeas: { ideaId: string; barsOpen: number; model: ForexIdeaCardModel }[];
  outcomes: ForexIdeaOutcomeCopy[];
};

// docs/adr/0090 section 11: fixed copy only, never an engine `message`, for a strategy×pair with
// no idea.
export function forexIdeaOutcomeCopy(outcome: Exclude<ForexIdeaOutcome, ForexIdeaFound>): string {
  switch (outcome.kind) {
    case "no_signal":
      return t.outcomes.no_signal;
    case "awaiting_data":
      return t.outcomes.awaiting_data;
    case "spread_missing":
      return t.outcomes.spread_missing;
    case "no_room":
      return t.outcomes.no_room;
    case "insufficient_data":
      return t.outcomes.insufficientData(outcome.needed.instruments.map(forexPairLabel));
    case "engine_error":
      return engineErrorCopy(outcome.code, outcome.path);
  }
}

function strategyNameAndEvidence(
  strategyId: string,
): { name: string; evidence: ForexStrategyEvidence } | null {
  const entry = forexStrategyById(strategyId);
  return entry === null ? null : { name: entry.definition.name, evidence: entry.evidence };
}

export function cardModelFor(idea: ForexIdeaFound, brl: ForexBrlRisk): ForexIdeaCardModel | null {
  const found = strategyNameAndEvidence(idea.strategyId);
  if (found === null) return null;
  return forexIdeaCardModel(idea, found.evidence, found.name, brl);
}

// The signal bar aside, how many of the strategy's own bars have closed since it (section 8's
// "how many bars they have been open").
export function barsOpenSince(
  signalAt: string,
  timeframe: StoredForexIdeaRow["timeframe"],
  now: Date,
): number {
  const slots = forexCandleSlots(new Date(signalAt), now, timeframe);
  return slots.filter((slot) => slot.close > signalAt && Date.parse(slot.close) <= now.getTime())
    .length;
}

export function storedIdeaToFound(idea: StoredForexIdeaRow): ForexIdeaFound {
  return {
    kind: "idea",
    strategyId: idea.strategyId,
    pair: idea.pair,
    timeframe: idea.timeframe,
    signal: idea.signal,
    pricing: idea.pricing,
    signalBar: idea.signalBar,
    timeLimit: idea.timeLimit,
    slippagePips: idea.settings.slippagePips,
  };
}

export function brlFromSnapshot(stored: StoredForexIdeaRow): ForexBrlRisk {
  return stored.pricingBrl;
}
