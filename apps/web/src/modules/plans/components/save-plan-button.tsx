"use client";

import Link from "next/link";
import { startTransition, useState } from "react";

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
}: {
  input: BuildPlanActionInput;
  fingerprint: string;
  adjustment?: AdjustmentFields;
  repricing: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [history, setHistory] = useState(() => emptySaveHistory<Saved, string>());
  const view = saveViewFor(history, fingerprint);

  if (view.kind === "saved") {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-[13px]">
          {t.screen.saved}{" "}
          <Link href="/carteira" className="text-primary underline-offset-4 hover:underline">
            {t.screen.goToPortfolio}
          </Link>
        </p>
        <AnalysisDialog
          key={view.saved.operationId}
          subjectKind="contemplated_operation"
          subjectId={view.saved.operationId}
          latest={null}
          usage={view.saved.analysis.usage}
          available={view.saved.analysis.available}
        />
      </div>
    );
  }

  function save() {
    setPending(true);
    startTransition(async () => {
      try {
        const next = await savePlanAction({ ...input, fingerprint, adjustment });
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
      {view.savedBefore && (
        <p className="text-muted-foreground text-xs text-pretty">{t.screen.savedEarlier}</p>
      )}
      {view.error !== null && <ErrorNotice>{view.error}</ErrorNotice>}
      <Button type="button" disabled={pending || repricing} onClick={save}>
        {pending ? t.screen.saving : t.screen.save}
      </Button>
    </div>
  );
}
