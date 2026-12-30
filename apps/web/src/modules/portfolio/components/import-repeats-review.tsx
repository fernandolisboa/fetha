"use client";

import { Decimal } from "decimal.js";
import type { Ref } from "react";
import type { Centavos, DecimalString } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { formatBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatQuantity } from "@/lib/format/quantity";

import type { DeletedRow, RepeatFill, ReviewRepeat } from "../import-repository";
import { t } from "../strings";

const labels = t.dashboard.importDialog;
const fillLabels = t.dashboard.fills;

function exactPrice(price: DecimalString): string {
  return formatDecimal(price, Math.max(2, new Decimal(price).decimalPlaces()));
}

function TradeLine({
  side,
  quantity,
  ticker,
  price,
  date,
}: Pick<RepeatFill, "side" | "quantity" | "ticker" | "price" | "date">) {
  return (
    <>
      <span style={{ color: side === "buy" ? "var(--up)" : "var(--down)" }}>
        {side === "buy" ? fillLabels.buy : fillLabels.sell}
      </span>{" "}
      <span className="font-mono tabular-nums">{formatQuantity(quantity)}</span>{" "}
      <span className="font-mono uppercase">{ticker}</span>{" "}
      <span className="font-mono tabular-nums">
        × {exactPrice(price)} · {formatSessionDate(date)}
      </span>
    </>
  );
}

function priceDiffers({ fills, rows }: ReviewRepeat): boolean {
  return rows.some((row) => fills.some((fill) => !new Decimal(row.price).equals(fill.price)));
}

export function ImportRepeatsReview({
  repeats,
  different,
  changed,
  headingRef,
  onSameChange,
}: {
  repeats: readonly ReviewRepeat[];
  different: ReadonlySet<string>;
  changed: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onSameChange: (id: string, same: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 ref={headingRef} tabIndex={-1} className="text-[13px] font-medium">
        {labels.reviewTitle(repeats.length)}
      </h3>
      <p className="text-muted-foreground text-[12px]">
        {labels.reviewDescription(repeats.length)} {labels.reviewHelp}
      </p>
      {changed && (
        <p role="status" className="text-[12px]" style={{ color: "var(--warning)" }}>
          {labels.reviewChanged}
        </p>
      )}
      <ul className="divide-line-soft flex max-h-[40dvh] flex-col divide-y overflow-y-auto">
        {repeats.map((repeat, index) => {
          const [first] = repeat.fills;
          return (
            <li key={repeat.id} className="flex flex-col gap-1 py-3 text-[12px]">
              <p className="text-muted-foreground text-[11px] uppercase">{labels.inPortfolio}</p>
              {repeat.fills.map((fill, position) => (
                <p key={position}>
                  <TradeLine {...fill} />{" "}
                  <span className="font-mono tabular-nums">
                    · {labels.tradeCosts(formatBRL(fill.costsCentavos as Centavos))}
                  </span>
                </p>
              ))}
              <p className="text-muted-foreground text-[11px] uppercase">{labels.inFile}</p>
              <p className="font-mono tabular-nums">
                {repeat.rows
                  .map((row) => labels.tradeAt(formatQuantity(row.quantity), exactPrice(row.price)))
                  .join(" + ")}
              </p>
              {priceDiffers(repeat) && <p>{labels.priceDiffers}</p>}
              <label className="flex items-center gap-2 pt-1">
                <Checkbox
                  aria-label={
                    first &&
                    labels.sameTradeOf(index + 1, first.ticker, formatSessionDate(first.date))
                  }
                  checked={!different.has(repeat.id)}
                  onCheckedChange={(checked) => {
                    onSameChange(repeat.id, checked);
                  }}
                />
                {labels.sameTrade}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function DeletedRowsList({
  rows,
  selected,
  pending,
  onSelectedChange,
  onRestore,
}: {
  rows: readonly DeletedRow[];
  selected: ReadonlySet<string>;
  pending: boolean;
  onSelectedChange: (importKey: string, checked: boolean) => void;
  onRestore: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 text-[12px]">
      <p>{labels.deletedTitle(rows.length)}</p>
      <ul className="divide-line-soft flex max-h-[30dvh] flex-col divide-y overflow-y-auto">
        {rows.map((row) => (
          <li key={row.importKey} className="py-2">
            <label className="flex items-center gap-2">
              <Checkbox
                checked={selected.has(row.importKey)}
                onCheckedChange={(checked) => {
                  onSelectedChange(row.importKey, checked);
                }}
              />
              <span>
                <TradeLine {...row} />
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Button
        type="button"
        variant="outline"
        className="self-start"
        disabled={pending || selected.size === 0}
        onClick={onRestore}
      >
        {labels.restore}
      </Button>
    </div>
  );
}
