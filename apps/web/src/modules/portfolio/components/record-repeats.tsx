"use client";

import Link from "next/link";
import type { Ref } from "react";

import { Button } from "@/components/ui/button";
import { formatSessionDate } from "@/lib/format/date-time";

import type { RecordMode, RecordReviewRepeat } from "../recorded-repeats";
import { t } from "../strings";

import { ImportRepeatsReview } from "./import-repeats-review";
import type { RepeatsReview } from "./use-repeats-review";

const labels = t.dashboard.recordRepeats;

function OperationNotes({ repeat, mode }: { repeat: RecordReviewRepeat; mode: RecordMode }) {
  return repeat.operations.map((operation) => (
    <p key={operation.id} className="text-muted-foreground">
      {labels.noteLead}{" "}
      <Link href={`/carteira/operacoes/${operation.id}`} className="underline underline-offset-3">
        {labels.noteOperation(operation.underlying, formatSessionDate(operation.openedAt))}
      </Link>
      {mode === "standalone" ? labels.noteStays : labels.noteTakeOut}
    </p>
  ));
}

export function RecordRepeats({
  state,
  mode,
  headingRef,
}: {
  state: RepeatsReview;
  mode: RecordMode;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { review, different, gone, setSame } = state;
  if (!review) {
    return gone ? (
      <p role="status" className="text-[12px]" style={{ color: "var(--warning)" }}>
        {labels.gone}
      </p>
    ) : null;
  }
  const allGrouped = review.repeats.every((repeat) => repeat.operations.length > 0);
  const typedHelp = allGrouped ? labels.helpGrouped : labels.helpTyped;
  return (
    <ImportRepeatsReview
      repeats={review.repeats}
      different={different}
      changed={review.changed}
      headingRef={headingRef}
      onSameChange={setSame}
      labels={{
        title: labels.title,
        description: () => labels.description,
        help: mode === "standalone" ? typedHelp : labels.helpOperation,
        storedSide: labels.stored,
        incomingSide: labels.incoming,
      }}
      note={(repeat) => <OperationNotes repeat={repeat} mode={mode} />}
    />
  );
}

export function RepeatsBackButton({
  state,
  disabled,
}: {
  state: RepeatsReview;
  disabled: boolean;
}) {
  return state.review ? (
    <Button type="button" variant="outline" disabled={disabled} onClick={state.back}>
      {t.dashboard.importDialog.back}
    </Button>
  ) : null;
}
