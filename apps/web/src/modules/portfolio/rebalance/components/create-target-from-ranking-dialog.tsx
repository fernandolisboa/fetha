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

import { PORTFOLIO_NAME_MAX_LENGTH } from "../../portfolio-name";
import { portfolioTargetHref } from "../../tab-links";
import { createTargetFromRankingAction, type CreateTargetFromRankingResult } from "../actions";
import { t } from "../strings";

const labels = t.fromRanking;
const NEW_PAPER = "__new__";
const DEFAULT_COUNT = 20;

export interface RankingPortfolioOption {
  id: string;
  name: string;
}

function errorText(result: Extract<CreateTargetFromRankingResult, { status: "error" }>): string {
  return result.error === "unknown_ticker"
    ? labels.errors.unknown_ticker(result.ticker)
    : labels.errors[result.error];
}

// "Criar carteira-alvo" on the Magic Formula ranking (docs/adr/0093, #409): equal weights over
// the top N tickers shown, on a portfolio the user picks or a new paper one.
export function CreateTargetFromRankingDialog({
  tickers,
  portfolios,
}: {
  tickers: string[];
  portfolios: RankingPortfolioOption[];
}) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(String(Math.min(DEFAULT_COUNT, tickers.length)));
  const [destination, setDestination] = useState(NEW_PAPER);
  const [name, setName] = useState(labels.defaultName);
  const [startingCash, setStartingCash] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const parsedCount = Number(count);
  const shown = Number.isInteger(parsedCount) && parsedCount > 0 ? parsedCount : DEFAULT_COUNT;

  function submit() {
    setPending(true);
    setError(null);
    startTransition(() => {
      createTargetFromRankingAction({
        tickers,
        count,
        destination:
          destination === NEW_PAPER
            ? { kind: "new", name, startingCash }
            : { kind: "existing", portfolioId: destination },
      })
        .then((result) => {
          setPending(false);
          if (result.status === "ok") setCreated(result.portfolioId);
          else setError(errorText(result));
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
          setCreated(null);
        }
      }}
    >
      <DialogTrigger render={<Button type="button" variant="outline" size="sm" />}>
        {labels.button}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{labels.title}</DialogTitle>
          <DialogDescription>
            {labels.description(Math.min(shown, tickers.length))}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="flex flex-col gap-3">
            <p role="status" className="text-[13px]">
              {labels.created}
            </p>
            <Link
              href={portfolioTargetHref(created)}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {labels.view}
            </Link>
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="flex flex-col gap-1">
              <Label htmlFor="ranking-target-count">{labels.count}</Label>
              <Input
                id="ranking-target-count"
                type="number"
                min={1}
                max={tickers.length}
                step={1}
                required
                className="w-28 font-mono tabular-nums"
                value={count}
                onChange={(event) => {
                  setCount(event.target.value);
                }}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="ranking-target-destination">{labels.destination}</Label>
              <Select
                items={[
                  ...portfolios.map((option) => ({ value: option.id, label: option.name })),
                  { value: NEW_PAPER, label: labels.newPaper },
                ]}
                value={destination}
                onValueChange={(next) => {
                  if (typeof next === "string") setDestination(next);
                }}
              >
                <SelectTrigger
                  id="ranking-target-destination"
                  aria-label={labels.destination}
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {portfolios.map((option) => (
                    <SelectItem key={option.id} value={option.id}>
                      {option.name}
                    </SelectItem>
                  ))}
                  <SelectItem value={NEW_PAPER}>{labels.newPaper}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {destination === NEW_PAPER ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="ranking-target-name">{labels.name}</Label>
                  <Input
                    id="ranking-target-name"
                    required
                    maxLength={PORTFOLIO_NAME_MAX_LENGTH}
                    autoComplete="off"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                    }}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="ranking-target-cash">{labels.startingCash}</Label>
                  <Input
                    id="ranking-target-cash"
                    required
                    inputMode="decimal"
                    placeholder="100.000,00"
                    className="font-mono tabular-nums"
                    value={startingCash}
                    onChange={(event) => {
                      setStartingCash(event.target.value);
                    }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground text-xs">{labels.replaces}</p>
            )}
            {error && (
              <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? labels.submitting : labels.submit}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
