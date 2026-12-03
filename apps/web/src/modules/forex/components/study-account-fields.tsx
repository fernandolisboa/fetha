"use client";

import { forexAccountCurrencies } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatDateTime } from "@/lib/format/date-time";

import { formatPips } from "../format";
import { forexPairLabel, type ForexPair, type ForexSource } from "../forex-types";
import type { SpreadHint } from "../spread-hint";
import type { StudyAccountFormErrors, StudyAccountFormValues } from "../study-account-form";
import { t } from "../strings";

const dialog = t.study.dialog;
const NUMBER_INPUT = "font-mono tabular-nums";

export type SpreadHints = Partial<Record<ForexPair, SpreadHint>>;

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (message === undefined) return null;
  return (
    <p id={id} className="text-destructive text-xs">
      {message}
    </p>
  );
}

function TextField({
  id,
  label,
  value,
  error,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error: string | undefined;
  placeholder?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        className={NUMBER_INPUT}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

function HintLine({ hint, onUse }: { hint: SpreadHint; onUse: () => void }) {
  return (
    <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-xs">
      <span className="font-mono tabular-nums">
        {dialog.oandaHint(formatPips(hint.pips), formatDateTime(new Date(hint.asOf)))}
      </span>
      <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={onUse}>
        {dialog.useHint}
      </Button>
    </p>
  );
}

// The dialog's fields, apart from the dialog so their validation messages render and test alone.
export function StudyAccountFields({
  values,
  errors,
  pairs,
  source,
  hints,
  currencyChanged,
  onChange,
}: {
  values: StudyAccountFormValues;
  errors: StudyAccountFormErrors;
  pairs: readonly ForexPair[];
  source: ForexSource | null;
  hints: SpreadHints;
  currencyChanged: boolean;
  onChange: (next: StudyAccountFormValues) => void;
}) {
  const set = (patch: Partial<StudyAccountFormValues>) => {
    onChange({ ...values, ...patch });
  };
  const setPairSpread = (pair: ForexPair, value: string) => {
    onChange({ ...values, pairSpreads: { ...values.pairSpreads, [pair]: value } });
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="forex-study-currency">{dialog.currency}</Label>
          <Select
            items={forexAccountCurrencies.map((value) => ({ value, label: value }))}
            value={values.currency}
            onValueChange={(next) => {
              const currency = forexAccountCurrencies.find((value) => value === next);
              if (currency !== undefined) set({ currency, capital: "" });
            }}
          >
            <SelectTrigger id="forex-study-currency" className="w-full font-mono">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {forexAccountCurrencies.map((value) => (
                <SelectItem key={value} value={value} className="font-mono">
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {currencyChanged ? (
            <p className="text-muted-foreground text-xs">{dialog.currencyChange}</p>
          ) : null}
        </div>
        <TextField
          id="forex-study-capital"
          label={dialog.capital}
          value={values.capital}
          error={errors.capital}
          onChange={(capital) => {
            set({ capital });
          }}
        />
        <TextField
          id="forex-study-risk"
          label={dialog.risk}
          value={values.risk}
          error={errors.risk}
          placeholder="2"
          onChange={(risk) => {
            set({ risk });
          }}
        />
        <TextField
          id="forex-study-leverage"
          label={dialog.leverage}
          value={values.leverage}
          error={errors.leverage}
          onChange={(leverage) => {
            set({ leverage });
          }}
        />
        <TextField
          id="forex-study-slippage"
          label={dialog.slippage}
          value={values.slippage}
          error={errors.slippage}
          placeholder="0,5"
          onChange={(slippage) => {
            set({ slippage });
          }}
        />
        <div className="flex flex-col gap-1">
          <TextField
            id="forex-study-spread"
            label={dialog.spread}
            value={values.spread}
            error={errors.spread}
            onChange={(spread) => {
              set({ spread });
            }}
          />
          {source !== "oanda" ? (
            <p className="text-muted-foreground text-xs">{dialog.spreadHelp}</p>
          ) : null}
        </div>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] font-medium">{dialog.pairSpreads}</legend>
        <div className="grid gap-x-3 gap-y-2 sm:grid-cols-2">
          {pairs.map((pair) => {
            const hint = hints[pair];
            const id = `forex-study-spread-${pair}`;
            return (
              <div key={pair} className="flex flex-col gap-1">
                <TextField
                  id={id}
                  label={forexPairLabel(pair)}
                  value={values.pairSpreads[pair] ?? ""}
                  error={errors[`pair:${pair}`]}
                  placeholder={dialog.pairDefault}
                  onChange={(value) => {
                    setPairSpread(pair, value);
                  }}
                />
                {hint ? (
                  <HintLine
                    hint={hint}
                    onUse={() => {
                      setPairSpread(pair, hint.pips.replace(".", ","));
                    }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}
