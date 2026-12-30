"use client";

import { useRef, useState } from "react";
import type { SessionDate, Ticker } from "@fetha/contracts";
import type { OperationPricing } from "@fetha/engine";
import { TriangleAlert } from "lucide-react";

import { formatBRL, formatPriceBRL } from "@/lib/format/brl";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ErrorNotice } from "@/components/error-notice";
import type { OperationChatButton } from "@/components/operation-chat-button";
import { formatSessionDate } from "@/lib/format/date-time";
import { exitText } from "@/modules/recipes/client";
import {
  maxLossFigure,
  PayoffChart,
  payoffChartTitle,
  RiskNotice,
  type PayoffStrikeHandle,
} from "@/modules/portfolio/client";
import { Panel } from "@/modules/shell/client";

import {
  adjustPlanAction,
  buildPlanAction,
  type BuildPlanActionInput,
  type BuildPlanOutcome,
  type PlanActionError,
  type PlanOk,
} from "../actions";
import type { PlanChainEntry } from "../chain-view";
import {
  allStrikesForRank,
  boundedStrikes,
  commonSelectableStrikes,
  rankBoundsFor,
  ranksOf,
  stepStrikeValue,
  type RankGroup,
} from "../leg-strikes";
import { LatestRequestWins } from "../latest-wins";
import { diffPlans, type PlanDiffLeg, type PlanSnapshot } from "../plan-diff";
import { stepLots } from "../lot-step";
import { planChange, type PlanChangeNotice } from "../plan-change";
import { previewPlan } from "../preview-plan";
import {
  currentStrikeOfRank,
  nextLegsForRankExpiry,
  nextLegsForRankStrike,
  seriesOfRank,
  type RankEditContext,
} from "../rank-edit";
import { t } from "../strings";
import { optionLegsOf } from "../template-legs";
import { PlanOrdersTable } from "./plan-orders-table";
import { riskUsedText, StatBlock } from "./plan-parts";
import { PlanSummary } from "./plan-summary";
import { SavePlanButton } from "./save-plan-button";

function legsOf(plan: PlanOk["plan"]): PlanDiffLeg[] {
  return plan.legs.map(({ leg }) => ({ role: leg.role, side: leg.side, ticker: leg.ticker }));
}

function snapshotOf(plan: PlanOk["plan"]): PlanSnapshot {
  return { lots: plan.lots, legs: legsOf(plan) };
}

function expiryOf(outcome: PlanOk): SessionDate | null {
  const first = Object.values(outcome.seriesByTicker)[0];
  return first?.expiry ?? null;
}

// The adjustment round trip never sends role or side (ticket #380): the server rebuilds every
// leg from the structure's own template, keyed by this exact position among the non-stock legs
// — a stock leg has no strike a user could have moved.
function toAdjustmentLegs(legs: readonly PlanDiffLeg[]): { ticker: Ticker }[] {
  return legs.filter((leg) => leg.role !== "stock").map((leg) => ({ ticker: leg.ticker }));
}

const sideLabel = { buy: t.screen.orders.buy, sell: t.screen.orders.sell } as const;

