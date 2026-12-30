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
import { parsePtBrInteger } from "@/lib/format/parse-integer";
import { formatQuantity } from "@/lib/format/quantity";

import { RecordRepeats, RepeatsBackButton } from "../../components/record-repeats";
import { useRepeatsReview } from "../../components/use-repeats-review";

import { executeRebalanceProposalAction } from "../actions";
import { t } from "../strings";

const labels = t.actions;

export interface ExecuteTradeDraft {
  key: string;
  label: string;
  ticker: string;
  side: "buy" | "sell";
  quantity: number;
  price: string;
}

interface FillDraft extends Omit<ExecuteTradeDraft, "quantity"> {
  quantity: string;
  costs: string;
}

// "Executei" on the real portfolio's proposal (docs/adr/0093, the plan pattern of ADR-0079 #381):
// prefilled with the proposed trades; the user records what the broker actually filled.
export function ExecuteProposalDialog({
  proposalId,
  today,
  trades,
}: {
  proposalId: string;
  today: string;
  trades: ExecuteTradeDraft[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [costsMissing, setCostsMissing] = useState(false);
  const [session, setSession] = useState(today);
  const [fills, setFills] = useState<FillDraft[]>(() =>
    trades.map((trade) => ({ ...trade, quantity: formatQuantity(trade.quantity), costs: "" })),
  );
  const { state: repeats, titleRef, headingRef } = useRepeatsReview();

  function update(index: number, patch: Partial<FillDraft>) {
    setFills((previous) =>
      previous.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    );
  }

  function submit() {
    setPending(true);
    setError(null);
    setCostsMissing(false);
    const receive = repeats.receiver();
    startTransition(() => {
      executeRebalanceProposalAction({
        proposalId,
        session,
        fills: fills.map(({ ticker, side, quantity, price, costs }) => ({
          ticker,
          side,
          quantity,
          price,
          costs,
        })),
        repeats: repeats.answers,
      })
        .then((result) => {
          setPending(false);
          if (result.status === "review") {
            receive(result);
          } else if (result.status === "ok") {
            repeats.reset();
            setOpen(false);
            router.refresh();
          } else {
            setError(
              result.error === "prices_required"
                ? labels.errors.invalid_input
                : labels.errors[result.error],
            );
            setCostsMissing(result.error === "costs_required");
          }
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
        if (!next) {
          setError(null);
          setCostsMissing(false);
          repeats.reset();
        }
      }}
    >
      <DialogTrigger render={<Button type="button" size="sm" />}>{labels.executed}</DialogTrigger>
      <DialogContent className="max-h-[85vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1}>
            {labels.executeTitle}
          </DialogTitle>
          <DialogDescription className={repeats.review ? "sr-only" : undefined}>
            {labels.executeDescription}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className={repeats.review ? "hidden" : "flex flex-col gap-1"}>
            <Label htmlFor="rebalance-execute-session">{labels.date}</Label>
            <Input
              id="rebalance-execute-session"
              type="date"
              required
              value={session}
              max={today}
              onChange={(event) => {
                setSession(event.target.value);
              }}
            />
          </div>
          <div className={repeats.review ? "hidden" : "flex flex-col gap-3"}>
            {fills.map((fill, index) => (
              <div key={fill.key} className="grid grid-cols-6 items-end gap-2">
                <div className="col-span-6 flex items-center justify-between text-[12px]">
                  <span className="font-mono uppercase">{fill.label}</span>
                  <span className="text-muted-foreground">
                    {fill.side === "buy" ? t.detail.sideLabel.buy : t.detail.sideLabel.sell}
                  </span>
                </div>
                <div className="col-span-2 flex flex-col gap-1">
                  <Label htmlFor={`rebalance-quantity-${fill.key}`}>{labels.quantity}</Label>
                  <Input
                    id={`rebalance-quantity-${fill.key}`}
                    required
                    inputMode="numeric"
                    className="font-mono tabular-nums"
                    value={fill.quantity}
                    onChange={(event) => {
                      update(index, { quantity: event.target.value });
                    }}
                  />
                </div>
                <div className="col-span-2 flex flex-col gap-1">
                  <Label htmlFor={`rebalance-price-${fill.key}`}>{labels.price}</Label>
                  <Input
                    id={`rebalance-price-${fill.key}`}
                    required
                    inputMode="decimal"
                    className="font-mono tabular-nums"
                    value={fill.price}
                    onChange={(event) => {
                      update(index, { price: event.target.value });
                    }}
                  />
                </div>
                <div className="col-span-2 flex flex-col gap-1">
                  <Label htmlFor={`rebalance-costs-${fill.key}`}>{labels.costs}</Label>
                  <Input
                    id={`rebalance-costs-${fill.key}`}
                    required={parsePtBrInteger(fill.quantity) !== 0}
                    inputMode="decimal"
                    aria-invalid={
                      (costsMissing &&
                        parsePtBrInteger(fill.quantity) !== 0 &&
                        !fill.costs.trim()) ||
                      undefined
                    }
                    aria-describedby="rebalance-costs-hint"
                    className="font-mono tabular-nums"
                    value={fill.costs}
                    onChange={(event) => {
                      update(index, { costs: event.target.value });
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          {!repeats.review && (
            <p id="rebalance-costs-hint" className="text-muted-foreground text-[12px]">
              {labels.costsHint}
            </p>
          )}
          <RecordRepeats state={repeats} mode="standalone" headingRef={headingRef} />
          {error && (
            <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          )}
          <DialogFooter>
            <RepeatsBackButton state={repeats} disabled={pending} />
            <Button type="submit" disabled={pending}>
              {pending ? labels.executing : labels.confirmExecute}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
