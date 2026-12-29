"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { createBrowserSetting } from "@/lib/browser-setting";
import { signInHref } from "@/modules/auth/client";

import {
  autoStarts,
  percentDone,
  progressView,
  readPostAnswer,
  readStatusAnswer,
  runLoop,
  type LoopState,
  type RunStatus,
} from "../run-loop";
import { IN_PROGRESS_RUNS_HREF, t } from "../strings";

async function request(url: string, method: "GET" | "POST") {
  const response = await fetch(url, { method, cache: "no-store" });
  const body: unknown = await response.json().catch(() => null);
  return { status: response.status, body };
}

export function RunProgress({
  runId,
  status,
  sessionsDone,
  sessionsTotal,
  failureMessage,
  children,
}: {
  runId: string;
  status: RunStatus;
  sessionsDone: number | null;
  sessionsTotal: number | null;
  failureMessage?: string;
  children?: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [{ stopSetting, subscribeToStop, stopSnapshot }] = useState(() => {
    const setting = createBrowserSetting(`fetha.backtest.stopped.${runId}`);
    return {
      stopSetting: setting,
      subscribeToStop: (listener: () => void) => setting.subscribe(listener),
      stopSnapshot: () => setting.snapshot(),
    };
  });
  const stopped = useSyncExternalStore(subscribeToStop, stopSnapshot, () => "") !== "";
  const [state, setState] = useState<LoopState | null>(null);
  const [refreshing, startRefresh] = useTransition();
  const loop = useRef<AbortController | null>(null);

  function start(): void {
    if (loop.current && !loop.current.signal.aborted) return;
    const controller = new AbortController();
    loop.current = controller;
    const url = `/api/backtests/${runId}/run`;
    void runLoop({
      post: async () => {
        const answer = await request(url, "POST");
        return readPostAnswer(answer.status, answer.body);
      },
      getStatus: async () => {
        const answer = await request(url, "GET");
        return readStatusAnswer(answer.status, answer.body);
      },
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      isStopped: () => stopSetting.snapshot() !== "",
      signal: controller.signal,
      onState: setState,
      onFinished: () => {
        stopSetting.clear();
        startRefresh(() => {
          router.refresh();
        });
      },
      initial: { done: state?.done ?? sessionsDone, total: state?.total ?? sessionsTotal },
    }).finally(() => {
      if (loop.current === controller) loop.current = null;
    });
  }

  const startOnArrival = useEffectEvent(() => {
    if (autoStarts(status) && stopSetting.snapshot() === "") start();
  });
  // Deferred so that Strict Mode's mount, unmount, mount sends one POST.
  useEffect(() => {
    const timer = setTimeout(() => {
      startOnArrival();
    }, 0);
    return () => {
      clearTimeout(timer);
      loop.current?.abort();
    };
  }, []);

  function resume(): void {
    stopSetting.clear();
    start();
  }

  const view = refreshing
    ? "finishing"
    : progressView({ phase: state?.phase ?? "idle", stopped, status });
  const done = state?.done ?? sessionsDone;
  const total = state?.total ?? sessionsTotal;
  const percent = percentDone(done, total);
  const count =
    done !== null && total !== null && percent !== null
      ? t.report.progress.count(done, total, percent)
      : t.report.progress.preparing;
  const message = {
    running: t.report.progress.calculating,
    elsewhere: t.report.progress.elsewhere,
    rate_limited: t.report.progress.rateLimited,
    stopping: t.report.progress.stopping,
    stopped:
      done === null ? t.report.progress.stoppedEarly : t.report.progress.stopped(done, total),
    finishing: t.report.progress.finishing,
    retry: "",
    error: "",
  }[view];
  const error = view === "error" ? (state?.error ?? "server_error") : null;
  const busy = view === "running" || view === "elsewhere" || view === "rate_limited";

  return (
    <div className="flex flex-col gap-3">
      {view === "retry" && failureMessage ? (
        <ErrorNotice className="text-sm" live={false}>
          {failureMessage}
        </ErrorNotice>
      ) : null}
      {view === "retry" ? null : (
        <div className="flex max-w-xl flex-col gap-1">
          <Progress
            aria-label={t.report.progress.name}
            value={percent === null ? null : done}
            max={total ?? 100}
            getAriaValueText={() => count}
          />
          <p className="font-mono text-xs tabular-nums">{count}</p>
        </div>
      )}
      <p role="status" className="text-sm empty:hidden">
        {message}
      </p>
      {busy ? <p className="text-muted-foreground text-xs">{t.report.progress.closeHint}</p> : null}
      {error ? (
        <ErrorNotice className="text-sm">
          {error === "too_many_active" ? t.tooManyActive : t.report.progress.errors[error]}
          {error === "too_many_active" ? (
            <>
              {" "}
              <Link href={IN_PROGRESS_RUNS_HREF}>{t.inProgress.link}</Link>
            </>
          ) : null}
          {error === "unauthenticated" ? (
            <>
              {" "}
              <Link href={signInHref(pathname)}>{t.report.progress.signIn}</Link>
            </>
          ) : null}
        </ErrorNotice>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {view === "finishing" ? null : (
          <Button
            type="button"
            variant={busy || view === "stopping" ? "outline" : "default"}
            aria-disabled={view === "stopping"}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (busy) stopSetting.set("1");
              else if (view !== "stopping") resume();
            }}
          >
            {busy || view === "stopping"
              ? t.report.progress.stop
              : view === "retry"
                ? t.report.retry
                : t.report.progress.resume}
          </Button>
        )}
        {status !== "failed" || (state !== null && view !== "retry") ? children : null}
      </div>
    </div>
  );
}
