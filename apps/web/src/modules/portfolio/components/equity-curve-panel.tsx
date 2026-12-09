"use client";

import { useEffect, useState } from "react";
import type { Centavos } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorNotice } from "@/components/error-notice";
import { formatBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatPercent } from "@/lib/format/percent";
import { Panel } from "@/modules/shell/client";

import { StatBlock } from "../builder/stat-blocks";
import { t } from "../strings";

import {
  curveRows,
  curveSummary,
  missingBenchmarks,
  parseEquityCurveResponse,
  pendingSettlementSince,
  type CurveState,
} from "./equity-curve-view";
import { CURVE_LINES, PaperEquityCharts } from "./paper-equity-charts";

const labels = t.equityCurve;

type LoadState = { kind: "loading" } | CurveState;

function errorText(state: Exclude<LoadState, { kind: "loading" } | { kind: "ok" }>): string {
  switch (state.kind) {
    case "unpriced":
      return labels.errors.unpriced(formatSessionDate(state.session));
    case "unavailable":
    case "too_large":
    case "rate_limited":
    case "not_found":
      return labels.errors[state.kind];
    case "failed":
      return labels.errors.other;
  }
}

function signedMoney(value: Centavos): string {
  return value > 0 ? `+ ${formatBRL(value)}` : formatBRL(value);
}

function tone(value: number): string | undefined {
  if (value === 0) return undefined;
  return value > 0 ? "var(--up)" : "var(--down)";
}

function Legend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
      {CURVE_LINES.map((line) => (
        <li key={line.key} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-0.5 w-3" style={{ background: line.color }} />
          {line.label}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5">
        <span
          aria-hidden
          className="inline-block h-2 w-3"
          style={{ background: "var(--down)", opacity: 0.35 }}
        />
        {labels.drawdown}
      </li>
    </ul>
  );
}

function LoadingCurve() {
  return (
    <div className="grid gap-[14px] @min-[64rem]:grid-cols-[minmax(0,1fr)_320px]" aria-busy="true">
      <Skeleton className="h-[346px] rounded-[var(--radius)] bg-(--surface-2)" />
      <Skeleton className="h-40 rounded-[var(--radius)] bg-(--surface-2)" />
    </div>
  );
}

// docs/adr/0092 "The equity curve": fetched on its own route so the Carteira never waits on it;
// `revision` changes whenever the ledger does, so a new simulation redraws the curve.
export function EquityCurvePanel({
  portfolioId,
  revision,
}: {
  portfolioId: string;
  revision: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const key = `${portfolioId}|${revision}|${String(attempt)}`;
  const [loaded, setLoaded] = useState<{ key: string; state: CurveState } | null>(null);
  const state: LoadState = loaded?.key === key ? loaded.state : { kind: "loading" };

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/portfolios/${encodeURIComponent(portfolioId)}/equity-curve`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((response) => response.json())
      .then((body: unknown) => {
        setLoaded({ key, state: parseEquityCurveResponse(body) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded({ key, state: { kind: "failed" } });
      });
    return () => {
      controller.abort();
    };
  }, [key, portfolioId]);

  return (
    <Panel title={labels.title} subtitle={labels.subtitle}>
      <div className="@container">
        {state.kind === "loading" ? (
          <LoadingCurve />
        ) : state.kind !== "ok" ? (
          <div className="flex flex-wrap items-center gap-3">
            <ErrorNotice>{errorText(state)}</ErrorNotice>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setAttempt((value) => value + 1);
              }}
            >
              {labels.retry}
            </Button>
          </div>
        ) : (
          <CurveBody state={state} />
        )}
      </div>
    </Panel>
  );
}

function CurveBody({ state }: { state: Extract<CurveState, { kind: "ok" }> }) {
  const { curve } = state;
  const summary = curveSummary(curve);
  if (!summary) {
    return <p className="text-muted-foreground text-[13px]">{labels.empty}</p>;
  }
  const missing = missingBenchmarks(curve);
  const pendingSince = pendingSettlementSince(curve);
  return (
    <div className="grid items-start gap-[14px] @min-[64rem]:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-3">
        <Legend />
        <PaperEquityCharts rows={curveRows(curve)} />
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-muted-foreground text-[12px]">
          <span className="font-mono tabular-nums">
            {labels.asOf(formatSessionDate(summary.last.session))}
          </span>{" "}
          · {labels.sessions(summary.sessions)}
        </p>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 @min-[64rem]:grid-cols-1">
          <StatBlock label={labels.equity} value={formatBRL(summary.last.equity)} />
          <StatBlock label={labels.cash} value={formatBRL(summary.last.cash)} />
          <div className="border-line-soft flex flex-col gap-1 border-t pt-3">
            <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
              {labels.pnl}
            </p>
            <p
              className="font-mono text-[18px] tabular-nums"
              style={{ color: tone(summary.last.pnl) }}
            >
              {signedMoney(summary.last.pnl)}
            </p>
            {summary.pnlReturn && (
              <p className="text-muted-foreground font-mono text-[12px] tabular-nums">
                {formatPercent(summary.pnlReturn)}
              </p>
            )}
          </div>
          <StatBlock label={labels.maxDrawdown} value={formatPercent(summary.maxDrawdown)} />
        </div>
        <ul className="flex flex-col gap-1 text-[12px]">
          <li className="text-muted-foreground">{labels.noProventos}</li>
          {missing.map((name) => (
            <li key={name} className="text-muted-foreground">
              {labels.missing[name]}
            </li>
          ))}
        </ul>
        {pendingSince && (
          <p
            className="rounded-[var(--radius)] border p-3 text-[12px]"
            style={{ borderColor: "var(--warning)", color: "var(--warning)" }}
          >
            {labels.pendingSettlement(formatSessionDate(pendingSince))}
          </p>
        )}
        {curve.splitWarnings.length > 0 && (
          <div
            className="flex flex-col gap-1 rounded-[var(--radius)] border p-3"
            style={{ borderColor: "var(--warning)" }}
          >
            <p className="text-[12px]" style={{ color: "var(--warning)" }}>
              {labels.splitWarning}
            </p>
            <ul className="flex flex-col gap-0.5 font-mono text-[12px] tabular-nums">
              {curve.splitWarnings.map((warning) => (
                <li key={`${warning.ticker}-${warning.session}`}>
                  {labels.splitWarningItem(warning.ticker, formatSessionDate(warning.session))}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
