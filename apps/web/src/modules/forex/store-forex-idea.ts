import { engine } from "@fetha/engine";

import type { ForexBrlRisk } from "./brl-equivalent";
import { computeForexIdeaDefinitionDigest } from "./forex-idea-digest";
import type { ForexBrlRiskSnapshot } from "./forex-idea-snapshot";
import type { ForexIdeaWithBrl } from "./find-my-forex-ideas";
import type { NewForexIdea } from "./forex-ideas-repository";
import { forexStrategyById } from "./strategy-catalog";

// `ForexBrlRisk`'s "ok" risk is always a BRL amount (`priceForexBrlRisk` only ever prices into a
// BRL account): the literal the stored snapshot's schema requires, never produced by a wider
// `ForexAccountCurrency` at runtime.
function toBrlSnapshot(brl: ForexBrlRisk): ForexBrlRiskSnapshot {
  if (brl.status !== "ok") return brl;
  return { ...brl, risk: { currency: "BRL", minorUnits: brl.risk.minorUnits } };
}

// docs/adr/0090 sections 6, 8 and 12: the full snapshot one found idea is stored with, from the
// context `findMyForexIdeas` found it in. The strategy's own catalog definition is the idea's
// stored fact (section 9, step 2 drops none of it — scoring only strips the entry when deriving
// its own definition from this one).
export function toNewForexIdea(outcome: ForexIdeaWithBrl): NewForexIdea | null {
  const entry = forexStrategyById(outcome.strategyId);
  if (entry === null) return null;
  return {
    strategyId: outcome.strategyId,
    definition: entry.definition,
    definitionDigest: computeForexIdeaDefinitionDigest(entry.definition),
    pair: outcome.pair,
    timeframe: outcome.timeframe,
    side: outcome.signal.side,
    signalAt: outcome.signal.at,
    signalSession: outcome.signal.session,
    signalBar: outcome.signalBar,
    source: outcome.context.source,
    settings: {
      account: { currency: outcome.context.accountCurrency },
      instrument: outcome.context.instrument,
      capitalMinor: outcome.context.capitalMinor,
      fraction: outcome.context.riskFraction,
      slippagePips: outcome.context.slippagePips,
    },
    signal: outcome.signal,
    pricing: outcome.pricing,
    pricingBrl: toBrlSnapshot(outcome.brl),
    timeLimit: outcome.timeLimit,
    engineVersion: engine.capabilities().engineVersion,
  };
}
