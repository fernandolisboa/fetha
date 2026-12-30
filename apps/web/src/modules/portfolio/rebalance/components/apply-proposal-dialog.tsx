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
import { formatDecimal } from "@/lib/format/decimal";
import { formatSessionDate } from "@/lib/format/date-time";

import {
  applyRebalanceProposalAction,
  type ApplyPriceRequest,
  type ResolveProposalResult,
} from "../actions";
import { t } from "../strings";

const labels = t.actions;

function errorText(result: Extract<ResolveProposalResult, { status: "error" }>): string {
  if (result.error === "prices_required") return labels.pricesRequired;
  return labels.errors[result.error];
}

// "Aplicar" on a paper portfolio's proposal (docs/adr/0093): one click while the latest close is
// current; once today's session has opened, the action answers with the tickers and the dialog
// asks for each one's price, the last close shown as a hint (ADR-0085).
export function ApplyProposalDialog({ proposalId }: { proposalId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requests, setRequests] = useState<ApplyPriceRequest[]>([]);
  const [prices, setPrices] = useState<Record<string, string>>({});

  function submit() {
    setPending(true);
    setError(null);
    startTransition(() => {
      applyRebalanceProposalAction({
        proposalId,
        ...(requests.length > 0 ? { prices } : {}),
      })
        .then((result) => {
          setPending(false);
          if (result.status === "ok") {
            setOpen(false);
            router.refresh();
            return;
          }
          // A paper portfolio is never asked about imported fills.
          if (result.status === "review") {
            setError(labels.errors.unavailable);
            return;
          }
          if (result.error === "prices_required") setRequests(result.tickers);
          setError(errorText(result));
        })
        .catch(() => {
          setPending(false);
          setError(labels.errors.unavailable);
        });
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
    >
      <DialogTrigger render={<Button type="button" size="sm" />}>{labels.apply}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.applyTitle}</DialogTitle>
          <DialogDescription>{labels.applyDescription}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          {requests.map((request) => (
            <div key={request.ticker} className="flex flex-col gap-1">
              <Label htmlFor={`apply-price-${request.ticker}`}>
                <span className="font-mono uppercase">{request.ticker}</span> · {labels.price}
              </Label>
              <Input
                id={`apply-price-${request.ticker}`}
                required
                inputMode="decimal"
                className="font-mono tabular-nums"
                value={prices[request.ticker] ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  setPrices((previous) => ({ ...previous, [request.ticker]: value }));
                }}
              />
              {request.lastClose && (
                <span className="text-muted-foreground font-mono text-xs tabular-nums">
                  {labels.lastClose(
                    formatDecimal(request.lastClose.price, 2),
                    formatSessionDate(request.lastClose.session),
                  )}
                </span>
              )}
            </div>
          ))}
          {error && (
            <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? labels.applying : labels.confirmApply}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
