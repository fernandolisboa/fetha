"use client";

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

import { findForexIdeasAction, syncForexAction, type RefreshForexActionResult } from "../actions";
import { mergeFreshIds, type FreshIdsRun } from "../fresh-ideas-run";
import type { ForexOpenIdeaEntry } from "../forex-ideas-order";
import type { ForexIdeasActionView } from "../forex-ideas-view";
import type { AskForexOpinionAction, ForexOpinionVerdictView } from "../forex-opinion";
import {
  forexStrategyHasOwnTimeExit,
  forexSummaryCardState,
  forexSummaryItemsLabel,
  forexSummaryQueueFrom,
  type ForexSummaryCardState,
} from "../forex-summary-model";
import type { ForexPair } from "../forex-types";
import { forexSummaryErrorMessage } from "../forex-summary-error";
import { forexSummaryResponseSchema } from "../forex-summary-response";
import type { ForexSummaryEntry, ForexSummaryStatus } from "../queries";
import { scheduleQuotaRetry } from "../quota-retry";
import {
  recommendationsFlow,
  type RecommendationsFlowState,
  type SummaryQueueItem,
} from "../recommendations-flow";
import { forexScreenState, type ForexRefreshState, type ForexScreenInput } from "../screen-state";
import { forexStrategyById } from "../strategy-catalog";
import { t } from "../strings";
import { ForexIdeas } from "./forex-ideas";
import { ForexStateNotices } from "./forex-state-notices";

function summaryKey(strategyId: string, pair: ForexPair): string {
  return `${strategyId}\u0000${pair}`;
}

type SummaryOverride = ForexSummaryStatus | { kind: "failed"; message: string };

interface RecommendationsContextValue {
  flow: RecommendationsFlowState;
  refresh: ForexRefreshState;
  ideas: ForexIdeasActionView | null;
  freshIds: readonly string[];
  start: () => void;
  stop: () => void;
  summaryStateFor: (strategyId: string, pair: ForexPair) => ForexSummaryCardState;
}

const RecommendationsContext = createContext<RecommendationsContextValue | null>(null);

function useRecommendations(): RecommendationsContextValue {
  const value = useContext(RecommendationsContext);
  if (value === null) throw new Error("ForexRefreshProvider is missing");
  return value;
}

function running(flow: RecommendationsFlowState): boolean {
  return (
    flow.kind === "syncing" ||
    flow.kind === "finding_ideas" ||
    flow.kind === "summarizing" ||
    (flow.kind === "stopped" && flow.reason.kind === "quota")
  );
}

// The legacy shape `ForexDeskStates` and `forexScreenState` read (docs/adr/0090 part 1): rebuilt
// from the flow so a sync's own result keeps driving the pair list's notices (setup, first fetch,
// first backfill, stopped early, error) exactly as before, whatever the loop does afterwards.
function legacyRefreshState(
  flow: RecommendationsFlowState,
  lastSync: RefreshForexActionResult | null,
): ForexRefreshState {
  switch (flow.kind) {
    case "idle":
      return { kind: "idle" };
    case "syncing":
    case "finding_ideas":
    case "summarizing":
      return { kind: "running" };
    case "error":
      return { kind: "failed" };
    case "done":
    case "stopped":
      return lastSync === null ? { kind: "idle" } : { kind: "done", result: lastSync };
  }
}

// Builds the ordered, deduplicated list of strategy × pair the screen currently shows a card
// for: the persisted open ideas, then this click's own fresh cards (docs/adr/0090 section 8's
// render order), each paired with its current summary status.
function cardStrategyPairs(
  openIdeas: readonly ForexOpenIdeaEntry[],
  freshCards: ForexIdeasActionView["cards"] | undefined,
): { strategyId: string; pair: ForexPair }[] {
  const open = openIdeas.map((idea) => ({ strategyId: idea.strategyId, pair: idea.pair }));
  const fresh = (freshCards ?? [])
    .filter((card) => card.isNew)
    .map((card) => ({ strategyId: card.strategyId, pair: card.pair }));
  return [...open, ...fresh];
}

