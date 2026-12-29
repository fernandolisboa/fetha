"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { Decimal } from "decimal.js";
import { decimalStringSchema, type Centavos, type DecimalString } from "@fetha/contracts";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatBRL } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { formatQuantity } from "@/lib/format/quantity";

import { confirmSettlementAction } from "../portfolio-actions";
import { t } from "../strings";

type OptionOutcome = "exercised" | "assigned" | "expired_worthless";

export interface SettlementLegView {
  ticker: string;
  role: "stock" | "call" | "put";
  side: "buy" | "sell";
  quantity: number;
  price: DecimalString | null;
  strike: DecimalString | null;
  intrinsicValue: DecimalString | null;
  proposed: OptionOutcome | "kept";
  // ADR-0062: non-null on a cash-settled leg (e.g. an Ibovespa option), the signed cash flow
  // the leg's close pays or receives in lieu of a fill on the underlying; a physically-settled
  // leg never carries one.
  cashSettlementValue: Centavos | null;
  // docs/adr/0085 "Settlement": a paper delivery's cost-model charge, prefilled; null on real.
  defaultCostsCentavos: number | null;
}

function defaultCosts(leg: SettlementLegView, outcome: OptionOutcome): string {
  if (leg.defaultCostsCentavos === null || outcome === "expired_worthless") return "";
  return formatDecimal(
    decimalStringSchema.parse(new Decimal(leg.defaultCostsCentavos).div(100).toFixed(2)),
    2,
  );
}

interface Choice {
  outcome: OptionOutcome;
  price: string;
  costs: string;
}

const labels = t.dashboard.settlements;

// DESIGN.md's money convention: a credit (money received, positive signed
// cash flow) is prefixed "+ R$"; a debit already reads negative through
// `formatBRL`'s own minus sign. `signedMoney` and `formatNetPremium` apply the
// same convention to net premium elsewhere in the dashboard.
function formatSignedBRL(value: Centavos): string {
  return value > 0 ? `+ ${formatBRL(value)}` : formatBRL(value);
}

// ADR-0062: an ITM cash-settled leg's cash flow is never zero, so "expired worthless" is never a
// legitimate choice for it. The trigger's labels and the listed options come from this one list.
function outcomeItems(
  leg: SettlementLegView,
  allowed: OptionOutcome,
): { value: OptionOutcome; label: string }[] {
  const items: { value: OptionOutcome; label: string }[] = [
    { value: allowed, label: labels.outcomes[allowed] },
  ];
  if (leg.cashSettlementValue === null || leg.cashSettlementValue === 0) {
    items.push({ value: "expired_worthless", label: labels.outcomes.expired_worthless });
  }
  return items;
}

