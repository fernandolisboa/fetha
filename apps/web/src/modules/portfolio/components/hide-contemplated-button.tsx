"use client";

import { startTransition, useState } from "react";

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

import { hideOperationAction } from "../operations-actions";
import { t } from "../strings";

const labels = t.list;

export function HideContemplatedButton({ id, underlying }: { id: string; underlying: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function confirm() {
    setPending(true);
    setError(null);
    startTransition(async () => {
      try {
        const result = await hideOperationAction({ id });
        setPending(false);
        if (result.status === "ok") setOpen(false);
        else
          setError(
            result.error === "invalid"
              ? t.dashboard.errors.invalid_input
              : t.dashboard.errors[result.error],
          );
      } catch {
        setPending(false);
        setError(t.dashboard.errors.unavailable);
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setError(null);
      }}
    >
      <DialogTrigger render={<Button type="button" size="sm" variant="ghost" />}>
        {labels.hide}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.hideTitle(underlying)}</DialogTitle>
          <DialogDescription>{labels.hideDescription}</DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setOpen(false);
            }}
          >
            {labels.hideCancel}
          </Button>
          <Button type="button" disabled={pending} onClick={confirm}>
            {labels.hideConfirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
