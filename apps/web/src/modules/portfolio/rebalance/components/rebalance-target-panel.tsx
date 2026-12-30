"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";
import { Decimal } from "decimal.js";
import { decimalStringSchema, type StoredRebalanceProposal } from "@fetha/contracts";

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
import { formatPercentColumn } from "@/lib/format/percent";
import { formatSessionDate } from "@/lib/format/date-time";

import {
  previewRebalanceAction,
  removeRebalanceTargetAction,
  saveRebalanceTargetAction,
  type SaveTargetResult,
} from "../actions";
import { t } from "../strings";
import { formWeightMillionths, type TargetForm } from "../target-form";
import { ProposalDetails } from "./proposal-details";

const labels = t.target;
const WEIGHT_UNIT = 1_000_000;

const EMPTY_FORM: TargetForm = {
  assets: [{ ticker: "", percent: "" }],
  cashPercent: "0",
  calendar: "quarterly",
  bandPercent: "",
  minimumTrade: "",
  mode: "sell_and_buy",
  lots: "round_lot_and_fractional",
};

function ChoiceSelect<V extends string>({
  id,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: V;
  options: Record<V, string>;
  disabled: boolean;
  onChange: (value: V) => void;
}) {
  const entries = Object.entries(options) as [V, string][];
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Select
        items={entries.map(([optionValue, optionLabel]) => ({
          value: optionValue,
          label: optionLabel,
        }))}
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          const match = entries.find(([optionValue]) => optionValue === next);
          if (match) onChange(match[0]);
        }}
      >
        <SelectTrigger id={id} aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {entries.map(([optionValue, optionLabel]) => (
            <SelectItem key={optionValue} value={optionValue}>
              {optionLabel}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function saveErrorText(result: Extract<SaveTargetResult, { status: "error" }>): string {
  return result.error === "unknown_ticker"
    ? labels.errors.unknown_ticker(result.ticker)
    : labels.errors[result.error];
}

// docs/adr/0093 "The Carteira's target editor and history": the selected portfolio's target and
// policy, with a sum that must read 100%, and "Calcular agora", a preview never stored.
export function RebalanceTargetPanel({
  portfolioId,
  initial,
  readOnly,
}: {
  portfolioId: string;
  initial: TargetForm | null;
  readOnly: boolean;
}) {
  const router = useRouter();
  const [form, setForm] = useState<TargetForm>(initial ?? EMPTY_FORM);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [contribution, setContribution] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<{
    session: string;
    proposal: StoredRebalanceProposal;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const sum = formWeightMillionths(form);
  const sumIsWhole = sum === WEIGHT_UNIT;

  function setAsset(index: number, patch: Partial<TargetForm["assets"][number]>) {
    setForm((previous) => ({
      ...previous,
      assets: previous.assets.map((asset, assetIndex) =>
        assetIndex === index ? { ...asset, ...patch } : asset,
      ),
    }));
  }

  function save() {
    setPending(true);
    setMessage(null);
    startTransition(() => {
      saveRebalanceTargetAction({ portfolioId, form })
        .then((result) => {
          setPending(false);
          if (result.status === "ok") {
            setMessage({ tone: "ok", text: labels.saved });
            router.refresh();
          } else {
            setMessage({ tone: "error", text: saveErrorText(result) });
          }
        })
        .catch(() => {
          setPending(false);
          setMessage({ tone: "error", text: labels.errors.unavailable });
        });
    });
  }

  function remove() {
    setPending(true);
    setMessage(null);
    startTransition(() => {
      removeRebalanceTargetAction(portfolioId)
        .then((result) => {
          setPending(false);
          if (result.status === "ok") {
            setForm(EMPTY_FORM);
            setPreview(null);
            setMessage({ tone: "ok", text: labels.removed });
            router.refresh();
          } else {
            setMessage({ tone: "error", text: labels.errors.not_found });
          }
        })
        .catch(() => {
          setPending(false);
          setMessage({ tone: "error", text: labels.errors.unavailable });
        });
    });
  }

  function calculate() {
    setPreviewing(true);
    setPreviewError(null);
    startTransition(() => {
      previewRebalanceAction({ portfolioId, contribution })
        .then((result) => {
          setPreviewing(false);
          if (result.status === "ok") {
            setPreview({ session: result.session, proposal: result.proposal });
          } else {
            setPreview(null);
            setPreviewError(t.preview.errors[result.error]);
          }
        })
        .catch(() => {
          setPreviewing(false);
          setPreviewError(t.preview.errors.unavailable);
        });
    });
  }

  return (
    <section
      aria-labelledby="rebalance-target-title"
      className="border-border bg-card flex flex-col gap-4 rounded-[var(--radius)] border p-4"
    >
      <div>
        <h2 id="rebalance-target-title" className="text-[13px] font-medium">
          {labels.title}
        </h2>
        <p className="text-muted-foreground text-xs">{labels.description}</p>
        {readOnly && <p className="text-muted-foreground mt-1 text-xs">{labels.archived}</p>}
      </div>

      {readOnly && !initial ? (
        <p className="text-muted-foreground text-[13px]">{labels.empty}</p>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <fieldset disabled={readOnly || pending} className="flex flex-col gap-2">
            <div className="text-muted-foreground grid grid-cols-[minmax(0,1fr)_7rem_auto] gap-2 text-[11px] uppercase">
              <span>{labels.ticker}</span>
              <span>{labels.weight}</span>
              <span className="sr-only">{labels.removeRow("")}</span>
            </div>
            {form.assets.map((asset, index) => (
              <div
                key={index}
                className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-2"
              >
                <Input
                  aria-label={`${labels.ticker} ${String(index + 1)}`}
                  className="font-mono uppercase"
                  maxLength={12}
                  autoComplete="off"
                  value={asset.ticker}
                  onChange={(event) => {
                    setAsset(index, { ticker: event.target.value.toUpperCase() });
                  }}
                />
                <Input
                  aria-label={`${labels.weight} ${asset.ticker || String(index + 1)}`}
                  inputMode="decimal"
                  className="text-right font-mono tabular-nums"
                  value={asset.percent}
                  onChange={(event) => {
                    setAsset(index, { percent: event.target.value });
                  }}
                />
                {!readOnly && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={labels.removeRow(asset.ticker)}
                    disabled={form.assets.length === 1}
                    onClick={() => {
                      setForm((previous) => ({
                        ...previous,
                        assets: previous.assets.filter((_, assetIndex) => assetIndex !== index),
                      }));
                    }}
                  >
                    ×
                  </Button>
                )}
              </div>
            ))}
            {!readOnly && form.assets.length < 50 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => {
                  setForm((previous) => ({
                    ...previous,
                    assets: [...previous.assets, { ticker: "", percent: "" }],
                  }));
                }}
              >
                {labels.addRow}
              </Button>
            )}
            <div className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-center gap-2">
              <Label htmlFor="rebalance-cash">{labels.cash}</Label>
              <Input
                id="rebalance-cash"
                inputMode="decimal"
                className="text-right font-mono tabular-nums"
                value={form.cashPercent}
                onChange={(event) => {
                  setForm((previous) => ({ ...previous, cashPercent: event.target.value }));
                }}
              />
            </div>
            <p
              className="font-mono text-[12px] tabular-nums"
              aria-live="polite"
              style={{ color: sumIsWhole ? "var(--muted)" : "var(--warning)" }}
            >
              {labels.sum(
                sum === null
                  ? "—"
                  : formatPercentColumn(
                      decimalStringSchema.parse(new Decimal(sum).dividedBy(WEIGHT_UNIT).toString()),
                    ),
              )}
              {!sumIsWhole && ` · ${labels.sumMustBe100}`}
            </p>
          </fieldset>

          <fieldset
            disabled={readOnly || pending}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            <legend className="sr-only">{labels.policySummary}</legend>
            <div className="flex flex-col gap-1">
              <ChoiceSelect
                id="rebalance-calendar"
                label={labels.calendar}
                value={form.calendar}
                options={labels.calendars}
                disabled={readOnly || pending}
                onChange={(calendar) => {
                  setForm((previous) => ({ ...previous, calendar }));
                }}
              />
              <span className="text-muted-foreground text-[11px]">{labels.calendarHint}</span>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="rebalance-band">{labels.band}</Label>
              <Input
                id="rebalance-band"
                inputMode="decimal"
                className="font-mono tabular-nums"
                value={form.bandPercent}
                onChange={(event) => {
                  setForm((previous) => ({ ...previous, bandPercent: event.target.value }));
                }}
              />
              <span className="text-muted-foreground text-[11px]">{labels.bandHint}</span>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="rebalance-minimum">{labels.minimumTrade}</Label>
              <Input
                id="rebalance-minimum"
                inputMode="decimal"
                placeholder="0,00"
                className="font-mono tabular-nums"
                value={form.minimumTrade}
                onChange={(event) => {
                  setForm((previous) => ({ ...previous, minimumTrade: event.target.value }));
                }}
              />
            </div>
            <ChoiceSelect
              id="rebalance-mode"
              label={labels.mode}
              value={form.mode}
              options={labels.modes}
              disabled={readOnly || pending}
              onChange={(mode) => {
                setForm((previous) => ({ ...previous, mode }));
              }}
            />
            <ChoiceSelect
              id="rebalance-lots"
              label={labels.lots}
              value={form.lots}
              options={labels.lotRules}
              disabled={readOnly || pending}
              onChange={(lots) => {
                setForm((previous) => ({ ...previous, lots }));
              }}
            />
          </fieldset>

          {message && (
            <p
              role={message.tone === "error" ? "alert" : "status"}
              className="text-[12px]"
              style={{ color: message.tone === "error" ? "var(--danger)" : "var(--muted)" }}
            >
              {message.text}
            </p>
          )}

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" disabled={pending || !sumIsWhole}>
                {pending ? labels.saving : labels.save}
              </Button>
              {initial && (
                <Button type="button" variant="ghost" disabled={pending} onClick={remove}>
                  {labels.remove}
                </Button>
              )}
            </div>
          )}
        </form>
      )}

      {initial && (
        <div className="border-line-soft flex flex-col gap-3 border-t pt-3">
          <h3 className="text-[13px] font-medium">{t.preview.title}</h3>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              calculate();
            }}
          >
            <div className="flex flex-col gap-1">
              <Label htmlFor="rebalance-contribution">{t.preview.contribution}</Label>
              <Input
                id="rebalance-contribution"
                inputMode="decimal"
                placeholder="0,00"
                className="w-40 font-mono tabular-nums"
                value={contribution}
                onChange={(event) => {
                  setContribution(event.target.value);
                }}
              />
            </div>
            <Button type="submit" variant="outline" disabled={previewing}>
              {previewing ? t.preview.calculating : t.preview.submit}
            </Button>
          </form>
          <p className="text-muted-foreground text-[11px]">{t.preview.hint}</p>
          {previewError && (
            <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
              {previewError}
            </p>
          )}
          {preview && (
            <div className="flex flex-col gap-2">
              <p className="text-muted-foreground font-mono text-[11px] tabular-nums">
                {t.inbox.session(formatSessionDate(preview.session))}
              </p>
              <ProposalDetails proposal={preview.proposal} taxWarning={null} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
