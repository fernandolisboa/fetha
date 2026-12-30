"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";
import type { DecimalString } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBRL } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { formatQuantity } from "@/lib/format/quantity";
import type { Centavos } from "@fetha/contracts";

import {
  deleteFillAction,
  groupFillsAction,
  type PortfolioActionResult,
} from "../portfolio-actions";
import type { FillSource } from "../schema";
import { t } from "../strings";

import { RetroactiveMarker } from "./retroactive-marker";

export interface FillRow {
  id: string;
  date: string;
  side: "buy" | "sell";
  ticker: string;
  quantity: number;
  price: DecimalString;
  costsCentavos: number;
  source: FillSource;
  operationLabel: string | null;
}

export interface OpenOperationOption {
  id: string;
  label: string;
}

const labels = t.dashboard.fills;

export function deleteFillSummary(fill: FillRow): string {
  return labels.deleteDescription(
    fill.side === "buy" ? labels.buy : labels.sell,
    formatQuantity(fill.quantity),
    fill.ticker,
    fill.date,
  );
}

export function FillsPanel({
  portfolioId,
  fills,
  openOperations,
  readOnly = false,
  embedded = false,
}: {
  portfolioId: string;
  fills: FillRow[];
  openOperations: OpenOperationOption[];
  readOnly?: boolean;
  // One operation's own fills: no selection, operation column or row actions.
  embedded?: boolean;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [target, setTarget] = useState<string>("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<FillRow | null>(null);
  const [confirming, setConfirming] = useState(false);

  function run(action: () => Promise<PortfolioActionResult>) {
    setPending(true);
    setError(null);
    startTransition(() => {
      action()
        .then((result) => {
          setPending(false);
          if (result.status === "ok") {
            setSelected(new Set());
            setTarget("");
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

  function toggle(id: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    setSelected(next);
  }

  if (fills.length === 0) {
    return <p className="text-muted-foreground text-[13px]">{labels.empty}</p>;
  }

  const fillIds = [...selected];
  return (
    <div className="flex flex-col gap-3">
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground font-mono text-[12px] tabular-nums">
            {labels.selected(selected.size)}
          </span>
          <Button
            type="button"
            size="sm"
            disabled={pending}
            onClick={() => {
              run(() => groupFillsAction({ portfolioId, fillIds, operationId: null }));
            }}
          >
            {labels.groupNew}
          </Button>
          {openOperations.length > 0 && (
            <>
              <Select
                items={openOperations.map((operation) => ({
                  value: operation.id,
                  label: operation.label,
                }))}
                value={target}
                onValueChange={(next) => {
                  if (typeof next === "string") setTarget(next);
                }}
              >
                <SelectTrigger size="sm" aria-label={labels.pickOperation} className="min-w-48">
                  <SelectValue placeholder={labels.pickOperation} />
                </SelectTrigger>
                <SelectContent>
                  {openOperations.map((operation) => (
                    <SelectItem key={operation.id} value={operation.id}>
                      {operation.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending || target === ""}
                onClick={() => {
                  run(() => groupFillsAction({ portfolioId, fillIds, operationId: target }));
                }}
              >
                {labels.addTo}
              </Button>
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      <Table stacked>
        <TableHeader>
          <TableRow>
            {!embedded && (
              <TableHead className="w-8">
                <span className="sr-only">{labels.select}</span>
              </TableHead>
            )}
            <TableHead>{labels.date}</TableHead>
            <TableHead>{labels.side}</TableHead>
            <TableHead>{labels.instrument}</TableHead>
            <TableHead className="text-right">{labels.quantity}</TableHead>
            <TableHead className="text-right">{labels.price}</TableHead>
            <TableHead className="text-right">{labels.costs}</TableHead>
            <TableHead>{labels.source}</TableHead>
            {!embedded && (
              <>
                <TableHead>{labels.operation}</TableHead>
                <TableHead>
                  <span className="sr-only">{labels.actions}</span>
                </TableHead>
              </>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {fills.map((fill) => {
            const assignable = !readOnly && !embedded && fill.operationLabel === null;
            return (
              <TableRow key={fill.id}>
                {!embedded && (
                  <TableCell data-label={assignable ? labels.select : undefined}>
                    {assignable && (
                      <Checkbox
                        aria-label={`${labels.select} ${fill.ticker} ${fill.date}`}
                        checked={selected.has(fill.id)}
                        onCheckedChange={(checked) => {
                          toggle(fill.id, checked);
                        }}
                      />
                    )}
                  </TableCell>
                )}
                <TableCell data-label={labels.date} className="font-mono tabular-nums">
                  {fill.date}
                </TableCell>
                <TableCell
                  data-label={labels.side}
                  style={{ color: fill.side === "buy" ? "var(--up)" : "var(--down)" }}
                >
                  {fill.side === "buy" ? labels.buy : labels.sell}
                </TableCell>
                <TableCell data-stack="title" className="font-mono uppercase">
                  {fill.ticker}
                </TableCell>
                <TableCell
                  data-label={labels.quantity}
                  className="text-right font-mono tabular-nums"
                >
                  {formatDecimal(String(fill.quantity) as DecimalString, 0)}
                </TableCell>
                <TableCell data-label={labels.price} className="text-right font-mono tabular-nums">
                  {formatDecimal(fill.price)}
                </TableCell>
                <TableCell data-label={labels.costs} className="text-right font-mono tabular-nums">
                  {/* The B3 export carries no costs, so its stored zero means nobody said. */}
                  {fill.source === "b3_import" && fill.costsCentavos === 0 ? (
                    <>
                      <span aria-hidden="true" title={labels.costsUnknown}>
                        —
                      </span>
                      <span className="sr-only">{labels.costsUnknown}</span>
                    </>
                  ) : (
                    formatBRL(fill.costsCentavos as Centavos)
                  )}
                </TableCell>
                <TableCell data-label={labels.source} className="text-muted-foreground text-[12px]">
                  {fill.source === "paper_backdated" ? (
                    <RetroactiveMarker />
                  ) : (
                    labels.sources[fill.source]
                  )}
                </TableCell>
                {!embedded && (
                  <>
                    <TableCell
                      data-label={labels.operation}
                      className="font-mono text-[12px] uppercase"
                    >
                      {fill.operationLabel ?? <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="text-right">
                      {assignable && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={pending}
                          onClick={() => {
                            setDeleting(fill);
                            setConfirming(true);
                          }}
                        >
                          {labels.delete}
                        </Button>
                      )}
                    </TableCell>
                  </>
                )}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{labels.deleteTitle}</DialogTitle>
            <DialogDescription>{deleting && deleteFillSummary(deleting)}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirming(false);
              }}
            >
              {labels.cancel}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (!deleting) return;
                setConfirming(false);
                run(() => deleteFillAction({ portfolioId, id: deleting.id }));
              }}
            >
              {labels.confirmDelete}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
