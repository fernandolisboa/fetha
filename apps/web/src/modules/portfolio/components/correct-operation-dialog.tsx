"use client";

import { Decimal } from "decimal.js";
import { startTransition, useEffect, useRef, useState, type Ref } from "react";
import { useRouter } from "next/navigation";
import type { DecimalString, SessionDate, Ticker } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { formatSignedBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatQuantity } from "@/lib/format/quantity";

import {
  correctOperationAction,
  previewCorrectionAction,
  type CorrectionError,
  type CorrectionFill,
  type CorrectionPreview,
} from "../correction-actions";
import type { FillSide, FillSource, OperationStatus } from "../schema";
import { t } from "../strings";

import { RetroactiveMarker } from "./retroactive-marker";

const labels = t.correction;
const fillLabels = t.dashboard.fills;

export interface CorrectableFill {
  id: string;
  side: FillSide;
  ticker: Ticker;
  session: SessionDate;
  quantity: number;
  price: DecimalString;
  costsCentavos: number;
  source: FillSource;
}

export interface FillDraft {
  quantity: string;
  price: string;
  costs: string;
  remove: boolean;
}

export interface SentEdit {
  fillId: string;
  quantity?: string;
  price?: string;
  costs?: string;
  remove?: true;
}

export function initialDraft({ quantity, price, costsCentavos }: CorrectableFill): FillDraft {
  return {
    quantity: formatQuantity(quantity),
    // Every stored decimal is shown, so a field left alone never changes the price.
    price: exactPrice(price),
    costs: costsText(costsCentavos),
    remove: false,
  };
}

export function sentEdits(
  fills: readonly CorrectableFill[],
  drafts: Readonly<Record<string, FillDraft>>,
): SentEdit[] {
  return fills.flatMap((fill) => {
    const draft = drafts[fill.id];
    if (!draft || fill.source === "settlement") return [];
    if (draft.remove) return [{ fillId: fill.id, remove: true as const }];
    if (fill.source === "paper_backdated") return [];
    const initial = initialDraft(fill);
    const changed = (["quantity", "price", "costs"] as const).filter(
      (field) => draft[field].trim() !== initial[field],
    );
    if (changed.length === 0) return [];
    return [
      { fillId: fill.id, ...Object.fromEntries(changed.map((field) => [field, draft[field]])) },
    ];
  });
}

export function confirmLabel(status: OperationStatus, edits: number): string {
  if (status === "open") return labels.confirmCorrect;
  return edits > 0 ? labels.confirmReopenAndCorrect : labels.confirmReopen;
}

function errorLabel(error: CorrectionError): string {
  switch (error) {
    case "conflict":
    case "no_changes":
    case "roll_source_open":
    case "empty":
      return labels.errors[error];
    case "invalid_input":
    case "invalid_quantity":
    case "not_found":
    case "rate_limited":
    case "unknown_series":
    case "mixed_underlyings":
    case "mixed_expiries":
      return t.dashboard.errors[error];
  }
}

function FillLine({ side, ticker, session, quantity, price }: CorrectionFill) {
  return (
    <span>
      <span style={{ color: side === "buy" ? "var(--up)" : "var(--down)" }}>
        {side === "buy" ? fillLabels.buy : fillLabels.sell}
      </span>{" "}
      <span className="font-mono tabular-nums">{formatQuantity(quantity)}</span>{" "}
      <span className="font-mono uppercase">{ticker}</span>{" "}
      <span className="font-mono tabular-nums">
        × {formatDecimal(price)} · {formatSessionDate(session)}
      </span>
    </span>
  );
}

