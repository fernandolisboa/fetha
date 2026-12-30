"use client";

import { startTransition, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatDate } from "@/lib/format/date-time";
import { sessionDateToDisplayDate } from "@/modules/market-data/client";

import {
  triggerNightlyJobAction,
  type SourceStatusSummary,
  type TriggerNightlyJobResult,
  type TriggerNightlyJobSummary,
} from "../actions";
import { t } from "../strings";

type PanelResult = TriggerNightlyJobResult | { status: "client_error" };

function sourceStatusLabel(status: SourceStatusSummary["status"]): string {
  switch (status) {
    case "ok":
      return t.panel.sourceOk;
    case "skipped":
      return t.panel.sourceSkipped;
    case "pending":
      return t.panel.sourcePending;
    case "failed":
      return t.panel.sourceFailed;
  }
}

function fundamentalsLine(fundamentals: TriggerNightlyJobSummary["fundamentals"]): string {
  if (fundamentals === null) return t.panel.fundamentalsSkipped;
  switch (fundamentals.status) {
    case "ok":
      return t.panel.fundamentals(fundamentals.computed, fundamentals.companies);
    case "superseded":
      return t.panel.fundamentalsSuperseded;
    case "deadline":
    case "failed":
      return t.panel.fundamentalsKept;
  }
}

function relativeStrengthLine(
  relativeStrength: TriggerNightlyJobSummary["relativeStrength"],
): string {
  if (relativeStrength === null) return t.panel.relativeStrengthSkipped;
  switch (relativeStrength.status) {
    case "ok":
      return t.panel.relativeStrength(relativeStrength.ranked, relativeStrength.compared);
    case "superseded":
      return t.panel.relativeStrengthSuperseded;
    case "deadline":
    case "failed":
      return t.panel.relativeStrengthNotComputed;
  }
}

function chartReadingsLine(chartReadings: TriggerNightlyJobSummary["chartReadings"]): string {
  if (chartReadings === null) return t.panel.chartReadingsSkipped;
  const outcomes = {
    stored: t.panel.chartOutcomesStored,
    kept: t.panel.chartOutcomesKept,
    pending: t.panel.chartOutcomesPending,
    failed: t.panel.chartOutcomesFailed,
  }[chartReadings.outcomes];
  return t.panel.chartReadings(chartReadings.readThisRun, chartReadings.pending, outcomes);
}

function ResultBody({ result }: { result: PanelResult }) {
  switch (result.status) {
    case "forbidden":
      return <p>{t.panel.forbidden}</p>;
    case "invalid_input":
      return <p>{t.panel.invalidInput}</p>;
    case "busy":
      return <p>{t.panel.busy}</p>;
    case "client_error":
      return <p>{t.panel.unexpectedError}</p>;
    case "ok":
      return (
        <div className="flex flex-col gap-1">
          <p>{result.summary.ok ? t.panel.ok : t.panel.failed}</p>
          <p>
            {t.panel.session}:{" "}
            {result.summary.session
              ? formatDate(sessionDateToDisplayDate(result.summary.session))
              : "—"}
          </p>
          <div>
            <p className="text-muted-foreground">{t.panel.sources}</p>
            <ul className="flex flex-col gap-0.5">
              {result.summary.sources.map((source) => (
                <li key={source.source}>
                  {source.source}: {sourceStatusLabel(source.status)}
                </li>
              ))}
            </ul>
          </div>
          <p>
            {result.summary.signalsWritten === null
              ? t.panel.evaluationSkipped
              : t.panel.signalsWritten(result.summary.signalsWritten)}
          </p>
          <p>{t.panel.decisionsScored(result.summary.decisionsScored)}</p>
          <p>{t.panel.analysesScored(result.summary.analysesScored)}</p>
          <p>{fundamentalsLine(result.summary.fundamentals)}</p>
          <p>{relativeStrengthLine(result.summary.relativeStrength)}</p>
          <p>
            {result.summary.radar
              ? t.panel.radar(
                  result.summary.radar.read,
                  result.summary.radar.universe,
                  result.summary.radar.matches,
                )
              : t.panel.radarSkipped}
          </p>
          <p>{chartReadingsLine(result.summary.chartReadings)}</p>
          {result.summary.evaluationErrorCount > 0 ? (
            <p role="alert" style={{ color: "var(--danger)" }}>
              {t.panel.evaluationErrors(result.summary.evaluationErrorCount)}
            </p>
          ) : null}
          {result.summary.scoringErrorCount > 0 ? (
            <p role="alert" style={{ color: "var(--danger)" }}>
              {t.panel.scoringErrors(result.summary.scoringErrorCount)}
            </p>
          ) : null}
        </div>
      );
  }
}

export function RunningHint({ pending }: { pending: boolean }) {
  return (
    <p role="status" className="text-muted-foreground text-xs empty:hidden">
      {pending ? t.panel.runningHint : ""}
    </p>
  );
}

export function NightlyTriggerPanel() {
  const [session, setSession] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<PanelResult | null>(null);

  function submit() {
    setPending(true);
    startTransition(() => {
      triggerNightlyJobAction({ session: session.trim() === "" ? undefined : session })
        .then((response) => {
          setPending(false);
          setResult(response);
        })
        .catch(() => {
          setPending(false);
          setResult({ status: "client_error" });
        });
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="nightly-session">{t.panel.sessionLabel}</Label>
        <Input
          id="nightly-session"
          type="date"
          value={session}
          placeholder={t.panel.sessionPlaceholder}
          onChange={(event) => {
            setSession(event.target.value);
          }}
        />
      </div>

      <div className="flex flex-col items-start gap-1.5">
        <Button onClick={submit} disabled={pending}>
          {pending ? t.panel.running : t.panel.submit}
        </Button>
        <RunningHint pending={pending} />
      </div>

      {result ? (
        <div className="border-border bg-muted/30 flex flex-col gap-2 rounded-[var(--radius)] border p-3 text-xs">
          <h3 className="text-sm font-medium">{t.panel.resultTitle}</h3>
          <ResultBody result={result} />
        </div>
      ) : null}
    </div>
  );
}
