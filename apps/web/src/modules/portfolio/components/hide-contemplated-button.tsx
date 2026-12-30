"use client";

import { startTransition, useEffect, useRef, useState } from "react";
import { unstable_rethrow } from "next/navigation";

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

// The row leaves with the button that had focus, and the whole panel with the last one.
function focusAfterRemoval(headingId: string) {
  const heading =
    document.getElementById(headingId) ?? document.querySelector<HTMLElement>("main h1");
  heading?.setAttribute("tabindex", "-1");
  heading?.focus();
}

export function HideContemplatedButton({
  id,
  underlying,
  headingId,
}: {
  id: string;
  underlying: string;
  headingId: string;
}) {
  const hiding = useRef(false);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      // A frame later than the dialog's own focus restore.
      if (hiding.current) {
        requestAnimationFrame(() => {
          focusAfterRemoval(headingId);
        });
      }
    },
    [headingId],
  );

  function confirm() {
    hiding.current = true;
    setPending(true);
    setError(null);
    startTransition(async () => {
      try {
        const result = await hideOperationAction({ id });
        setPending(false);
        if (result.status === "ok") setOpen(false);
        else {
          hiding.current = false;
          setError(
            result.error === "invalid"
              ? t.dashboard.errors.invalid_input
              : t.dashboard.errors[result.error],
          );
        }
      } catch (error) {
        unstable_rethrow(error);
        hiding.current = false;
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
      <DialogTrigger
        render={
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label={labels.hideNamed(underlying)}
          />
        }
      >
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
