"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { analysisVerdicts, type AnalysisVerdictDecision } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import { Panel } from "@/modules/shell/client";

import type { ForexNewIdeaEntry } from "../forex-ideas-order";
import {
  forexOpinionGroupsAreEmpty,
  forexOpinionIdeaIds,
  groupForexOpinionCards,
  shouldApplyForexOpinionReply,
  type AskForexOpinionAction,
  type AskForexOpinionStatus,
  type ForexOpinionCard,
  type ForexOpinionVerdictView,
} from "../forex-opinion";
import type { ForexSummaryCardState } from "../forex-summary-model";
import type { ForexPair } from "../forex-types";
import { t } from "../strings";
import { ForexIdeaCard, ForexIdeaNewBadge } from "./forex-idea-card";

type OpinionState =
  | { kind: "idle" }
  | { kind: "pending" }
  | { kind: "done"; overview: string; verdicts: ForexOpinionVerdictView[] }
  | { kind: "notice"; status: AskForexOpinionStatus; notice: string | null };

function freshIdsKey(fresh: readonly ForexNewIdeaEntry[]): string {
  return fresh.map((entry) => entry.ideaId).join("\u0000");
}

function NoticeLine({ state }: { state: Extract<OpinionState, { kind: "notice" }> }) {
  if (state.status === "no_key") {
    return (
      <>
        {t.opinion.noKeyBefore}
        <Link href="/configuracoes/ia" className="text-primary underline-offset-4 hover:underline">
          {t.opinion.noKeyLink}
        </Link>
      </>
    );
  }
  return <>{state.notice}</>;
}

function VerdictGroup({
  verdict,
  cards,
  summaryStateFor,
}: {
  verdict: AnalysisVerdictDecision;
  cards: readonly ForexOpinionCard[];
  summaryStateFor: (strategyId: string, pair: ForexPair) => ForexSummaryCardState;
}) {
  if (cards.length === 0) return null;
  return (
    <section className="flex flex-col gap-3" aria-label={t.opinion.groups[verdict]}>
      <h4 className="text-[13px] font-medium">
        {t.opinion.groups[verdict]}{" "}
        <span className="text-muted-foreground font-mono tabular-nums">{cards.length}</span>
      </h4>
      <div className="flex flex-col gap-3">
        {cards.map((card) => (
          <ForexIdeaCard
            key={card.ideaId}
            model={card.model}
            summary={summaryStateFor(card.strategyId, card.pair)}
            verdict={card.verdict}
            badge={<ForexIdeaNewBadge />}
          />
        ))}
      </div>
    </section>
  );
}

// docs/adr/0090 section 14: "Pedir a opinião do Fetha" over the latest click's own new ideas
// (never the persisted open ones, which show their stored verdict on the card instead, see
// `ForexIdeaCard`'s own `verdict` prop). `askOpinion` is the `decisions` server action, passed in
// as a prop by the page: `forex` may not import `decisions` (ARCHITECTURE.md).
export function ForexFreshIdeas({
  fresh,
  summaryStateFor,
  askOpinion,
}: {
  fresh: readonly ForexNewIdeaEntry[];
  summaryStateFor: (strategyId: string, pair: ForexPair) => ForexSummaryCardState;
  askOpinion: AskForexOpinionAction;
}) {
  const key = freshIdsKey(fresh);
  const [state, setState] = useState<OpinionState>({ kind: "idle" });
  const [seenKey, setSeenKey] = useState(key);
  const currentKeyRef = useRef(key);
  useEffect(() => {
    currentKeyRef.current = key;
  }, [key]);
  if (key !== seenKey) {
    setSeenKey(key);
    setState({ kind: "idle" });
  }

  async function ask() {
    const askedKey = key;
    setState({ kind: "pending" });
    try {
      const result = await askOpinion(forexOpinionIdeaIds(fresh));
      if (!shouldApplyForexOpinionReply(askedKey, currentKeyRef.current)) return;
      if (result.status === "ok") {
        setState({ kind: "done", overview: result.overview ?? "", verdicts: result.verdicts });
      } else {
        setState({ kind: "notice", status: result.status, notice: result.notice ?? null });
      }
    } catch {
      if (!shouldApplyForexOpinionReply(askedKey, currentKeyRef.current)) return;
      setState({ kind: "notice", status: "failed", notice: null });
    }
  }

  const pending = state.kind === "pending";
  const done = state.kind === "done" ? state : null;
  const rawGroups = done ? groupForexOpinionCards(fresh, done.verdicts) : null;
  const groups = rawGroups && !forexOpinionGroupsAreEmpty(rawGroups) ? rawGroups : null;

  return (
    <Panel title={t.ideas.newTitle}>
      <div className="flex flex-col gap-3">
        <Button
          type="button"
          variant="outline"
          className="self-start max-md:min-h-11"
          disabled={pending}
          aria-busy={pending}
          onClick={() => void ask()}
        >
          {pending ? t.opinion.pending : t.opinion.trigger}
        </Button>
        {state.kind === "notice" ? (
          <p
            aria-live="polite"
            className="text-muted-foreground text-[13px] text-pretty"
            data-testid="forex-opinion-notice"
          >
            <NoticeLine state={state} />
          </p>
        ) : null}
        {groups ? (
          <div className="flex flex-col gap-3" data-testid="forex-opinion-result">
            <section className="flex flex-col gap-1" aria-label={t.opinion.overviewTitle}>
              <h4 className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
                {t.opinion.overviewTitle}
              </h4>
              <p className="text-[13px] text-pretty">{done?.overview}</p>
            </section>
            {analysisVerdicts.map((verdict) => (
              <VerdictGroup
                key={verdict}
                verdict={verdict}
                cards={groups[verdict]}
                summaryStateFor={summaryStateFor}
              />
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {fresh.map((entry) => (
              <ForexIdeaCard
                key={entry.ideaId}
                model={entry.model}
                summary={summaryStateFor(entry.strategyId, entry.pair)}
                badge={<ForexIdeaNewBadge />}
              />
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