// One click runs sync (refresh, then score due ideas), then ideas, then summaries, looping back
// to sync while the minute quota deferred something and the screen stays open, until nothing is
// deferred, the history is complete, 10 minutes have passed or "Parar" (docs/adr/0090 sections 4
// and 5). The mount runs one sync on its own (scoring on open), same as part 1's desk.
export function ForexRefreshProvider({
  refreshOnOpen,
  openIdeas,
  summaries,
  children,
}: {
  refreshOnOpen: boolean;
  openIdeas: readonly ForexOpenIdeaEntry[];
  summaries: readonly ForexSummaryEntry[];
  children: ReactNode;
}) {
  const router = useRouter();
  const [flow, dispatch] = useReducer(recommendationsFlow, {
    kind: "idle",
  } as RecommendationsFlowState);
  const [lastSync, setLastSync] = useState<RefreshForexActionResult | null>(null);
  const [ideas, setIdeas] = useState<ForexIdeasActionView | null>(null);
  // The latest click's own new-idea ids (docs/adr/0090 section 14), kept independent of
  // `ideas`/`openIdeas`: a `router.refresh()` that folds those ideas' rows into the server's own
  // `openIdeas`, or the opinion action's own `revalidatePath`, must not make them unselectable or
  // drop the "Pedir a opinião do Fetha" panel (`forexIdeaSections`' own `freshIds` argument).
  const [freshRun, setFreshRun] = useState<FreshIdsRun | null>(null);
  const freshIds = useMemo(() => freshRun?.ids ?? [], [freshRun]);
  const [overrides, setOverrides] = useState<Map<string, SummaryOverride>>(new Map());
  const opened = useRef(false);
  const syncRequestedFor = useRef<RecommendationsFlowState | null>(null);
  const ideasRequestedFor = useRef<RecommendationsFlowState | null>(null);
  const summaryRequestedFor = useRef<RecommendationsFlowState | null>(null);

  const statusFor = useCallback(
    (strategyId: string, pair: ForexPair): ForexSummaryStatus => {
      const override = overrides.get(summaryKey(strategyId, pair));
      if (override !== undefined && override.kind !== "failed") return override;
      return (
        summaries.find((entry) => entry.strategyId === strategyId && entry.pair === pair)
          ?.status ?? { kind: "not_ready" }
      );
    },
    [overrides, summaries],
  );

  // `client` is only non-null while the loop can actually be acting on this card right now
  // (`finding_ideas`/`summarizing`) or once a request for it has already failed: a "missing"
  // summary on a page that only ran its open-time sync gets no pending label at all
  // (docs/adr/0090 section 5, step 1; `forexSummaryCardState`'s own rule).
  const summaryStateFor = useCallback(
    (strategyId: string, pair: ForexPair): ForexSummaryCardState => {
      const entry = forexStrategyById(strategyId);
      const hasOwnTimeExit = entry !== null && forexStrategyHasOwnTimeExit(entry.definition);
      const key = summaryKey(strategyId, pair);
      const current = flow.kind === "summarizing" ? flow.queue[flow.index] : undefined;
      const inFlight =
        current !== undefined && summaryKey(current.strategyId, current.pair) === key;
      const override = overrides.get(key);
      const failed = override?.kind === "failed";
      const flowActive = flow.kind === "finding_ideas" || flow.kind === "summarizing";
      const client =
        flowActive || failed
          ? { inFlight, failed, message: failed ? override.message : null }
          : null;
      return forexSummaryCardState(statusFor(strategyId, pair), hasOwnTimeExit, client);
    },
    [flow, overrides, statusFor],
  );

  const start = useCallback(() => {
    dispatch({ type: "start", now: Date.now() });
  }, []);
  const stop = useCallback(() => {
    dispatch({ type: "stop" });
  }, []);

  useEffect(() => {
    if (!refreshOnOpen || opened.current) return;
    opened.current = true;
    dispatch({ type: "open", now: Date.now() });
  }, [refreshOnOpen]);

  useEffect(() => {
    if (flow.kind !== "syncing") return;
    // One request per flow state: Strict Mode re-runs this effect with the same `flow`, and a new
    // step is always a new state object. No cancel-on-cleanup, which would drop the only response
    // after Strict Mode's first run; a response is dropped only once a newer step has started.
    if (syncRequestedFor.current === flow) return;
    syncRequestedFor.current = flow;
    const requestedFor = flow;
    const superseded = () => syncRequestedFor.current !== requestedFor;
    startTransition(() => {
      syncForexAction()
        .then((result) => {
          if (superseded()) return;
          setLastSync(result);
          if (result.status === "error" && result.error === "rate_limited") {
            dispatch({ type: "rate_limited" });
            return;
          }
          dispatch({ type: "sync_result", result, now: Date.now() });
        })
        .catch(() => {
          if (superseded()) return;
          dispatch({
            type: "sync_result",
            result: { status: "error", error: "unavailable" },
            now: Date.now(),
          });
        });
    });
  }, [flow]);

  useEffect(() => {
    if (flow.kind !== "finding_ideas") return;
    if (ideasRequestedFor.current === flow) return;
    ideasRequestedFor.current = flow;
    const requestedFor = flow;
    const superseded = () => ideasRequestedFor.current !== requestedFor;
    startTransition(() => {
      findForexIdeasAction()
        .then((result) => {
          if (superseded()) return;
          if (result.status === "ok") {
            setIdeas(result.view);
            const newIds = result.view.cards
              .filter((card) => card.isNew)
              .map((card) => card.ideaId);
            setFreshRun((previous) => mergeFreshIds(previous, flow.startedAt, newIds));
          }
          if (result.status === "error" && result.error === "rate_limited") {
            dispatch({ type: "rate_limited" });
          } else {
            // docs/adr/0090 section 5, step 3: the summaries step's own queue, built from the
            // cards this click's own ideas step shows (open ideas first, then its fresh cards),
            // kept to whichever of them is missing or not current and whose history is complete.
            const pairs = cardStrategyPairs(
              openIdeas,
              result.status === "ok" ? result.view.cards : undefined,
            );
            const queue: SummaryQueueItem[] = forexSummaryQueueFrom(
              pairs.map((pair) => ({ ...pair, status: statusFor(pair.strategyId, pair.pair) })),
            );
            dispatch({ type: "ideas_result", result, now: Date.now(), queue });
          }
          router.refresh();
        })
        .catch(() => {
          if (superseded()) return;
          dispatch({
            type: "ideas_result",
            result: { status: "error", error: "unavailable" },
            now: Date.now(),
          });
        });
    });
  }, [flow, router, openIdeas, statusFor]);

  useEffect(() => {
    if (flow.kind !== "summarizing") return;
    if (summaryRequestedFor.current === flow) return;
    summaryRequestedFor.current = flow;
    const requestedFor = flow;
    const superseded = () => summaryRequestedFor.current !== requestedFor;
    const item = flow.queue[flow.index];
    if (item === undefined) return;
    startTransition(() => {
      fetch("/api/forex/summaries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ strategyId: item.strategyId, pair: item.pair }),
      })
        .then(async (response) => {
          if (superseded()) return;
          if (response.status === 429) {
            dispatch({ type: "summary_result", outcome: "rate_limited", now: Date.now() });
            return;
          }
          if (response.status !== 200) {
            const message = await forexSummaryErrorMessage(response);
            setOverrides((current) =>
              new Map(current).set(summaryKey(item.strategyId, item.pair), {
                kind: "failed",
                message,
              }),
            );
            dispatch({ type: "summary_result", outcome: "failed", now: Date.now() });
            return;
          }
          const body: unknown = await response.json();
          const parsed = forexSummaryResponseSchema.safeParse(body);
          if (!parsed.success) {
            setOverrides((current) =>
              new Map(current).set(summaryKey(item.strategyId, item.pair), {
                kind: "failed",
                message: t.summaries.failed,
              }),
            );
            dispatch({ type: "summary_result", outcome: "failed", now: Date.now() });
            return;
          }
          setOverrides((current) =>
            new Map(current).set(summaryKey(item.strategyId, item.pair), {
              kind: "current",
              summary: {
                strategyId: parsed.data.strategyId,
                pair: parsed.data.pair,
                source: parsed.data.source,
                definitionDigest: "",
                settingsDigest: "",
                summary: parsed.data.summary,
                engineVersion: parsed.data.engineVersion,
                computedAt: new Date(parsed.data.computedAt),
              },
            }),
          );
          dispatch({ type: "summary_result", outcome: "ok", now: Date.now() });
        })
        .catch(() => {
          if (superseded()) return;
          setOverrides((current) =>
            new Map(current).set(summaryKey(item.strategyId, item.pair), {
              kind: "failed",
              message: t.summaries.failed,
            }),
          );
          dispatch({ type: "summary_result", outcome: "failed", now: Date.now() });
        });
    });
  }, [flow]);

  useEffect(() => {
    if (flow.kind !== "stopped" || flow.reason.kind !== "quota") return;
    return scheduleQuotaRetry(flow.reason.retryAt, () => {
      dispatch({ type: "tick", now: Date.now() });
    });
  }, [flow]);

  const refresh = useMemo(() => legacyRefreshState(flow, lastSync), [flow, lastSync]);
  const value = useMemo(
    () => ({ flow, refresh, ideas, freshIds, start, stop, summaryStateFor }),
    [flow, refresh, ideas, freshIds, start, stop, summaryStateFor],
  );
  return (
    <RecommendationsContext.Provider value={value}>{children}</RecommendationsContext.Provider>
  );
}

