"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { DeletedRow } from "../import-repository";
import { importFillsAction, type ImportFillsResult } from "../portfolio-actions";
import { t } from "../strings";

import { DeletedRowsList, ImportRepeatsReview } from "./import-repeats-review";
import { useDialogOpen, type ControlledDialogProps } from "./use-dialog-open";

type Review = Extract<ImportFillsResult, { status: "review" }>;

interface Outcome {
  tone: "ok" | "error";
  lines: string[];
  deleted: DeletedRow[];
}

function failure(line: string): Outcome {
  return { tone: "error", lines: [line], deleted: [] };
}

function describe(result: Exclude<ImportFillsResult, Review>): Outcome {
  if (result.status === "error") {
    return failure(
      result.error === "invalid_row"
        ? t.dashboard.errors.invalid_row(result.row)
        : t.dashboard.errors[result.error],
    );
  }
  const lines = [t.dashboard.importDialog.result(result.inserted, result.alreadyImported)];
  if (result.matched > 0) {
    lines.push(t.dashboard.importDialog.matched(result.matched));
  }
  if (
    result.skipped.exercise + result.skipped.unsupported_market + result.skipped.index_stock_leg >
    0
  ) {
    lines.push(
      t.dashboard.importDialog.skipped(
        result.skipped.exercise,
        result.skipped.unsupported_market,
        result.skipped.index_stock_leg,
      ),
    );
  }
  return { tone: "ok", lines, deleted: result.deleted };
}

function toggled(set: ReadonlySet<string>, value: string, present: boolean): Set<string> {
  const next = new Set(set);
  if (present) next.add(value);
  else next.delete(value);
  return next;
}

export function ImportFillsDialog(dialog: ControlledDialogProps) {
  const router = useRouter();
  const { controlled, open, setOpen } = useDialogOpen(dialog);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [different, setDifferent] = useState<ReadonlySet<string>>(new Set());
  const [restore, setRestore] = useState<readonly string[]>([]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const wasReviewing = useRef(false);
  // An answer to a file the user has since dropped is not shown.
  const generation = useRef(0);
  const reviewBasis = review?.basis;

  useEffect(() => {
    if (reviewBasis) {
      wasReviewing.current = true;
      reviewHeading.current?.focus();
    } else if (wasReviewing.current) {
      wasReviewing.current = false;
      title.current?.focus();
    }
  }, [reviewBasis]);

  function reset() {
    generation.current += 1;
    setPending(false);
    setOutcome(null);
    setReview(null);
    setDifferent(new Set());
    setRestore([]);
    setSelected(new Set());
  }

  function submit(restoring: readonly string[]) {
    if (!form.current) return;
    const data = new FormData(form.current);
    if (review) {
      data.set("basis", review.basis);
      data.set(
        "different",
        JSON.stringify(review.repeats.map(({ id }) => id).filter((id) => different.has(id))),
      );
    }
    if (restoring.length > 0) {
      data.set("restore", JSON.stringify(restoring));
    }
    const sent = generation.current;
    setRestore(restoring);
    setPending(true);
    setOutcome(null);
    startTransition(() => {
      importFillsAction(data)
        .then((result) => {
          if (result.status === "ok") router.refresh();
          if (sent !== generation.current) return;
          setPending(false);
          if (result.status === "review") {
            setReview(result);
            return;
          }
          if (result.status === "ok") {
            setReview(null);
            setDifferent(new Set());
            setRestore([]);
            setSelected(new Set());
          }
          setOutcome(describe(result));
        })
        .catch(() => {
          if (sent !== generation.current) return;
          setPending(false);
          setOutcome(failure(t.dashboard.errors.unavailable));
        });
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          wasReviewing.current = false;
          reset();
        }
      }}
    >
      {!controlled && (
        <DialogTrigger render={<Button type="button" />}>
          {t.dashboard.importSpreadsheet}
        </DialogTrigger>
      )}
      <DialogContent
        finalFocus={dialog.finalFocus}
        className="max-h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle ref={title} tabIndex={-1}>
            {t.dashboard.importDialog.title}
          </DialogTitle>
          <DialogDescription className={review ? "sr-only" : undefined}>
            {t.dashboard.importDialog.description}
          </DialogDescription>
        </DialogHeader>
        <form
          ref={form}
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit(restore);
          }}
        >
          <div className={review ? "hidden" : "flex flex-col gap-1"}>
            <Label htmlFor="import-file">{t.dashboard.importDialog.file}</Label>
            <Input
              id="import-file"
              name="file"
              type="file"
              required
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={reset}
            />
          </div>
          {review && (
            <ImportRepeatsReview
              repeats={review.repeats}
              different={different}
              changed={review.changed}
              headingRef={reviewHeading}
              onSameChange={(id, same) => {
                setDifferent((current) => toggled(current, id, !same));
              }}
            />
          )}
          {outcome && (
            <div
              role={outcome.tone === "error" ? "alert" : "status"}
              className="flex flex-col gap-1 text-[12px]"
              style={{ color: outcome.tone === "error" ? "var(--danger)" : undefined }}
            >
              {outcome.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}
          {outcome && outcome.deleted.length > 0 && (
            <DeletedRowsList
              rows={outcome.deleted}
              selected={selected}
              pending={pending}
              onSelectedChange={(importKey, checked) => {
                setSelected((current) => toggled(current, importKey, checked));
              }}
              onRestore={() => {
                submit([...selected]);
              }}
            />
          )}
          <DialogFooter>
            {review && (
              <Button type="button" variant="outline" disabled={pending} onClick={reset}>
                {t.dashboard.importDialog.back}
              </Button>
            )}
            {/* Keyed: a reused node would turn into a submit button while the click that closes
                the dialog is still being handled, and submit the form. */}
            {outcome?.tone === "ok" ? (
              <DialogClose key="done" render={<Button type="button" />}>
                {t.dashboard.importDialog.done}
              </DialogClose>
            ) : (
              <Button key="submit" type="submit" disabled={pending}>
                {t.dashboard.importDialog.submit}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
