"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { Decimal } from "decimal.js";
import { centavosSchema, decimalStringSchema } from "@fetha/contracts";

import { formatBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";

import { paperFillDefaultsAction, recordFillAction } from "../portfolio-actions";
import { t } from "../strings";

type Side = "buy" | "sell";

function field(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

// A paper portfolio's fills may only carry these sessions (docs/adr/0085 "Paper fills"): the
// latest closed one and, once it has opened, today. Once today has opened the price is the user's.
export interface PaperSessions {
  latestClosed: string;
  today: string | null;
}

interface PaperDefaults {
  price: string | null;
  costs: string | null;
  hint: string;
}

function sessionLabel(date: string): string {
  return formatSessionDate(date);
}

function centavosAsInput(centavos: number): string {
  return formatDecimal(decimalStringSchema.parse(new Decimal(centavos).div(100).toFixed(2)), 2);
}

export function RecordFillDialog({
  today,
  portfolioId,
  paperSessions = null,
}: {
  today: string;
  portfolioId: string;
  paperSessions?: PaperSessions | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<Side>("buy");
  const [paperSession, setPaperSession] = useState(
    paperSessions?.today ?? paperSessions?.latestClosed ?? today,
  );
  const [defaults, setDefaults] = useState<PaperDefaults | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const labels = t.dashboard.recordDialog;
  const paper = paperSessions !== null;
  const priceRequired = !paper || paperSessions.today !== null;

  function loadDefaults(form: HTMLFormElement | null, nextSide: Side = side) {
    if (!paper || !form) return;
    const data = new FormData(form);
    const ticker = field(data, "ticker").trim();
    const quantity = field(data, "quantity").trim();
    if (!ticker || !quantity) return;
    startTransition(() => {
      paperFillDefaultsAction({ portfolioId, ticker, side: nextSide, quantity })
        .then((result) => {
          if (result.status !== "ok") {
            setDefaults(null);
            return;
          }
          const lastClose = result.lastClose
            ? t.portfolios.lastClose(
                formatDecimal(result.lastClose.price, 2),
                sessionLabel(result.lastClose.session),
              )
            : null;
          if (result.price === null || result.costsCentavos === null) {
            setDefaults({
              price: null,
              costs: null,
              hint: [lastClose, t.portfolios.priceRequiredHint].filter(Boolean).join(" · "),
            });
            return;
          }
          const price = formatDecimal(result.price, 2);
          setDefaults({
            price,
            costs: centavosAsInput(result.costsCentavos),
            hint: `${t.portfolios.referenceClose(price, sessionLabel(result.session))} · ${t.portfolios.estimatedCosts(formatBRL(centavosSchema.parse(result.costsCentavos)))}`,
          });
        })
        .catch(() => {
          setDefaults(null);
        });
    });
  }

  function submit(form: HTMLFormElement) {
    const data = new FormData(form);
    setPending(true);
    setError(null);
    startTransition(() => {
      recordFillAction({
        portfolioId,
        ticker: field(data, "ticker"),
        side,
        quantity: field(data, "quantity"),
        price: field(data, "price"),
        session: paper ? paperSession : field(data, "session"),
        costs: field(data, "costs"),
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
        if (!next) {
          setError(null);
          setDefaults(null);
        }
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" />}>
        {t.dashboard.recordFill}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.title}</DialogTitle>
        </DialogHeader>
        <form
          id="record-fill-form"
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit(event.currentTarget);
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="fill-ticker">{labels.instrument}</Label>
              <Input
                id="fill-ticker"
                name="ticker"
                required
                autoComplete="off"
                className="font-mono uppercase"
                onBlur={(event) => {
                  loadDefaults(event.currentTarget.form);
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label>{labels.side}</Label>
              <Select
                items={[
                  { value: "buy", label: t.dashboard.fills.buy },
                  { value: "sell", label: t.dashboard.fills.sell },
                ]}
                value={side}
                onValueChange={(next) => {
                  if (next === "buy" || next === "sell") {
                    setSide(next);
                    loadDefaults(
                      document.querySelector<HTMLFormElement>("#record-fill-form"),
                      next,
                    );
                  }
                }}
              >
                <SelectTrigger aria-label={labels.side} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="buy">{t.dashboard.fills.buy}</SelectItem>
                  <SelectItem value="sell">{t.dashboard.fills.sell}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="fill-quantity">{labels.quantity}</Label>
              <Input
                id="fill-quantity"
                name="quantity"
                required
                inputMode="numeric"
                className="font-mono tabular-nums"
                onBlur={(event) => {
                  loadDefaults(event.currentTarget.form);
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="fill-price">{labels.price}</Label>
              <Input
                id="fill-price"
                name="price"
                required={priceRequired}
                inputMode="decimal"
                placeholder={priceRequired ? "38,42" : (defaults?.price ?? "38,42")}
                className="font-mono tabular-nums"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="fill-session">{labels.date}</Label>
              {paperSessions ? (
                <Select
                  items={[
                    {
                      value: paperSessions.latestClosed,
                      label: sessionLabel(paperSessions.latestClosed),
                    },
                    ...(paperSessions.today
                      ? [{ value: paperSessions.today, label: sessionLabel(paperSessions.today) }]
                      : []),
                  ]}
                  value={paperSession}
                  onValueChange={(next) => {
                    if (typeof next === "string") setPaperSession(next);
                  }}
                >
                  <SelectTrigger id="fill-session" aria-label={labels.date} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={paperSessions.latestClosed}>
                      {sessionLabel(paperSessions.latestClosed)}
                    </SelectItem>
                    {paperSessions.today && (
                      <SelectItem value={paperSessions.today}>
                        {sessionLabel(paperSessions.today)}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="fill-session"
                  name="session"
                  type="date"
                  required
                  max={today}
                  defaultValue={today}
                />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="fill-costs">{labels.costs}</Label>
              <Input
                id="fill-costs"
                name="costs"
                inputMode="decimal"
                placeholder={defaults?.costs ?? "0,00"}
                className="font-mono tabular-nums"
              />
            </div>
          </div>
          {paper && (
            <p className="text-muted-foreground text-[12px]" aria-live="polite">
              {defaults?.hint ??
                (priceRequired ? t.portfolios.priceRequiredHint : t.portfolios.paperFillHint)}
            </p>
          )}
          {error && (
            <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {labels.submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