export function SettlementDialog({
  portfolioId,
  operationId,
  underlying,
  expiry,
  underlyingClose,
  legs,
}: {
  portfolioId: string;
  operationId: string;
  underlying: string;
  expiry: string;
  underlyingClose: DecimalString;
  legs: SettlementLegView[];
}) {
  const router = useRouter();
  const optionLegs = legs.filter((leg) => leg.proposed !== "kept");
  const initial = () =>
    Object.fromEntries(
      optionLegs.map((leg) => [
        leg.ticker,
        {
          outcome: leg.proposed as OptionOutcome,
          price: leg.price ? formatDecimal(leg.price) : leg.strike ? formatDecimal(leg.strike) : "",
          costs: defaultCosts(leg, leg.proposed as OptionOutcome),
        },
      ]),
    ) as Record<string, Choice>;
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Record<string, Choice>>(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function update(ticker: string, patch: Partial<Choice>) {
    setChoices((current) => {
      const existing = current[ticker];
      return existing ? { ...current, [ticker]: { ...existing, ...patch } } : current;
    });
  }

  function confirm() {
    setPending(true);
    setError(null);
    startTransition(() => {
      confirmSettlementAction({
        portfolioId,
        operationId,
        choices: optionLegs.map((leg) => ({
          ticker: leg.ticker,
          outcome: choices[leg.ticker]?.outcome ?? "expired_worthless",
          price: choices[leg.ticker]?.price ?? "",
          costs: choices[leg.ticker]?.costs ?? "",
          // #271 review round 1 item 8: the delivered quantity this dialog showed, so the server
          // can refuse rather than settle against a figure a factor ingested since render.
          quantity: leg.quantity,
          cashSettlementValue: leg.cashSettlementValue,
        })),
      })
        .then((result) => {
          setPending(false);
          if (result.status === "ok") {
            setOpen(false);
            router.refresh();
          } else {
            setError(t.dashboard.errors[result.error]);
          }
        })
        .catch(() => {
          setPending(false);
          setError(t.dashboard.errors.unavailable);
        });
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setChoices(initial());
          setError(null);
        }
      }}
    >
      <DialogTrigger render={<Button type="button" size="sm" variant="outline" />}>
        {labels.review}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {labels.dialogTitle} <span className="font-mono uppercase">{underlying}</span> ·{" "}
            <span className="font-mono tabular-nums">{expiry}</span>
          </DialogTitle>
          <DialogDescription>
            {labels.underlyingClose}:{" "}
            <span className="font-mono tabular-nums">{formatDecimal(underlyingClose)}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col divide-y" style={{ borderColor: "var(--line-soft)" }}>
          {legs.map((leg) => {
            const choice = choices[leg.ticker];
            const allowed: OptionOutcome = leg.side === "buy" ? "exercised" : "assigned";
            return (
              <div key={leg.ticker} className="flex flex-col gap-2 py-3">
                <div className="flex items-baseline justify-between gap-3 text-[13px]">
                  <span>
                    <span style={{ color: leg.side === "buy" ? "var(--up)" : "var(--down)" }}>
                      {leg.side === "buy" ? t.dashboard.fills.buy : t.dashboard.fills.sell}
                    </span>{" "}
                    <span className="font-mono tabular-nums">{formatQuantity(leg.quantity)}</span>{" "}
                    <span className="font-mono uppercase">{leg.ticker}</span>
                  </span>
                  {leg.strike && (
                    <span className="text-muted-foreground font-mono text-[12px] tabular-nums">
                      {labels.strike} {formatDecimal(leg.strike)} · {labels.intrinsic}{" "}
                      {formatDecimal(leg.intrinsicValue ?? ("0" as DecimalString))}
                      {leg.cashSettlementValue !== null && (
                        <>
                          {" "}
                          · {labels.cashSettlement} {formatSignedBRL(leg.cashSettlementValue)}
                        </>
                      )}
                    </span>
                  )}
                </div>
                {!choice ? (
                  <p className="text-muted-foreground text-[12px]">{labels.outcomes.kept}</p>
                ) : (
                  <div className="grid grid-cols-[minmax(0,1fr)_120px_120px] items-end gap-2">
                    <Select
                      items={outcomeItems(leg, allowed)}
                      value={choice.outcome}
                      onValueChange={(next) => {
                        if (next === allowed || next === "expired_worthless") {
                          update(leg.ticker, { outcome: next, costs: defaultCosts(leg, next) });
                        }
                      }}
                    >
                      <SelectTrigger
                        aria-label={`${labels.outcome} ${leg.ticker}`}
                        className="w-full"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {outcomeItems(leg, allowed).map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {choice.outcome !== "expired_worthless" && (
                      <>
                        {leg.cashSettlementValue === null ? (
                          <Input
                            aria-label={`${labels.stockPrice} ${leg.ticker}`}
                            value={choice.price}
                            inputMode="decimal"
                            className="font-mono tabular-nums"
                            onChange={(event) => {
                              update(leg.ticker, { price: event.target.value });
                            }}
                          />
                        ) : (
                          // A cash-settled leg's closing price is the engine's own cash flow
                          // (ADR-0062, shown above), not a stock fill price: no input to collect.
                          <span />
                        )}
                        <Input
                          aria-label={`${labels.costs} ${leg.ticker}`}
                          value={choice.costs}
                          placeholder="0,00"
                          inputMode="decimal"
                          className="font-mono tabular-nums"
                          onChange={(event) => {
                            update(leg.ticker, { costs: event.target.value });
                          }}
                        />
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {error && (
          <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" disabled={pending} onClick={confirm}>
            {labels.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
