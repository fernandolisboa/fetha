"use client";

import {
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

import { syncForexAction } from "../actions";
import { forexScreenState, type ForexRefreshState, type ForexScreenInput } from "../screen-state";
import { t } from "../strings";
import { ForexStateNotices } from "./forex-state-notices";

interface RefreshContextValue {
  state: ForexRefreshState;
  run: () => void;
}

const RefreshContext = createContext<RefreshContextValue | null>(null);

function useRefresh(): RefreshContextValue {
  const value = useContext(RefreshContext);
  if (value === null) throw new Error("ForexRefreshProvider is missing");
  return value;
}

// The desk syncs (refresh, then score due ideas) once when it opens and again on "Buscar
// recomendações": one request for every pair, no polling (docs/adr/0090 sections 2 and 5).
// Without a usable key nothing goes out.
export function ForexRefreshProvider({
  refreshOnOpen,
  children,
}: {
  refreshOnOpen: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<ForexRefreshState>({ kind: "idle" });
  const opened = useRef(false);

  const run = useCallback(() => {
    setState({ kind: "running" });
    startTransition(() => {
      syncForexAction()
        .then((result) => {
          setState({ kind: "done", result });
          router.refresh();
        })
        .catch(() => {
          setState({ kind: "failed" });
        });
    });
  }, [router]);

  useEffect(() => {
    if (!refreshOnOpen || opened.current) return;
    opened.current = true;
    run();
  }, [refreshOnOpen, run]);

  const value = useMemo(() => ({ state, run }), [state, run]);
  return <RefreshContext.Provider value={value}>{children}</RefreshContext.Provider>;
}

export function ForexRefreshButton() {
  const { state, run } = useRefresh();
  const running = state.kind === "running";
  return (
    <>
      <Button type="button" onClick={run} disabled={running} className="max-md:min-h-11">
        {running ? t.screen.refreshing : t.screen.refresh}
      </Button>
      <span role="status" className="sr-only">
        {running ? t.screen.running : ""}
      </span>
    </>
  );
}

export function ForexDeskStates({ input }: { input: Omit<ForexScreenInput, "refresh"> }) {
  const { state } = useRefresh();
  return <ForexStateNotices states={forexScreenState({ ...input, refresh: state })} />;
}