function runningStatusLabel(flow: RecommendationsFlowState): string {
  if (flow.kind === "finding_ideas") return t.recommendations.findingIdeas;
  if (flow.kind === "summarizing") {
    return t.recommendations.summarizing(flow.index + 1, flow.queue.length);
  }
  return t.screen.running;
}

export function ForexRefreshButton({ setupIncomplete }: { setupIncomplete: string | null }) {
  const { flow, start, stop } = useRecommendations();
  const isRunning = running(flow);
  if (isRunning) {
    return (
      <>
        <Button type="button" variant="outline" onClick={stop} className="max-md:min-h-11">
          {t.recommendations.stop}
        </Button>
        <span role="status" className="sr-only">
          {runningStatusLabel(flow)}
        </span>
      </>
    );
  }
  return (
    <Button
      type="button"
      onClick={start}
      disabled={setupIncomplete !== null}
      title={setupIncomplete ?? undefined}
      className="max-md:min-h-11"
    >
      {t.recommendations.start}
    </Button>
  );
}

// The loop's own progress and stop copy (docs/adr/0090 section 2) beside the usual notices: the
// quota's "stopped early" line already comes from `ForexDeskStates` (the last sync's own
// result); this only covers what that state cannot say (reading signals, "Parar", the rate limit
// and the 10-minute cap).
export function ForexRecommendationsStatus() {
  const { flow } = useRecommendations();
  if (flow.kind === "finding_ideas" || flow.kind === "summarizing") {
    return <p className="text-muted-foreground text-[13px]">{runningStatusLabel(flow)}</p>;
  }
  if (flow.kind === "error") {
    return <p className="text-muted-foreground text-[13px]">{t.recommendations.error}</p>;
  }
  if (flow.kind !== "stopped") return null;
  switch (flow.reason.kind) {
    case "user":
      return <p className="text-muted-foreground text-[13px]">{t.recommendations.stoppedByUser}</p>;
    case "rate_limited":
      return <p className="text-muted-foreground text-[13px]">{t.recommendations.rateLimited}</p>;
    case "summaries_rate_limited":
      return (
        <p className="text-muted-foreground text-[13px]">
          {t.recommendations.summariesRateLimited(forexSummaryItemsLabel(flow.reason.remaining))}
        </p>
      );
    case "time_cap":
      return <p className="text-muted-foreground text-[13px]">{t.recommendations.timeCap}</p>;
    case "quota":
      return null;
  }
}

