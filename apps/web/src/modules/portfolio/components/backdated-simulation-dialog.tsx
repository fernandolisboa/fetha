"use client";

import { startTransition, useState } from "react";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatQuantity } from "@/lib/format/quantity";

import {
  simulateBackdatedAction,
  type BackdatedLegPrice,
  type BackdatedLegResult,
  type SimulateBackdatedInput,
} from "../paper-backdated-actions";
import { PORTFOLIO_NAME_MAX_LENGTH } from "../portfolio-name";
import type { FillSide } from "../schema";
import { t } from "../strings";

import { AssetPicker, type AssetSearch } from "./asset-picker";
import { backdatedErrorText, priceSourceNote, typedBackdatedLegs } from "./backdated-simulation";
import { RetroactiveMarker } from "./retroactive-marker";
import { useDialogOpen, type ControlledDialogProps } from "./use-dialog-open";

const labels = t.backdated;
const NEW_TARGET = "__new__";

export interface BackdatedBounds {
  first: string;
  last: string;
}

export interface BackdatedLegInput {
  ticker: string;
  side: FillSide;
  quantity: number;
}

// Either the Carteira's own form (one asset, side and quantity) or the builder's structure, whose
// legs are already chosen ("Simular a partir de", docs/adr/0092).
export type BackdatedSource =
  { kind: "asset"; search: AssetSearch } | { kind: "legs"; legs: BackdatedLegInput[] };

function LegPrice({ label, price }: { label: string; price: BackdatedLegPrice }) {
  return (
    <span className="flex flex-col">
      <span>
        <span className="text-muted-foreground">{label}</span>{" "}
        <span className="font-mono tabular-nums">{formatDecimal(price.price)}</span>
      </span>
      <span
        className="text-[11px]"
        style={{ color: price.priceSource === "fair_value" ? "var(--warning)" : "var(--muted)" }}
      >
        {priceSourceNote(price.priceSource)}
      </span>
    </span>
  );
}

function PricedLegs({ legs }: { legs: BackdatedLegResult[] }) {
  return (
    <ul className="flex flex-col divide-y text-[12px]" style={{ borderColor: "var(--line-soft)" }}>
      {legs.map((leg) => (
        <li
          key={leg.ticker}
          className="grid grid-cols-[minmax(0,1fr)] gap-1 py-2 sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)] sm:gap-3"
        >
          <span className="font-mono uppercase">{leg.ticker}</span>
          <LegPrice label={labels.entryPrice} price={leg.entry} />
          {leg.exit && <LegPrice label={labels.exitPrice} price={leg.exit} />}
        </li>
      ))}
    </ul>
  );
}

function legSummary(leg: BackdatedLegInput): string {
  return `${leg.side === "buy" ? "+" : "−"}${formatQuantity(leg.quantity)} ${leg.ticker}`;
}

