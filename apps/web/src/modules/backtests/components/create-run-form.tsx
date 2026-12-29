"use client";

import Link from "next/link";
import { startTransition, useState } from "react";
import type { Ticker } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ErrorNotice } from "@/components/error-notice";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { parseCentavosInput } from "@/lib/format/parse-money";

import { createBacktestRunAction } from "../actions";
import { createRunErrorMessage, createRunFieldsMessage } from "../create-run-errors";
import {
  costModelPresetIds,
  DEFAULT_WALK_FORWARD_WINDOW,
  walkForwardWindowOptions,
  type CostModelPresetId,
  type WalkForwardWindowOption,
} from "../default-config";
import { IN_PROGRESS_RUNS_HREF, t } from "../strings";

const field = "flex min-w-0 flex-col gap-1.5";

export function CreateRunForm({
  strategyId,
  strategyVersionId,
  watchlistTickers,
}: {
  strategyId: string;
  strategyVersionId: string;
  watchlistTickers: Ticker[];
}) {
  const [universe, setUniverse] = useState<Ticker[]>(watchlistTickers.slice(0, 1));
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [capital, setCapital] = useState("10.000,00");
  const [limits, setLimits] = useState<"enforce" | "warn">("warn");
  const [costModel, setCostModel] = useState<CostModelPresetId>("b3_default");
  const [windowSessions, setWindowSessions] = useState<WalkForwardWindowOption>(
    DEFAULT_WALK_FORWARD_WINDOW,
  );
  const [error, setError] = useState<string | null>(null);
  const [tooManyActive, setTooManyActive] = useState(false);
  const [pending, setPending] = useState(false);

  function toggleTicker(ticker: Ticker): void {
    setUniverse((current) =>
      current.includes(ticker)
        ? current.filter((candidate) => candidate !== ticker)
        : [...current, ticker],
    );
  }

  function submit(): void {
    setError(null);
    setTooManyActive(false);
    const capitalCentavos = parseCentavosInput(capital);
    const fieldsMessage = createRunFieldsMessage({
      universeSize: universe.length,
      from,
      to,
      capitalCentavos,
    });
    if (fieldsMessage !== null || capitalCentavos === null) {
      setError(fieldsMessage ?? t.create.invalidCapital);
      return;
    }
    setPending(true);
    startTransition(async () => {
      try {
        // createBacktestRunAction only ever returns on the error path: a
        // successful create redirects, which surfaces here as a thrown
        // NEXT_REDIRECT rather than a resolved value (see the catch below).
        const result = await createBacktestRunAction({
          strategyId,
          strategyVersionId,
          universe,
          from,
          to,
          initialCapital: capitalCentavos,
          limits,
          costModel,
          walkForwardWindowSessions: windowSessions,
        });
        setError(createRunErrorMessage(result.error));
        setTooManyActive(result.error === "too_many_active");
        setPending(false);
      } catch (submitError) {
        if (submitError instanceof Error && submitError.message.includes("NEXT_REDIRECT")) {
          throw submitError;
        }
        setError(t.create.unreachable);
        setPending(false);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(14rem,100%),1fr))] items-start gap-4">
        <div
          role="group"
          aria-labelledby="backtest-universe"
          aria-describedby="backtest-universe-hint"
          className={field}
        >
          <Label id="backtest-universe">{t.create.universe}</Label>
          <div className="flex flex-col gap-1">
            {watchlistTickers.map((ticker) => (
              <label key={ticker} className="flex items-center gap-2 font-mono text-sm">
                <Checkbox
                  checked={universe.includes(ticker)}
                  onCheckedChange={() => {
                    toggleTicker(ticker);
                  }}
                />
                {ticker}
              </label>
            ))}
          </div>
          <p id="backtest-universe-hint" className="text-muted-foreground text-xs">
            {t.create.universeHint}
          </p>
        </div>

        <div className={field}>
          <Label htmlFor="backtest-from">{t.create.from}</Label>
          <Input
            id="backtest-from"
            type="date"
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
            }}
          />
        </div>
        <div className={field}>
          <Label htmlFor="backtest-to">{t.create.to}</Label>
          <Input
            id="backtest-to"
            type="date"
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
            }}
          />
        </div>

        <div className={field}>
          <Label htmlFor="backtest-capital">{t.create.capital}</Label>
          <Input
            id="backtest-capital"
            inputMode="decimal"
            value={capital}
            onChange={(event) => {
              setCapital(event.target.value);
            }}
          />
        </div>

        <div className={field}>
          <Label htmlFor="backtest-cost-model">{t.create.costModel}</Label>
          <Select
            items={costModelPresetIds.map((presetId) => ({
              value: presetId,
              label: t.create.costModelPresets[presetId],
            }))}
            value={costModel}
            onValueChange={(next) => {
              if (next && (costModelPresetIds as string[]).includes(next)) {
                setCostModel(next);
              }
            }}
          >
            <SelectTrigger id="backtest-cost-model" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {costModelPresetIds.map((presetId) => (
                <SelectItem key={presetId} value={presetId}>
                  {t.create.costModelPresets[presetId]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className={field}>
          <Label htmlFor="backtest-limits">{t.create.limits}</Label>
          <Select
            items={[
              { value: "warn", label: t.create.limitsWarn },
              { value: "enforce", label: t.create.limitsEnforce },
            ]}
            value={limits}
            onValueChange={(next) => {
              if (next === "enforce" || next === "warn") {
                setLimits(next);
              }
            }}
          >
            <SelectTrigger id="backtest-limits" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="warn">{t.create.limitsWarn}</SelectItem>
              <SelectItem value="enforce">{t.create.limitsEnforce}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className={field}>
          <Label htmlFor="backtest-walk-forward">{t.create.walkForward}</Label>
          <Select
            items={walkForwardWindowOptions.map((option) => ({
              value: String(option),
              label: t.create.walkForwardOptions[option],
            }))}
            value={String(windowSessions)}
            onValueChange={(next) => {
              const option = walkForwardWindowOptions.find((value) => String(value) === next);
              if (option !== undefined) {
                setWindowSessions(option);
              }
            }}
          >
            <SelectTrigger
              id="backtest-walk-forward"
              aria-describedby="backtest-walk-forward-hint"
              className="w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {walkForwardWindowOptions.map((option) => (
                <SelectItem key={option} value={String(option)}>
                  {t.create.walkForwardOptions[option]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id="backtest-walk-forward-hint" className="text-muted-foreground text-xs">
            {t.create.walkForwardHint}
          </p>
        </div>
      </div>

      {error ? (
        <ErrorNotice>
          {error}
          {tooManyActive ? (
            <>
              {" "}
              <Link href={IN_PROGRESS_RUNS_HREF}>{t.inProgress.link}</Link>
            </>
          ) : null}
        </ErrorNotice>
      ) : null}

      <Button onClick={submit} disabled={pending} className="self-start">
        {t.create.submit}
      </Button>
    </div>
  );
}
