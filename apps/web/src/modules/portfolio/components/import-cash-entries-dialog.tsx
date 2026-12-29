"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { importCashEntriesAction, type ImportCashEntriesResult } from "../cash-entries-actions";
import { t } from "../strings";

import { useDialogOpen, type ControlledDialogProps } from "./use-dialog-open";

function describe(result: ImportCashEntriesResult): { tone: "ok" | "error"; lines: string[] } {
  if (result.status === "ok") {
    const lines = [t.dashboard.importCashDialog.result(result.inserted, result.alreadyImported)];
    if (result.skipped.debit + result.skipped.unsupported_movement > 0) {
      lines.push(
        t.dashboard.importCashDialog.skipped(
          result.skipped.debit,
          result.skipped.unsupported_movement,
        ),
      );
    }
    return { tone: "ok", lines };
  }
  return {
    tone: "error",
    lines: [
      result.error === "invalid_row"
        ? t.dashboard.importCashDialog.errors.invalid_row(result.row)
        : t.dashboard.importCashDialog.errors[result.error],
    ],
  };
}

export function ImportCashEntriesDialog(dialog: ControlledDialogProps) {
  const router = useRouter();
  const { controlled, open, setOpen } = useDialogOpen(dialog);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<{ tone: "ok" | "error"; lines: string[] } | null>(null);

  function submit(form: HTMLFormElement) {
    setPending(true);
    setOutcome(null);
    const data = new FormData(form);
    startTransition(() => {
      importCashEntriesAction(data)
        .then((result) => {
          setPending(false);
          setOutcome(describe(result));
          if (result.status === "ok") {
            router.refresh();
          }
        })
        .catch(() => {
          setPending(false);
          setOutcome({ tone: "error", lines: [t.dashboard.errors.unavailable] });
        });
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setOutcome(null);
      }}
    >
      {!controlled && (
        <DialogTrigger render={<Button type="button" variant="ghost" />}>
          {t.dashboard.importCashSpreadsheet}
        </DialogTrigger>
      )}
      <DialogContent finalFocus={dialog.finalFocus}>
        <DialogHeader>
          <DialogTitle>{t.dashboard.importCashDialog.title}</DialogTitle>
          <DialogDescription>{t.dashboard.importCashDialog.description}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit(event.currentTarget);
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="import-cash-file">{t.dashboard.importCashDialog.file}</Label>
            <Input
              id="import-cash-file"
              name="file"
              type="file"
              required
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            />
          </div>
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
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {t.dashboard.importCashDialog.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
