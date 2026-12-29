"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition, type SyntheticEvent } from "react";
import { tickerSchema, type Ticker } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

import { planViews, type PlanView } from "../view";
import { t } from "../strings";

// The plan's one question (ticket #379): "O que você espera de TICKER nas próximas semanas?",
// answered sobe / cai / fica de lado / não sei, straight to the plan screen. Without a ticker
// (`/planos/novo` opened bare) it asks for the asset too.
export function PlanViewQuestion({
  ticker,
  initialTicker = "",
  initialView = null,
}: {
  ticker?: Ticker;
  initialTicker?: string;
  initialView?: PlanView | null;
}) {
  const router = useRouter();
  const tickerId = useId();
  const errorId = useId();
  const [typed, setTyped] = useState(initialTicker.toUpperCase());
  const [invalid, setInvalid] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [view, setView] = useState<PlanView | null>(initialView);

  function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (!view) return;
    const chosen = tickerSchema.safeParse(ticker ?? typed.trim().toUpperCase());
    if (!chosen.success) {
      setInvalid(true);
      return;
    }
    startTransition(() => {
      router.push(`/planos/novo?ticker=${chosen.data}&view=${view}`);
    });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
      {ticker === undefined && (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={tickerId}>{t.view.tickerLabel}</Label>
          <Input
            id={tickerId}
            className="w-36 font-mono uppercase placeholder:normal-case"
            placeholder={t.view.tickerPlaceholder}
            autoComplete="off"
            value={typed}
            aria-invalid={invalid}
            aria-describedby={invalid ? errorId : undefined}
            onChange={(event) => {
              setTyped(event.target.value.toUpperCase());
              setInvalid(false);
            }}
          />
          {invalid && (
            <p id={errorId} className="text-destructive text-xs">
              {t.view.invalidTicker}
            </p>
          )}
        </div>
      )}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] font-medium">
          {ticker === undefined ? t.view.openQuestion : t.view.question.replace("{ticker}", ticker)}
        </legend>
        <RadioGroup
          value={view}
          onValueChange={(value) => {
            const next = planViews.find((candidate) => candidate === value);
            if (next) setView(next);
          }}
          className="grid grid-cols-2 gap-2"
        >
          {planViews.map((option) => (
            <label key={option} className="flex items-center gap-2 text-sm">
              <RadioGroupItem value={option} />
              {t.view.options[option]}
            </label>
          ))}
        </RadioGroup>
      </fieldset>
      <Button
        type="submit"
        variant={ticker === undefined ? "default" : "outline"}
        size="sm"
        className="self-start"
        disabled={view === null || isPending}
      >
        {t.view.submit}
      </Button>
    </form>
  );
}