export function ForexDeskStates({ input }: { input: Omit<ForexScreenInput, "refresh"> }) {
  const { refresh } = useRecommendations();
  return <ForexStateNotices states={forexScreenState({ ...input, refresh })} />;
}

// The ideas the latest click found, beside the server's own `openIdeas` (docs/adr/0090 section
// 8): a plain prop, not a render prop, since a Server Component may not pass a function as
// children into this Client one (React rejects it: functions are not serializable across that
// boundary). `verdicts` and `askOpinion` (section 14) are likewise plain data and a server
// action, read by the page from `decisions` and passed down through this one prop boundary:
// `forex` itself never imports `decisions`.
export function ForexIdeasSlot({
  openIdeas,
  verdicts,
  askOpinion,
}: {
  openIdeas: readonly ForexOpenIdeaEntry[];
  verdicts: ReadonlyMap<string, ForexOpinionVerdictView>;
  askOpinion: AskForexOpinionAction;
}) {
  const { ideas, freshIds, summaryStateFor } = useRecommendations();
  return (
    <ForexIdeas
      openIdeas={openIdeas}
      ideas={ideas}
      freshIds={freshIds}
      summaryStateFor={summaryStateFor}
      verdicts={verdicts}
      askOpinion={askOpinion}
    />
  );
}

// The strategy page's own use of the same summary state (docs/adr/0090 section 10): outside the
// provider on a page that never runs the sync/ideas/summaries loop, a strategy page reads it
// through `getMyForexSummaries` directly instead (`ForexStrategySummaries`); this hook is only
// for a component mounted inside `ForexRefreshProvider`, like a card on `/forex`.
export function useForexSummaryState(): (
  strategyId: string,
  pair: ForexPair,
) => ForexSummaryCardState {
  return useRecommendations().summaryStateFor;
}
