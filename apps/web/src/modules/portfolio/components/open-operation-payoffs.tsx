import type { DecimalString, SessionDate } from "@fetha/contracts";
import type { OperationPricing } from "@fetha/engine";

import { cn } from "@/lib/utils";
import { formatBRL, formatPriceBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { isMarketIndex } from "@/modules/market-data";
import { Panel } from "@/modules/shell";

import { PayoffChart } from "../builder/payoff-chart";
import { maxLossFigure } from "../max-loss";
import type { OperationRow } from "../portfolio-service";
import { t } from "../strings";

const labels = t.dashboard.openPayoffs;

export interface OpenOperationPayoffs {
  charted: { id: string; underlying: string; openedAt: SessionDate; pricing: OperationPricing }[];
  adjusted: string[];
  unpriced: string[];
}

export function openOperationPayoffs(operations: readonly OperationRow[]): OpenOperationPayoffs {
  const open = operations.filter(
    ({ operation, pendingSettlement }) => operation.status === "open" && !pendingSettlement,
  );
  return {
    charted: open.flatMap(({ operation, entryPayoff }) =>
      entryPayoff.kind === "priced"
        ? [
            {
              id: operation.id,
              underlying: operation.underlying,
              openedAt: operation.openedAt,
              pricing: entryPayoff.pricing,
            },
          ]
        : [],
    ),
    adjusted: open
      .filter(({ entryPayoff }) => entryPayoff.kind === "adjusted")
      .map(({ operation }) => operation.underlying),
    unpriced: open
      .filter(({ entryPayoff }) => entryPayoff.kind === "unpriced")
      .map(({ operation }) => operation.underlying),
  };
}

function Figure({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">{label}</dt>
      <dd className="font-mono text-[13px] break-words tabular-nums" style={{ color }}>
        {value}
      </dd>
    </div>
  );
}

export function UnchartedPayoffs({ tickers, reason }: { tickers: string[]; reason: string }) {
  if (tickers.length === 0) return null;
  return (
    <p className="text-muted-foreground mt-3 text-[12px]">
      <span className="font-mono uppercase">{tickers.join(", ")}</span>: {reason}
    </p>
  );
}

function priceText(underlying: string, value: DecimalString): string {
  return isMarketIndex(underlying) ? formatDecimal(value) : formatPriceBRL(value);
}

function moneyOrUnbounded(value: OperationPricing["maxGain"]): string {
  return value === "unbounded" ? labels.unbounded : formatBRL(value);
}

// The figures and chart of one operation at expiry, shared by the Carteira's cards and the
// operation page. `wide` lets a card alone in its row put the figures beside the chart.
export function OperationPayoff({
  underlying,
  pricing,
  wide = false,
}: {
  underlying: string;
  pricing: OperationPricing;
  wide?: boolean;
}) {
  const loss = maxLossFigure(pricing.maxLoss);
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-3",
        wide &&
          "@min-[56rem]:grid @min-[56rem]:grid-cols-[12rem_minmax(0,1fr)] @min-[56rem]:items-start @min-[56rem]:gap-x-6",
      )}
    >
      <dl
        className={cn(
          "grid grid-cols-2 gap-x-4 gap-y-2 @min-[24rem]:grid-cols-3",
          wide && "@min-[56rem]:grid-cols-1",
        )}
      >
        <Figure label={labels.maxGain} value={moneyOrUnbounded(pricing.maxGain)} />
        <Figure
          label={labels.maxLoss}
          value={loss.text}
          {...(loss.color ? { color: loss.color } : {})}
        />
        <Figure
          label={labels.breakEvens}
          value={
            pricing.breakEvens.length > 0
              ? pricing.breakEvens.map((value) => priceText(underlying, value)).join(" / ")
              : "—"
          }
        />
      </dl>
      <PayoffChart
        points={pricing.payoff}
        spot={pricing.spot}
        breakEvens={pricing.breakEvens}
        maxGain={pricing.maxGain}
        maxLoss={pricing.maxLoss}
        spotLabel={labels.spot(priceText(underlying, pricing.spot))}
        framed
      />
    </div>
  );
}

// One card spans the panel, two share it, more wrap as the panel widens.
function cardColumns(count: number): string {
  if (count === 1) return "";
  if (count === 2) return "@min-[56rem]:grid-cols-2";
  return "@min-[56rem]:grid-cols-2 @min-[96rem]:grid-cols-3";
}

export function OpenOperationPayoffsPanel({ operations }: { operations: readonly OperationRow[] }) {
  const { charted, adjusted, unpriced } = openOperationPayoffs(operations);
  if (charted.length === 0 && adjusted.length === 0 && unpriced.length === 0) return null;
  return (
    <Panel title={labels.title} subtitle={labels.subtitle}>
      <div className="@container" data-testid="open-operation-payoffs">
        <div className={cn("grid grid-cols-1 gap-[14px]", cardColumns(charted.length))}>
          {charted.map(({ id, underlying, openedAt, pricing }) => (
            <article
              key={id}
              aria-label={labels.cardLabel(underlying, formatSessionDate(openedAt))}
              className="flex min-w-0 flex-col gap-3 rounded-[var(--radius)] border border-[var(--line)] p-3"
            >
              <header className="flex items-baseline justify-between gap-2">
                <span className="font-mono uppercase">{underlying}</span>
                <span className="text-muted-foreground font-mono text-[12px] tabular-nums">
                  {labels.opened(formatSessionDate(openedAt))}
                </span>
              </header>
              <OperationPayoff
                underlying={underlying}
                pricing={pricing}
                wide={charted.length === 1}
              />
            </article>
          ))}
        </div>
        <UnchartedPayoffs tickers={adjusted} reason={labels.adjusted} />
        <UnchartedPayoffs tickers={unpriced} reason={labels.unpriced} />
      </div>
    </Panel>
  );
}
