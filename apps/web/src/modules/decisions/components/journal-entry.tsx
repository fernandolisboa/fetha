import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import { formatBRL } from "@/lib/format/brl";
import { formatDateTime, formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";

import { formatClaimLevel } from "../claim-level";
import type { DecisionScoreRow } from "../decision-scores-repository";
import type { DecisionListItem } from "../decisions-repository";
import { t } from "../strings";

function claimSentence(decision: DecisionListItem): string {
  if (decision.claim === null) {
    return t.journal.claimNone;
  }
  if (decision.claim.kind === "close_above") {
    return t.journal.claimCloseAbove(
      decision.claim.instrument,
      formatClaimLevel(decision.claim.instrument, decision.claim.level),
    );
  }
  if (decision.claim.kind === "close_below") {
    return t.journal.claimCloseBelow(
      decision.claim.instrument,
      formatClaimLevel(decision.claim.instrument, decision.claim.level),
    );
  }
  return t.journal.claimOperationPnlPositive;
}

function origin(decision: DecisionListItem): string {
  if (decision.inputs.originKind === "signal") {
    return t.journal.originSignal(decision.inputs.strategyName, decision.inputs.ticker);
  }
  if (decision.inputs.originKind === "held_operation") {
    return decision.inputs.portfolioKind === "paper"
      ? t.journal.originPaperOperation(decision.inputs.underlying)
      : t.journal.originHeldOperation(decision.inputs.underlying);
  }
  if (decision.inputs.originKind === "suggestion") {
    return t.journal.originSuggestion(decision.inputs.structureName, decision.inputs.underlying);
  }
  if (decision.inputs.originKind === "research_idea") {
    return t.journal.originResearchIdea(decision.inputs.structureName, decision.inputs.underlying);
  }
  return t.journal.originOperation(decision.inputs.structureName, decision.inputs.underlying);
}

// A reason this run's own map has no translation for (the raw storage
// code is an internal detail, never shown as if
// it were a pt-BR sentence) falls back to a generic one instead of leaking
// the code itself.
export function unscorableReasonLabel(reason: string): string {
  return t.journal.score.unscorableReasons[reason] ?? t.journal.score.unscorableReasonGeneric;
}

// The score row's own words (brief item 4): normalized P&L, raw P&L, the
// thesis claim's outcome in one of three states, Brier and — only for a
// `do_not_enter` decision, the one kind a counterfactual makes sense for —
// what the P&L would have been had the user entered anyway. A terminal
// unscorable row shows the short reason instead of any
// of that — there is no score to show components for.
function ScoreDetails({
  decision,
  score,
}: {
  decision: DecisionListItem;
  score: DecisionScoreRow;
}) {
  if (score.outdated) {
    return <div className="text-muted-foreground text-[12px]">{t.journal.score.outdated}</div>;
  }

  if (score.unscorableReason !== null) {
    return (
      <div className="text-muted-foreground text-[12px]">
        {t.journal.score.unscorable} — {unscorableReasonLabel(score.unscorableReason)}
      </div>
    );
  }

  const thesisSentence =
    score.claimHeld === null
      ? t.journal.score.thesisNone
      : score.claimHeld
        ? t.journal.score.thesisHeld
        : t.journal.score.thesisNotHeld;

  return (
    <div className="text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-[12px]">
      {score.normalizedPnl !== null ? (
        <span>
          {t.journal.score.normalizedPnlLabel}:{" "}
          <span className="font-mono tabular-nums">{formatPercent(score.normalizedPnl)}</span>
        </span>
      ) : null}
      {score.pnlCentavos !== null ? (
        <span>
          {t.journal.score.pnlLabel}:{" "}
          <span className="font-mono tabular-nums">{formatBRL(score.pnlCentavos)}</span>
        </span>
      ) : null}
      <span>{thesisSentence}</span>
      {score.brier !== null ? (
        <span>
          {t.journal.score.brierLabel}:{" "}
          <span className="font-mono tabular-nums">{formatDecimal(score.brier, 4)}</span>
        </span>
      ) : null}
      {decision.kind === "do_not_enter" && score.counterfactualPnlCentavos !== null ? (
        <span>
          {t.journal.score.counterfactualLabel}:{" "}
          <span className="font-mono tabular-nums">
            {formatBRL(score.counterfactualPnlCentavos)}
          </span>
        </span>
      ) : null}
    </div>
  );
}

// DESIGN.md's JournalEntry: decision kind, origin, decided date/time,
// rationale, thesis claim in words, confidence as `%`, horizon date and the
// score slot — its components (brief item 4) once scored, "pendente"
// otherwise. `children` holds the AI analyses that informed it
// (docs/adr/0058).
export function JournalEntry({
  decision,
  score,
  children,
}: {
  decision: DecisionListItem;
  score?: DecisionScoreRow;
  children?: ReactNode;
}) {
  return (
    <li className="border-line-soft flex flex-col gap-2 border-b py-4 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{t.kind[decision.kind]}</Badge>
          <span className="text-sm">{origin(decision)}</span>
        </div>
        <span className="font-mono text-[12px] tabular-nums">
          {formatDateTime(decision.decidedAt)}
        </span>
      </div>

      <p className="text-sm">{decision.rationale}</p>

      <p className="text-muted-foreground text-sm">{claimSentence(decision)}</p>

      <div className="text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-[12px]">
        <span>
          {t.journal.confidenceLabel}:{" "}
          <span className="font-mono tabular-nums">{formatPercent(decision.confidence)}</span>
        </span>
        <span>
          {t.journal.horizonLabel}:{" "}
          <span className="font-mono tabular-nums">{formatSessionDate(decision.horizon)}</span>
        </span>
        {!score ? <span>{t.journal.score.pending}</span> : null}
      </div>

      {score ? <ScoreDetails decision={decision} score={score} /> : null}

      {children}
    </li>
  );
}
