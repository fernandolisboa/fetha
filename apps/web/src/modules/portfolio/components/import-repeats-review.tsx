"use client";

import { Decimal } from "decimal.js";
import type { ReactNode, Ref } from "react";
import type { DecimalString } from "@fetha/contracts";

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
}: Pick<RepeatFill, "side" | "quantity" | "ticker" | "price">) {
  return (
    <>
      <span style={{ color: side === "buy" ? "var(--up)" : "var(--down)" }}>
        {side === "buy" ? fillLabels.buy : fillLabels.sell}
      </span>{" "}
      <span className="font-mono tabular-nums">{formatQuantity(quantity)}</span>{" "}
      <span className="font-mono uppercase">{ticker}</span> {labels.at}{" "}
      <span className="font-mono tabular-nums">{exactPrice(price)}</span>
    </>
  );
}

function TradeDate({ date }: Pick<RepeatFill, "date">) {
  return (
    <span className="font-mono whitespace-nowrap tabular-nums">{formatSessionDate(date)}</span>
  );
}

function Side({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">{title}</p>
      {children}
    </div>
  );
}

function priceDiffers({ stored, incoming }: ReviewRepeat): boolean {
  return incoming.some((row) => stored.some((fill) => !new Decimal(row.price).equals(fill.price)));
}

export interface RepeatsReviewLabels {
  title: (count: number) => string;
  description: (count: number) => string;
  help: string;
  storedSide: string;
  incomingSide: string;
}

const importLabels: RepeatsReviewLabels = {
  title: labels.reviewTitle,
  description: labels.reviewDescription,
  help: labels.reviewHelp,
  storedSide: labels.inPortfolio,
  incomingSide: labels.inFile,
};

export function ImportRepeatsReview<R extends ReviewRepeat>({
  repeats,
  different,
  changed,
  headingRef,
  onSameChange,
  labels: texts = importLabels,
  note,
}: {
  repeats: readonly R[];
  different: ReadonlySet<string>;
  changed: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onSameChange: (id: string, same: boolean) => void;
  labels?: RepeatsReviewLabels;
  note?: (repeat: R) => ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h3 ref={headingRef} tabIndex={-1} className="text-[13px] font-medium">
        {texts.title(repeats.length)}
      </h3>
      <p className="text-muted-foreground text-[12px]">
        {texts.description(repeats.length)} {texts.help}
      </p>
      {changed && (
        <p role="status" className="text-[12px]" style={{ color: "var(--warning)" }}>
          {labels.reviewChanged}
        </p>
      )}
      <ul className="divide-line-soft flex max-h-[40dvh] flex-col divide-y overflow-y-auto">
        {repeats.map((repeat, index) => {
          const [first] = repeat.stored;
          return (
            <li key={repeat.id} className="flex flex-col gap-3 py-3 text-[12px]">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                <Side title={texts.storedSide}>
                  {repeat.stored.map((fill, position) => (
                    <div key={position}>
                      <p>
                        <TradeLine {...fill} />
                      </p>
                      <p className="text-muted-foreground">
                        <TradeDate date={fill.date} /> · {labels.costs}{" "}
                        <span className="font-mono whitespace-nowrap tabular-nums">
                          {formatBRL(fill.costsCentavos)}
                        </span>
                      </p>
                    </div>
                  ))}
                </Side>
                <Side title={texts.incomingSide}>
                  {first &&
                    repeat.incoming.map((row, position) => (
                      <div key={position}>
                        <p>
                          <TradeLine {...first} quantity={row.quantity} price={row.price} />
                        </p>
                        <p className="text-muted-foreground">
                          <TradeDate date={first.date} />
                        </p>
                      </div>
                    ))}
                  {priceDiffers(repeat) && (
                    <p style={{ color: "var(--warning)" }}>{labels.priceDiffers}</p>
                  )}
                </Side>
              </div>
              <label className="flex items-center gap-2">
                <Checkbox
                  aria-label={
                    first &&
                    labels.sameFillOf(index + 1, first.ticker, formatSessionDate(first.date))
                  }
                  checked={!different.has(repeat.id)}
                  onCheckedChange={(checked) => {
                    onSameChange(repeat.id, checked);
                  }}
                />
                {labels.sameFill}
              </label>
              {note?.(repeat)}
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
                <TradeLine {...row} /> · <TradeDate date={row.date} />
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
