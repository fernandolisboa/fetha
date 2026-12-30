"use client";

import Link from "next/link";
import { startTransition, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { AnalysisDialog } from "@/modules/decisions/client";
import { ErrorNotice } from "@/components/error-notice";

import {
  savePlanAction,
  type AdjustmentFields,
  type BuildPlanActionInput,
  type SavePlanResult,
} from "../actions";
import { emptySaveHistory, recordFailed, recordSaved, saveViewFor } from "../save-history";
import { t } from "../strings";

type Saved = Extract<SavePlanResult, { status: "ok" }>;

export function SavePlanButton({
  input,
  fingerprint,
  adjustment,
  repricing,
  newerClose,
  onRefused,
  children,
}: {
  input: BuildPlanActionInput;
  fingerprint: string;
  adjustment?: AdjustmentFields;
  repricing: boolean;
  newerClose: boolean;
  onRefused: (refusal: Extract<SavePlanResult, { status: "error" }>) => void;
  children?: ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const [history, setHistory] = useState(() => emptySaveHistory<Saved>());
  const view = saveViewFor(history, fingerprint);

  function save() {
    setPending(true);
    startTransition(async () => {
      try {
        const next = await savePlanAction({ ...input, fingerprint, adjustment });
        if (next.status === "error") onRefused(next);
        setHistory((current) =>
          next.status === "ok"
            ? recordSaved(current, fingerprint, next)
            : recordFailed(current, fingerprint, t.screen.errors[next.error]),
        );
      } catch {
        setHistory((current) => recordFailed(current, fingerprint, t.screen.saveFailed));
      } finally {
        setPending(false);
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-2">
      {view.kind === "saved" ? (
        <p className="text-[13px]">
          {t.screen.saved}{" "}
          <Link href="/carteira" className="text-primary">
            {t.screen.goToPortfolio}
          </Link>
        </p>
      ) : (
        <>
          {view.savedBefore && (
            <p className="text-muted-foreground text-xs text-pretty">{t.screen.savedEarlier}</p>
          )}
          {view.error !== null && <ErrorNotice>{view.error}</ErrorNotice>}
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {view.kind === "saved" ? (
          <AnalysisDialog
            key={view.saved.operationId}
            subjectKind="contemplated_operation"
            subjectId={view.saved.operationId}
            latest={null}
            usage={view.saved.analysis.usage}
            available={view.saved.analysis.available}
          />
        ) : (
          <Button type="button" disabled={pending || repricing || newerClose} onClick={save}>
            {pending ? t.screen.saving : t.screen.save}
          </Button>
        )}
        {newerClose && view.kind !== "saved" && view.error === null && (
          <p className="text-muted-foreground text-xs text-pretty">{t.screen.saveWaits}</p>
        )}
        {children}
      </div>
    </div>
  );
}