export function CorrectionFillsList({
  fills,
  drafts,
  onChange,
}: {
  fills: readonly CorrectableFill[];
  drafts: Readonly<Record<string, FillDraft>>;
  onChange: (id: string, patch: Partial<FillDraft>) => void;
}) {
  return (
    <ul className="divide-line-soft flex flex-col divide-y">
      {fills.map((fill, index) => {
        const draft = drafts[fill.id] ?? initialDraft(fill);
        const date = formatSessionDate(fill.session);
        const name = (field: string) => labels.fillLabel(field, fill.ticker, date, index + 1);
        const locked = draft.remove || fill.source === "paper_backdated";
        return (
          <li key={fill.id} className="flex flex-col gap-2 py-3">
            <p className="text-[13px]">
              <span style={{ color: fill.side === "buy" ? "var(--up)" : "var(--down)" }}>
                {fill.side === "buy" ? fillLabels.buy : fillLabels.sell}
              </span>{" "}
              <span className="font-mono uppercase">{fill.ticker}</span>{" "}
              <span className="font-mono tabular-nums">{date}</span>{" "}
              <span className="text-muted-foreground text-[12px]">
                {fill.source === "paper_backdated" ? (
                  <RetroactiveMarker />
                ) : (
                  fillLabels.sources[fill.source]
                )}
              </span>
            </p>
            {fill.source === "settlement" ? (
              <p className="text-muted-foreground text-[12px]">
                <span className="font-mono tabular-nums">
                  {formatQuantity(fill.quantity)} × {formatDecimal(fill.price)}
                </span>{" "}
                · {labels.willBeUndone}
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {(
                    [
                      ["quantity", fillLabels.quantity, "numeric"],
                      ["price", fillLabels.price, "decimal"],
                      ["costs", t.dashboard.recordDialog.costs, "decimal"],
                    ] as const
                  ).map(([field, label, inputMode]) => (
                    <div key={field} className="flex flex-col gap-1">
                      <Label htmlFor={`correct-${fill.id}-${field}`}>{label}</Label>
                      <Input
                        id={`correct-${fill.id}-${field}`}
                        aria-label={name(label)}
                        value={draft[field]}
                        inputMode={inputMode}
                        disabled={locked}
                        className="font-mono tabular-nums"
                        onChange={(event) => {
                          onChange(fill.id, { [field]: event.target.value });
                        }}
                      />
                    </div>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-[12px]">
                  <Checkbox
                    aria-label={name(labels.takeOut)}
                    checked={draft.remove}
                    onCheckedChange={(checked) => {
                      onChange(fill.id, { remove: checked });
                    }}
                  />
                  {labels.takeOut}
                </label>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function statusName(status: OperationStatus, pendingSettlement = false): string {
  return pendingSettlement
    ? t.dashboard.operations.pendingSettlement
    : t.dashboard.operations.statuses[status];
}

function resultFigure(result: CorrectionPreview["before"]["result"]): string {
  return result?.kind === "realized" ? formatSignedBRL(result.value) : "—";
}

function Change({
  label,
  before,
  after,
  words,
}: {
  label: string;
  before?: string;
  after: string;
  words?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 py-1">
      <dt className="text-muted-foreground text-[12px]">{label}</dt>
      <dd className={words ? "text-[13px]" : "font-mono text-[13px] tabular-nums"}>
        {before === undefined || before === after ? after : `${before} → ${after}`}
      </dd>
    </div>
  );
}

function Note({ children, fills }: { children: string; fills?: readonly CorrectionFill[] }) {
  return (
    <li className="flex flex-col gap-1">
      <span>{children}</span>
      {fills?.map((fill) => (
        <FillLine key={fill.id} {...fill} />
      ))}
    </li>
  );
}

function exactPrice(price: DecimalString): string {
  return formatDecimal(price, Math.max(2, new Decimal(price).decimalPlaces()));
}

function costsText(costsCentavos: number): string {
  return formatDecimal(new Decimal(costsCentavos).dividedBy(100).toFixed(2) as DecimalString);
}

function EditedFill({ before, after }: CorrectionPreview["editedFills"][number]) {
  const changes = [
    [fillLabels.quantity, formatQuantity(before.quantity), formatQuantity(after.quantity)],
    [fillLabels.price, exactPrice(before.price), exactPrice(after.price)],
    [
      t.dashboard.recordDialog.costs,
      costsText(before.costsCentavos),
      costsText(after.costsCentavos),
    ],
  ].filter(([, old, corrected]) => old !== corrected);
  return (
    <li>
      <span style={{ color: before.side === "buy" ? "var(--up)" : "var(--down)" }}>
        {before.side === "buy" ? fillLabels.buy : fillLabels.sell}
      </span>{" "}
      <span className="font-mono uppercase">{before.ticker}</span>{" "}
      <span className="font-mono tabular-nums">{formatSessionDate(before.session)}</span>
      {changes.map(([label, old, corrected]) => (
        <span key={label}>
          {" · "}
          {label}{" "}
          <span className="font-mono whitespace-nowrap tabular-nums">
            {old} → {corrected}
          </span>
        </span>
      ))}
    </li>
  );
}

export function CorrectionSummary({
  preview,
  headingRef,
}: {
  preview: CorrectionPreview;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const { before, after, editedFills, undoneSettlementFills, takenOutFills } = preview;
  return (
    <div className="flex flex-col gap-3">
      <h3
        ref={headingRef}
        tabIndex={-1}
        className="text-muted-foreground focus-visible:ring-ring/50 -mx-1 w-fit rounded-sm px-1 text-[11px] uppercase outline-none focus-visible:ring-3"
      >
        {labels.changes}
      </h3>
      <dl className="flex flex-col">
        <Change
          label={labels.status}
          words
          before={statusName(before.status, before.pendingSettlement)}
          after={statusName(after.status, after.pendingSettlement)}
        />
        <Change
          label={labels.result}
          before={resultFigure(before.result)}
          after={resultFigure(after.result)}
        />
        <Change label={labels.cash} after={formatSignedBRL(preview.cashChangeCentavos)} />
      </dl>
      {editedFills.length > 0 && (
        <ul className="flex flex-col gap-1 text-[12px]" aria-label={labels.edited}>
          {editedFills.map((edit) => (
            <EditedFill key={edit.before.id} {...edit} />
          ))}
        </ul>
      )}
      {after.status === "open" && after.legs.length > 0 && (
        <p className="text-[12px]">
          {labels.positionLeft}{" "}
          {after.legs.map((leg, index) => (
            <span key={`${leg.ticker}-${leg.side}`}>
              {index > 0 && ", "}
              {leg.side === "buy" ? fillLabels.buy : fillLabels.sell}{" "}
              <span className="font-mono tabular-nums">{formatQuantity(leg.quantity)}</span>{" "}
              <span className="font-mono uppercase">{leg.ticker}</span>
            </span>
          ))}
        </p>
      )}
      <ul className="text-muted-foreground flex flex-col gap-2 text-[12px]">
        {undoneSettlementFills.length > 0 && (
          <Note fills={undoneSettlementFills}>{labels.settlementUndone}</Note>
        )}
        {takenOutFills.length > 0 && <Note fills={takenOutFills}>{labels.takenOut}</Note>}
        {preview.rollSource && <Note>{labels.rollSource}</Note>}
        {preview.importedFillEdited && <Note>{labels.importedEdited}</Note>}
        <Note>{labels.scores}</Note>
      </ul>
    </div>
  );
}

export function CorrectOperationDialog({
  portfolioId,
  operationId,
  status,
  readOnly,
  fills,
}: {
  portfolioId: string;
  operationId: string;
  status: OperationStatus;
  // An archived portfolio takes no correction.
  readOnly: boolean;
  fills: readonly CorrectableFill[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, FillDraft>>({});
  const [preview, setPreview] = useState<CorrectionPreview | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const fieldsStep = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  const reopens = status !== "open";

  useEffect(() => {
    if (preview) {
      summaryHeading.current?.focus();
    } else if (returning.current) {
      returning.current = false;
      fieldsStep.current?.querySelector<HTMLElement>("input:enabled, [role=checkbox]")?.focus();
    }
  }, [preview]);
  const edits = sentEdits(fills, drafts);

  function send<T extends { status: "ok" } | { status: "error"; error: CorrectionError }>(
    action: () => Promise<T>,
    done: (result: Extract<T, { status: "ok" }>) => void,
  ) {
    setPending(true);
    setError(null);
    startTransition(() => {
      action()
        .then((result) => {
          setPending(false);
          if (result.status === "ok") done(result as Extract<T, { status: "ok" }>);
          else setError(errorLabel(result.error));
        })
        .catch(() => {
          setPending(false);
          setError(t.dashboard.errors.unavailable);
        });
    });
  }

  if (readOnly) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) return;
        setDrafts(Object.fromEntries(fills.map((fill) => [fill.id, initialDraft(fill)])));
        setPreview(null);
        setError(null);
      }}
    >
      <DialogTrigger render={<Button type="button" size="sm" variant="outline" />}>
        {reopens ? labels.reopen : labels.correct}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{reopens ? labels.reopenTitle : labels.correctTitle}</DialogTitle>
          <DialogDescription>{labels.description}</DialogDescription>
        </DialogHeader>
        {preview ? (
          <CorrectionSummary preview={preview} headingRef={summaryHeading} />
        ) : (
          <div ref={fieldsStep}>
            <CorrectionFillsList
              fills={fills}
              drafts={drafts}
              onChange={(id, patch) => {
                setError(null);
                setDrafts((current) => {
                  const draft = current[id];
                  return draft ? { ...current, [id]: { ...draft, ...patch } } : current;
                });
              }}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}
        <DialogFooter>
          {preview ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  returning.current = true;
                  setPreview(null);
                  setError(null);
                }}
              >
                {labels.back}
              </Button>
              <Button
                type="button"
                disabled={pending}
                onClick={() => {
                  send(
                    () =>
                      correctOperationAction({
                        portfolioId,
                        operationId,
                        edits,
                        basis: preview.basis,
                      }),
                    () => {
                      setOpen(false);
                      router.refresh();
                    },
                  );
                }}
              >
                {confirmLabel(status, edits.length)}
              </Button>
            </>
          ) : (
            <Button
              type="button"
              disabled={pending}
              onClick={() => {
                send(
                  () => previewCorrectionAction({ portfolioId, operationId, edits }),
                  (result) => {
                    setPreview(result.preview);
                  },
                );
              }}
            >
              {labels.check}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
