import type { AnalysisVerdictDecision } from "@fetha/contracts";

import type { StoredForexIdeaVerdict } from "./forex-research-repository";
import { t } from "./strings";

// The "Pedir a opinião do Fetha" answer labelled for display (docs/adr/0090 section 14): `alerts`
// are already pt-BR strings from this module's own closed-list copy, never the raw alert codes —
// `forex` never carries that wording (ARCHITECTURE.md). Shared by the live action's own answer
// and by `getMyForexVerdicts`' read of a stored verdict, so the two paths never drift.
export interface ForexOpinionVerdictView {
  ideaId: string;
  verdict: AnalysisVerdictDecision;
  justification: string;
  alerts: string[];
}

export function toForexOpinionVerdictView(
  verdict: Pick<StoredForexIdeaVerdict, "ideaId" | "verdict" | "justification" | "alerts">,
): ForexOpinionVerdictView {
  return {
    ideaId: verdict.ideaId,
    verdict: verdict.verdict,
    justification: verdict.justification,
    alerts: verdict.alerts.map((alert) => t.forexResearch.alerts[alert]),
  };
}
