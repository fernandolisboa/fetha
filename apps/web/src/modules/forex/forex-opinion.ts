import type { AnalysisVerdictDecision } from "@fetha/contracts";

import type { ForexIdeaCardModel } from "./idea-card-model";
import type { ForexNewIdeaEntry } from "./forex-ideas-order";
import type { ForexPair } from "./forex-types";

// docs/adr/0090 section 14, the facts builder's own cap (`MAX_FOREX_RESEARCH_IDEAS_SENT` in
// `decisions`): at most this many of the latest click's fresh ideas are ever sent for a verdict.
export const MAX_FOREX_OPINION_IDEAS = 20;

// A labeled verdict on one idea: `alerts` are already pt-BR strings (the action labels them
// server-side with `decisions`' own copy), never the raw alert codes, so `forex` never needs that
// closed list's wording.
export interface ForexOpinionVerdictView {
  ideaId: string;
  verdict: AnalysisVerdictDecision;
  justification: string;
  alerts: string[];
}

export type AskForexOpinionStatus =
  | "ok"
  | "invalid"
  | "no_key"
  | "key_unreadable"
  | "cap_reached"
  | "rate_limited"
  | "rejected"
  | "failed"
  | "nothing_to_judge";

// Mirrors `AskForexOpinionActionResult` from `decisions/forex-research-actions.ts`: `forex` may
// not import `decisions` (ARCHITECTURE.md), so the page wires the real server action into this
// module's components, which only need this action's shape to compile against.
export interface AskForexOpinionActionResult {
  status: AskForexOpinionStatus;
  overview?: string;
  verdicts: ForexOpinionVerdictView[];
  notice?: string;
}

export type AskForexOpinionAction = (
  ideaIds: readonly string[],
) => Promise<AskForexOpinionActionResult>;

// The ids a click sends for a verdict (docs/adr/0090 section 14): the latest click's own fresh
// ideas, in screen order, at most `MAX_FOREX_OPINION_IDEAS`.
export function forexOpinionIdeaIds(fresh: readonly ForexNewIdeaEntry[]): string[] {
  return fresh.slice(0, MAX_FOREX_OPINION_IDEAS).map((entry) => entry.ideaId);
}

export interface ForexOpinionCard {
  ideaId: string;
  strategyId: string;
  pair: ForexPair;
  model: ForexIdeaCardModel;
  verdict: ForexOpinionVerdictView;
}

export type ForexOpinionGroups = Record<AnalysisVerdictDecision, ForexOpinionCard[]>;

// Regroups the click's fresh cards by their verdict (docs/adr/0090 section 14's "Eu entraria" /
// "Eu esperaria" / "Eu não entraria"), keeping each group in screen order; a fresh idea with no
// verdict in the answer (never sent, or dropped by the server) is simply absent from every group.
export function groupForexOpinionCards(
  fresh: readonly ForexNewIdeaEntry[],
  verdicts: readonly ForexOpinionVerdictView[],
): ForexOpinionGroups {
  const byIdeaId = new Map(verdicts.map((verdict) => [verdict.ideaId, verdict]));
  const groups: ForexOpinionGroups = { enter: [], wait: [], do_not_enter: [] };
  for (const entry of fresh) {
    const verdict = byIdeaId.get(entry.ideaId);
    if (verdict === undefined) continue;
    groups[verdict.verdict].push({
      ideaId: entry.ideaId,
      strategyId: entry.strategyId,
      pair: entry.pair,
      model: entry.model,
      verdict,
    });
  }
  return groups;
}