export function BackdatedSimulationDialog({
  source,
  paperPortfolios,
  bounds,
  defaultPortfolioId,
  disabled = false,
  ...dialog
}: ControlledDialogProps & {
  source: BackdatedSource;
  paperPortfolios: { id: string; name: string }[];
  bounds: BackdatedBounds;
  defaultPortfolioId?: string;
  disabled?: boolean;
}) {
  const { controlled, open, setOpen } = useDialogOpen(dialog);
  const [target, setTarget] = useState(defaultPortfolioId ?? paperPortfolios[0]?.id ?? NEW_TARGET);
  const [ticker, setTicker] = useState("");
  const [side, setSide] = useState<FillSide>("buy");
  const [entry, setEntry] = useState(bounds.last);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ portfolioId: string; legs: BackdatedLegResult[] } | null>(
    null,
  );

  const fromBuilder = source.kind === "legs";

  function submit(form: HTMLFormElement) {
    if (source.kind === "asset" && ticker === "") {
      setError(labels.errors.invalid_input);
      return;
    }
    const data = new FormData(form);
    const value = (name: string) => {
      const raw = data.get(name);
      return typeof raw === "string" ? raw : "";
    };
    let legs: BackdatedLegInput[];
    if (source.kind === "legs") {
      legs = source.legs;
    } else {
      const typed = typedBackdatedLegs(ticker, side, value("quantity"));
      if (!typed) {
        setError(labels.errors.invalid_quantity);
        return;
      }
      legs = typed;
    }
    const exit = value("exitSession");
    const input: SimulateBackdatedInput = {
      legs,
      entrySession: value("entrySession"),
      exitSession: exit === "" ? null : exit,
      target:
        target === NEW_TARGET
          ? { kind: "new", name: value("name"), startingCash: value("startingCash") }
          : { kind: "existing", portfolioId: target },
    };
    setPending(true);
    setError(null);
    startTransition(() => {
      simulateBackdatedAction(input)
        .then((result) => {
          setPending(false);
          if (result.status === "ok") {
            setDone({ portfolioId: result.portfolioId, legs: result.legs });
          } else {
            setError(backdatedErrorText(result.error));
          }
        })
        .catch(() => {
          setPending(false);
          setError(labels.errors.other);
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
          setDone(null);
        }
      }}
    >
      {!controlled && (
        <DialogTrigger
          render={<Button type="button" variant="outline" size="sm" disabled={disabled} />}
        >
          {fromBuilder ? labels.builderAction : labels.action}
        </DialogTrigger>
      )}
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg"
        finalFocus={dialog.finalFocus}
      >
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {fromBuilder ? labels.builderTitle : labels.title}
            <RetroactiveMarker />
          </DialogTitle>
          <DialogDescription>
            {fromBuilder ? labels.builderDescription : labels.description}
          </DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-[13px]">
              {labels.done}
            </p>
            <PricedLegs legs={done.legs} />
            <Link
              href={`/carteira?carteira=${done.portfolioId}`}
              className={buttonVariants({ variant: "default", className: "self-start" })}
              onClick={() => {
                setOpen(false);
                setDone(null);
              }}
            >
              {labels.open}
            </Link>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              submit(event.currentTarget);
            }}
          >
            {source.kind === "asset" ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="backdated-asset">{labels.asset}</Label>
                  <AssetPicker
                    id="backdated-asset"
                    value={ticker}
                    onChange={setTicker}
                    search={source.search}
                    session={entry}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="backdated-side">{labels.side}</Label>
                  <Select
                    items={[
                      { value: "buy", label: labels.buy },
                      { value: "sell", label: labels.sell },
                    ]}
                    value={side}
                    onValueChange={(next) => {
                      if (next === "buy" || next === "sell") setSide(next);
                    }}
                  >
                    <SelectTrigger id="backdated-side" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="buy">{labels.buy}</SelectItem>
                      <SelectItem value="sell">{labels.sell}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="backdated-quantity">{labels.quantity}</Label>
                  <Input
                    id="backdated-quantity"
                    name="quantity"
                    required
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="100"
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <span className="text-muted-foreground text-[12px]">{labels.legs}</span>
                <p className="font-mono text-[12px] uppercase">
                  {source.legs.map(legSummary).join(" · ")}
                </p>
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="backdated-entry">{labels.entry}</Label>
                <Input
                  id="backdated-entry"
                  name="entrySession"
                  type="date"
                  required
                  min={bounds.first}
                  max={bounds.last}
                  value={entry}
                  onChange={(event) => {
                    setEntry(event.target.value);
                  }}
                  className="font-mono tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="backdated-exit">{labels.exit}</Label>
                <Input
                  id="backdated-exit"
                  name="exitSession"
                  type="date"
                  min={entry || bounds.first}
                  max={bounds.last}
                  aria-describedby="backdated-exit-hint"
                  className="font-mono tabular-nums"
                />
                <p id="backdated-exit-hint" className="text-muted-foreground text-[11px]">
                  {labels.exitHint}
                </p>
              </div>
              <p className="text-muted-foreground text-[11px] sm:col-span-2">
                {labels.range(formatSessionDate(bounds.first), formatSessionDate(bounds.last))}
              </p>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="backdated-target">{t.portfolios.simulate.target}</Label>
              <Select
                items={[
                  ...paperPortfolios.map((option) => ({ value: option.id, label: option.name })),
                  { value: NEW_TARGET, label: t.portfolios.simulate.newTarget },
                ]}
                value={target}
                onValueChange={(next) => {
                  if (typeof next === "string") setTarget(next);
                }}
              >
                <SelectTrigger id="backdated-target" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {paperPortfolios.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_TARGET}>{t.portfolios.simulate.newTarget}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {target === NEW_TARGET && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="backdated-name">{t.portfolios.name}</Label>
                  <Input
                    id="backdated-name"
                    name="name"
                    required
                    maxLength={PORTFOLIO_NAME_MAX_LENGTH}
                    autoComplete="off"
                    placeholder={t.portfolios.namePlaceholder}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="backdated-starting-cash">{t.portfolios.startingCash}</Label>
                  <Input
                    id="backdated-starting-cash"
                    name="startingCash"
                    required
                    inputMode="decimal"
                    placeholder="100.000,00"
                    className="font-mono tabular-nums"
                  />
                </div>
              </div>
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
        )}
      </DialogContent>
    </Dialog>
  );
}