// Drag-to-adjust (ticket #380): wraps the read-only plan screen's own numbers, orders, chart and
// rules with editable strike handles drawn directly on the payoff chart's own price axis
// (`PayoffStrikeHandle`, `@/modules/portfolio/client`), the strike rank's own ← → buttons (the
// phone and screen-reader alternative, not a fallback relegated to a second control — the
// handle's own arrow keys call the exact same `onRankStep`), a lot stepper and expiry chips. A
// strike rank — not a single leg — is the unit of a strike edit: legs sharing a rank (a
// straddle's call and put, both at one strike) always move together, since the server requires
// them on the same strike. A client-side preview (`previewPlan`, the engine's own pure
// `priceOperation` through the same two-rung `priceExactLegs` the server uses) redraws the chart
// continuously while dragging (`previewRankChange`, never hitting the server); `adjustPlanAction`
// then prices the exact same edit on the server once, on
// release, a lot +/- press or an expiry chip — never on every pixel of a drag — and only that
// reply ever becomes the plan's official numbers (`current`) — guarded by `LatestRequestWins` so
// a slow reply from an earlier edit can never overwrite a newer one. Every leg is identified by
// its own position in `plan.legs`, which always mirrors `outcome.structure.legs`' own template
// order: never by role+side, which collides for two legs sharing both (a butterfly's own wings).
// A plan on screen belongs to one session (ADR-0079): `latest` and every reply are only compared
// with it, and only the user's "rebuild" replaces it.
export function PlanAdjuster({
  opened,
  latest,
  input,
  ChatButton,
}: {
  opened: PlanOk;
  latest: BuildPlanOutcome;
  input: BuildPlanActionInput;
  ChatButton?: OperationChatButton;
}) {
  const [original, setOriginal] = useState<PlanOk>(opened);
  const [current, setCurrent] = useState<PlanOk>(opened);
  const [change, setChange] = useState<PlanChangeNotice | null>(null);
  const [seenLatest, setSeenLatest] = useState(latest);
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildError, setRebuildError] = useState<string | null>(null);
  const [strikeInFlight, setStrikeInFlight] = useState<{
    strikeRank: number;
    value: number;
  } | null>(null);
  const [previewPricing, setPreviewPricing] = useState<OperationPricing | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<PlanActionError | null>(null);
  const [adjustFailed, setAdjustFailed] = useState(false);
  const [expiryRemapFailed, setExpiryRemapFailed] = useState(false);
  const commitSequencer = useRef(new LatestRequestWins());
  const previewSequencer = useRef(new LatestRequestWins());

  // A known newer close is never downgraded to a mere change.
  function announce(notice: PlanChangeNotice | null) {
    if (!notice) return;
    setChange((known) => (notice.kind === "changed" ? (known ?? notice) : notice));
  }

  if (latest !== seenLatest) {
    setSeenLatest(latest);
    // A rebuilt plan supersedes the notice; a refusal at the same close says nothing, since the
    // plan stays and saving re-checks it.
    if (latest.status === "ok") setChange(planChange(original, latest));
    else announce(planChange(original, latest));
  }

  // The server would answer an edit from another session than the one on screen.
  const locked = change?.kind === "new_close" || rebuilding;

  const chain = current.chain;
  const expiry = expiryOf(current);
  const legs = legsOf(current.plan);
  const changes = diffPlans(snapshotOf(original.plan), snapshotOf(current.plan));

  const optionTemplateLegs = optionLegsOf(current.structure);
  const optionFullIndices = legs.reduce<number[]>((acc, leg, index) => {
    if (leg.role !== "stock") acc.push(index);
    return acc;
  }, []);
  const ranks = ranksOf(optionTemplateLegs);
  const rankEditContext: RankEditContext = {
    chain,
    expiry,
    templateLegs: optionTemplateLegs,
    optionFullIndices,
    legs,
    seriesByTicker: current.seriesByTicker,
  };

  async function commit(nextLegs: PlanDiffLeg[], lots: number) {
    setPending(true);
    setError(null);
    setAdjustFailed(false);
    setExpiryRemapFailed(false);
    const requestId = commitSequencer.current.issue();
    try {
      const next = await adjustPlanAction({
        ...input,
        legs: toAdjustmentLegs(nextLegs),
        lots,
      });
      if (!commitSequencer.current.isCurrent(requestId)) return;
      clearPreview();
      // An edit's own fingerprint is new by design: only another session makes it news.
      const accepted = next.status === "ok" && next.session === current.session;
      const notice = accepted ? null : planChange(current, next);
      announce(notice);
      if (next.status === "error") {
        if (notice?.kind !== "new_close") setError(next.error);
      } else if (accepted) {
        // `adjustPlanAction` never re-ships the market view (it cannot change within one
        // session); the client keeps the copy it already has.
        setCurrent({
          ...next,
          preview: { ...next.preview, marketView: current.preview.marketView },
        });
      }
    } catch {
      if (commitSequencer.current.isCurrent(requestId)) {
        clearPreview();
        setAdjustFailed(true);
      }
    } finally {
      if (commitSequencer.current.isCurrent(requestId)) setPending(false);
    }
  }

  function clearPreview() {
    previewSequencer.current.issue();
    setPreviewPricing(null);
    setStrikeInFlight(null);
  }

  function preview(nextLegs: PlanDiffLeg[], lots: number) {
    setPreviewPricing(null);
    const requestId = previewSequencer.current.issue();
    void previewPlan(
      current.preview,
      current.structure,
      current.plan.underlying,
      nextLegs,
      lots,
    ).then((pricing) => {
      if (!previewSequencer.current.isCurrent(requestId)) return;
      if (pricing) setPreviewPricing(pricing);
    });
  }

  function applyRankChange(rank: RankGroup, strikeValue: number) {
    if (pending) return;
    const nextLegs = nextLegsForRankStrike(rankEditContext, rank, strikeValue);
    if (!nextLegs) return;
    preview(nextLegs, current.plan.lots);
    setStrikeInFlight({ strikeRank: rank.strikeRank, value: strikeValue });
    void commit(nextLegs, current.plan.lots);
  }

  // The chart handle's own continuous redraw while dragging (ticket #380): client preview only,
  // never a server round trip — `onHandleCommit` (release) is what calls `applyRankChange`.
  function previewRankChange(rank: RankGroup, strikeValue: number) {
    const nextLegs = nextLegsForRankStrike(rankEditContext, rank, strikeValue);
    if (!nextLegs) return;
    preview(nextLegs, current.plan.lots);
  }

  function onRankStep(rank: RankGroup, candidates: readonly PlanChainEntry[], direction: 1 | -1) {
    if (pending || locked) return;
    const currentValue = currentStrikeOfRank(rankEditContext, rank);
    if (currentValue === null) return;
    const nextValue = stepStrikeValue(candidates, currentValue, direction);
    if (nextValue === null || nextValue === currentValue) return;
    applyRankChange(rank, nextValue);
  }

  function onLotsStep(direction: 1 | -1) {
    if (pending) return;
    const nextLots = stepLots(current.plan.lots, direction);
    if (nextLots === current.plan.lots) return;
    preview(legs, nextLots);
    void commit(legs, nextLots);
  }

  // All-or-nothing, rank by rank: if even one rank cannot remap to the new expiry (one of its
  // rights has nothing traded there), the whole switch is refused and the plan stays on its
  // current expiry, rather than saving a plan split across two expiries. Each rank's own remap
  // is folded into the next rank's starting legs, so a prior rank's change survives a later
  // rank's own all-or-nothing resolution.
  function onExpirySelect(nextExpiry: SessionDate) {
    if (pending || nextExpiry === expiry) return;
    setExpiryRemapFailed(false);
    let remapped: readonly PlanDiffLeg[] = legs;
    for (const rank of ranks) {
      const next = nextLegsForRankExpiry({ ...rankEditContext, legs: remapped }, rank, nextExpiry);
      if (!next) {
        setExpiryRemapFailed(true);
        return;
      }
      remapped = next;
    }
    preview([...remapped], current.plan.lots);
    void commit([...remapped], current.plan.lots);
  }

  function clearErrors() {
    setError(null);
    setAdjustFailed(false);
    setExpiryRemapFailed(false);
  }

  function onReset() {
    setCurrent(original);
    setPreviewPricing(null);
    clearErrors();
  }

  async function rebuild() {
    setRebuilding(true);
    setRebuildError(null);
    try {
      const next = await buildPlanAction(input);
      if (next.status === "ok") {
        commitSequencer.current.issue();
        clearPreview();
        clearErrors();
        setPending(false);
        setChange(null);
        setOriginal(next);
        setCurrent(next);
      } else {
        announce(planChange(original, next));
        setRebuildError(t.screen.errors[next.error]);
      }
    } catch {
      setRebuildError(t.screen.change.rebuildFailed);
    } finally {
      setRebuilding(false);
    }
  }

  const plan = current.plan;
  const loss = maxLossFigure(plan.maxLossCentavos);
  const riskUsed = riskUsedText(plan.maxLossCentavos, current.riskLimitCentavos);

  // One strike bound per rank (not per leg): a handle or a ← → button may never cross, or land
  // on, the current strike of the rank immediately below or above this one.
  const rankBounds = rankBoundsFor(ranks, (rankIndex) => {
    const rank = ranks[rankIndex];
    return rank ? currentStrikeOfRank(rankEditContext, rank) : null;
  });

  // One payoff-chart handle per strike rank (ticket #380), never per leg: a straddle's call and
  // put, sharing a rank, move together under one handle. The chart only ever sees numbers and
  // ticks, every ticker lookup stays in `rank-edit.ts`. `onPreview`/`onCommit` resolve the
  // chart's own snapped strike (already restricted to traded, in-bound candidates for every
  // right at this rank) back to every leg's own ticker through `nextLegsForRankStrike`, then
  // hand off to `previewRankChange`/`applyRankChange` — the exact functions the ← → buttons
  // already call, never a second implementation.
  const strikeHandles: PayoffStrikeHandle[] = ranks.flatMap((rank, rankIndex) => {
    if (!expiry) return [];
    const rights = [
      ...new Set(
        rank.legIndices
          .map((templateIndex) => optionTemplateLegs[templateIndex]?.role)
          .filter((right): right is "call" | "put" => right !== undefined),
      ),
    ];
    if (rights.length === 0) return [];
    const series = seriesOfRank(rankEditContext, rank);
    if (!series) return [];
    const currentValue = Number(series.strike);
    const bound = rankBounds[rankIndex] ?? { lower: null, upper: null };
    const tradedStrikes = boundedStrikes(
      commonSelectableStrikes(chain, rights, expiry),
      bound.lower,
      bound.upper,
    );
    const allValues = allStrikesForRank(chain, rights, expiry);
    if (allValues.length === 0) return [];
    // The handle stays where it was released until the reply; the plan's numbers do not move.
    const shownValue =
      strikeInFlight?.strikeRank === rank.strikeRank ? strikeInFlight.value : currentValue;
    const shownStrike =
      tradedStrikes.find((entry) => Number(entry.strike) === shownValue)?.strike ?? series.strike;
    const label = rank.legIndices
      .flatMap((templateIndex) => {
        const fullIndex = optionFullIndices[templateIndex];
        const leg = fullIndex === undefined ? undefined : legs[fullIndex];
        return leg ? [t.adjust.strikeLabel(sideLabel[leg.side], t.adjust.roleNames[leg.role])] : [];
      })
      .join(" / ");
    return [
      {
        key: `rank-${String(rank.strikeRank)}`,
        ariaLabel: label,
        valueText: formatPriceBRL(shownStrike),
        value: shownValue,
        min: allValues[0] ?? currentValue,
        max: allValues.at(-1) ?? currentValue,
        // Dimmed when either untraded for one of the rank's own rights or outside this rank's
        // own bound: both mean the same thing to a handle, "cannot land here".
        ticks: allValues.map((value) => ({
          value,
          traded: tradedStrikes.some((entry) => Number(entry.strike) === value),
        })),
        disabled: locked,
        // A drag under way when the lock arrives ends without previewing or committing.
        onPreview: (nextValue) => {
          if (pending || locked) return;
          if (nextValue === currentValue) {
            clearPreview();
            return;
          }
          previewRankChange(rank, nextValue);
        },
        onCommit: (nextValue) => {
          if (locked) {
            clearPreview();
            return;
          }
          if (pending) return;
          if (nextValue === currentValue) {
            clearPreview();
            return;
          }
          applyRankChange(rank, nextValue);
        },
        onStep: (direction) => {
          onRankStep(rank, tradedStrikes, direction);
        },
        onAbort: () => {
          if (locked || !pending) clearPreview();
        },
      },
    ];
  });

  const previewSource = previewPricing;
  const pointsNow = previewSource ? (previewSource.payoffNow ?? null) : plan.payoffNow;

  return (
    <div className="@container flex flex-col gap-[14px]">
      <div role="status" className="empty:hidden">
        {change && (
          <div
            className="flex flex-col items-start gap-2 rounded-[var(--radius)] border p-4"
            style={{ borderColor: "var(--warning)" }}
          >
            <div className="flex items-start gap-2">
              <TriangleAlert
                aria-hidden="true"
                className="size-4 shrink-0"
                style={{ color: "var(--warning)" }}
              />
              <p className="max-w-[72ch] text-[13px] text-pretty">
                {change.kind === "new_close"
                  ? t.screen.change.newClose(
                      formatSessionDate(change.session),
                      formatSessionDate(current.session),
                    )
                  : t.screen.change.changed}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={rebuilding}
              onClick={() => void rebuild()}
            >
              {t.screen.change.rebuild}
            </Button>
            {rebuildError && <ErrorNotice>{rebuildError}</ErrorNotice>}
          </div>
        )}
      </div>
      {plan.limitBreaches.length > 0 && <RiskNotice breaches={plan.limitBreaches} />}
      <PlanSummary
        summary={plan.summary}
        structureName={current.structure.name}
        lessonHref={current.lessonHref}
      />

      <Panel title={t.screen.numbers.title}>
        <div className="grid grid-cols-2 gap-4 @min-[48rem]:grid-cols-5">
          <StatBlock
            label={t.screen.numbers.maxLoss}
            value={loss.text}
            {...(loss.color ? { valueColor: loss.color } : {})}
          />
          <StatBlock
            label={t.screen.numbers.maxGain}
            value={
              plan.maxGainCentavos === "unbounded"
                ? t.screen.numbers.unbounded
                : formatBRL(plan.maxGainCentavos)
            }
          />
          <StatBlock
            label={t.screen.numbers.breakEvens}
            value={
              plan.breakEvens.length > 0
                ? plan.breakEvens.map((value) => formatPriceBRL(value)).join(" / ")
                : "—"
            }
          />
          <StatBlock
            label={t.screen.numbers.cashToday}
            value={formatBRL(plan.netPremiumCentavos)}
          />
          <div className="col-span-2 @min-[48rem]:col-span-1">
            <StatBlock
              label={t.screen.numbers.riskUsed}
              value={riskUsed.text}
              {...(riskUsed.color ? { valueColor: riskUsed.color } : {})}
            />
          </div>
        </div>
      </Panel>

      <div className="grid gap-[14px] @min-[60rem]:grid-cols-[minmax(0,1fr)_320px]">
        <Panel title={payoffChartTitle(pointsNow)} className="min-w-0">
          <PayoffChart
            points={previewSource?.payoff ?? plan.payoff}
            pointsNow={pointsNow}
            spot={previewSource?.spot ?? plan.spot}
            breakEvens={previewSource?.breakEvens ?? plan.breakEvens}
            maxGain={previewSource?.maxGain ?? plan.maxGainCentavos}
            maxLoss={previewSource?.maxLoss ?? plan.maxLossCentavos}
            spotLabel={formatPriceBRL(previewSource?.spot ?? plan.spot)}
            framed
            handles={strikeHandles}
          />
        </Panel>

        <Panel title={t.adjust.title} className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
              {t.adjust.lotsLabel}
            </span>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={t.adjust.decreaseLots}
              onClick={() => {
                onLotsStep(-1);
              }}
              disabled={pending || locked}
            >
              −
            </Button>
            <span className="w-8 text-center font-mono tabular-nums">{plan.lots}</span>
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label={t.adjust.increaseLots}
              onClick={() => {
                onLotsStep(1);
              }}
              disabled={pending || locked}
            >
              +
            </Button>
          </div>

          {current.expiryOptions.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
                {t.adjust.expiryLabel}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {current.expiryOptions.map((option) => (
                  <Button
                    key={option}
                    type="button"
                    variant={option === expiry ? "secondary" : "outline"}
                    size="sm"
                    disabled={pending || locked}
                    onClick={() => {
                      onExpirySelect(option);
                    }}
                  >
                    {formatSessionDate(option)}
                  </Button>
                ))}
              </div>
            </div>
          )}

          {/* Mandatory phone/keyboard alternative to the chart's own strike handles below (ticket
            #380), not a fallback: one row of ← → buttons per strike rank, calling the exact
            same `onRankStep` the chart handle's own arrow keys call — a straddle's call and put
            share one row, since they always move together. */}
          <div className="flex flex-col gap-3">
            {ranks.map((rank, rankIndex) => {
              const rights = [
                ...new Set(
                  rank.legIndices
                    .map((templateIndex) => optionTemplateLegs[templateIndex]?.role)
                    .filter((right): right is "call" | "put" => right !== undefined),
                ),
              ];
              if (!expiry || rights.length === 0) return null;
              const series = seriesOfRank(rankEditContext, rank);
              if (!series) return null;
              const bound = rankBounds[rankIndex] ?? { lower: null, upper: null };
              const strikes = boundedStrikes(
                commonSelectableStrikes(chain, rights, expiry),
                bound.lower,
                bound.upper,
              );
              const index = strikes.findIndex(
                (entry) => Number(entry.strike) === Number(series.strike),
              );
              const label = rank.legIndices
                .flatMap((templateIndex) => {
                  const fullIndex = optionFullIndices[templateIndex];
                  const leg = fullIndex === undefined ? undefined : legs[fullIndex];
                  return leg
                    ? [t.adjust.strikeLabel(sideLabel[leg.side], t.adjust.roleNames[leg.role])]
                    : [];
                })
                .join(" / ");
              return (
                <div key={`rank-${String(rank.strikeRank)}`} className="flex flex-col gap-1.5">
                  <span className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
                    {label}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={t.adjust.decreaseStrike}
                      disabled={pending || locked || index <= 0}
                      onClick={() => {
                        onRankStep(rank, strikes, -1);
                      }}
                    >
                      ←
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={t.adjust.increaseStrike}
                      disabled={pending || locked || index === -1 || index >= strikes.length - 1}
                      onClick={() => {
                        onRankStep(rank, strikes, 1);
                      }}
                    >
                      →
                    </Button>
                    <span className="w-20 text-right font-mono text-[13px] tabular-nums">
                      {formatPriceBRL(series.strike)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div role="status" className="min-h-5">
            {pending && <Badge variant="secondary">{t.adjust.adjusting}</Badge>}
            {previewSource && !pending && <Badge variant="outline">{t.adjust.preview}</Badge>}
          </div>
          {error && <ErrorNotice>{t.screen.errors[error]}</ErrorNotice>}
          {adjustFailed && <ErrorNotice>{t.adjust.errors.adjust_failed}</ErrorNotice>}
          {expiryRemapFailed && <ErrorNotice>{t.adjust.errors.expiry_remap_failed}</ErrorNotice>}

          <div className="border-line-soft flex flex-col gap-3 border-t pt-3">
            <h3 className="text-[13px] font-medium">{t.adjust.whatChanged.title}</h3>
            {changes.length === 0 ? (
              <p className="text-muted-foreground text-[13px]">{t.adjust.whatChanged.none}</p>
            ) : (
              <ul className="flex flex-col gap-1 text-[13px]">
                {changes.map((change, index) => (
                  <li key={index}>
                    {change.kind === "lots"
                      ? t.adjust.whatChanged.lots(change.from, change.to)
                      : t.adjust.whatChanged.leg(
                          sideLabel[change.side],
                          t.adjust.roleNames[change.role],
                          change.from,
                          change.to,
                        )}
                  </li>
                ))}
              </ul>
            )}
            {changes.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={onReset}
                disabled={pending || rebuilding}
              >
                {t.adjust.reset}
              </Button>
            )}
          </div>
        </Panel>

        <Panel title={t.screen.orders.title} className="min-w-0">
          <PlanOrdersTable legs={plan.legs} seriesByTicker={current.seriesByTicker} />
        </Panel>

        <Panel title={t.screen.rules.title} className="min-w-0">
          <ul className="flex flex-col gap-1.5 text-[13px]">
            {plan.exitRules.map((resolved, index) => (
              <li key={index} className="flex flex-wrap items-baseline gap-2">
                <span>{exitText(resolved.rule)}</span>
                {resolved.session && (
                  <span className="text-muted-foreground font-mono text-xs tabular-nums">
                    {formatSessionDate(resolved.session)}
                  </span>
                )}
              </li>
            ))}
            <li className="flex flex-wrap items-baseline gap-2">
              <span className="text-muted-foreground">{t.screen.rules.rollLabel}:</span>
              <span>
                {plan.roll.applies
                  ? plan.roll.session
                    ? t.screen.rules.rollApplies(formatSessionDate(plan.roll.session))
                    : t.screen.rules.rollApplies("—")
                  : t.screen.rules.rollDoesNotApply}
              </span>
            </li>
          </ul>
        </Panel>
      </div>

      <SavePlanButton
        input={input}
        fingerprint={current.fingerprint}
        repricing={pending || rebuilding}
        newerClose={change?.kind === "new_close"}
        onRefused={(refusal) => {
          announce(planChange(original, refusal));
        }}
        adjustment={
          changes.length > 0 ? { legs: toAdjustmentLegs(legs), lots: plan.lots } : undefined
        }
      >
        {ChatButton && (
          <ChatButton
            subject={{
              kind: "draft_operation",
              ticker: plan.underlying,
              draft: {
                legs: plan.legs.map(({ leg: { role, side, ticker, quantity } }) => ({
                  role,
                  side,
                  ticker,
                  quantity,
                })),
                recipeId: current.recipeId,
              },
            }}
          />
        )}
      </SavePlanButton>
    </div>
  );
}
