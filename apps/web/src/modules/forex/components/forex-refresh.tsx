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
import type { ForexOpenIdeaEntry } from "../forex-ideas-order";
import type { ForexIdeasActionView } from "../forex-ideas-view";
import { scheduleQuotaRetry } from "../quota-retry";
import { recommendationsFlow, type RecommendationsFlowState } from "../recommendations-flow";
import { forexScreenState, type ForexRefreshState, type ForexScreenInput } from "../screen-state";
import { t } from "../strings";
import { ForexIdeas } from "./forex-ideas";
import { ForexStateNotices } from "./forex-state-notices";

interface RecommendationsContextValue {
  flow: RecommendationsFlowState;
  refresh: ForexRefreshState;
  ideas: ForexIdeasActionView | null;
  start: () => void;
  stop: () => void;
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
      return { kind: "running" };
    case "error":
      return { kind: "failed" };
    case "done":
    case "stopped":
      return lastSync === null ? { kind: "idle" } : { kind: "done", result: lastSync };
  }
}

// One click runs sync (refresh, then score due ideas), then ideas, looping back to sync while the
// minute quota deferred something and the screen stays open, until nothing is deferred, the
// history is complete, 10 minutes have passed or "Parar" (docs/adr/0090 sections 4 and 5). The
// mount runs one sync on its own (scoring on open), same as part 1's desk.
export function ForexRefreshProvider({
  refreshOnOpen,
  children,
}: {
  refreshOnOpen: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [flow, dispatch] = useReducer(recommendationsFlow, {
    kind: "idle",
  } as RecommendationsFlowState);
  const [lastSync, setLastSync] = useState<RefreshForexActionResult | null>(null);
  const [ideas, setIdeas] = useState<ForexIdeasActionView | null>(null);
  const opened = useRef(false);
  const syncRequestedFor = useRef<RecommendationsFlowState | null>(null);
  const ideasRequestedFor = useRef<RecommendationsFlowState | null>(null);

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
          if (result.status === "ok") setIdeas(result.view);
          if (result.status === "error" && result.error === "rate_limited") {
            dispatch({ type: "rate_limited" });
          } else {
            dispatch({ type: "ideas_result", result, now: Date.now() });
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
  }, [flow, router]);

  useEffect(() => {
    if (flow.kind !== "stopped" || flow.reason.kind !== "quota") return;
    return scheduleQuotaRetry(flow.reason.retryAt, () => {
      dispatch({ type: "tick", now: Date.now() });
    });
  }, [flow]);

  const refresh = useMemo(() => legacyRefreshState(flow, lastSync), [flow, lastSync]);
  const value = useMemo(
    () => ({ flow, refresh, ideas, start, stop }),
    [flow, refresh, ideas, start, stop],
  );
  return (
    <RecommendationsContext.Provider value={value}>{children}</RecommendationsContext.Provider>
  );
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
          {flow.kind === "finding_ideas" ? t.recommendations.findingIdeas : t.screen.running}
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
  if (flow.kind === "finding_ideas") {
    return <p className="text-muted-foreground text-[13px]">{t.recommendations.findingIdeas}</p>;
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
// boundary).
export function ForexIdeasSlot({ openIdeas }: { openIdeas: readonly ForexOpenIdeaEntry[] }) {
  const { ideas } = useRecommendations();
  return <ForexIdeas openIdeas={openIdeas} ideas={ideas} />;
}
