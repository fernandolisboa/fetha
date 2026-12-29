import type { Centavos, DecimalString } from "@fetha/contracts";

import { formatBRL } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { cn } from "@/lib/utils";

import { t } from "../strings";

export function StatBlock({
  label,
  value,
  sub,
  className,
  valueClassName,
  valueColor,
}: {
  label: string;
  value: string;
  sub?: string;
  className?: string;
  valueClassName?: string;
  valueColor?: string;
}) {
  return (
    <div
      className={cn(
        "border-line-soft flex flex-col gap-1 border-t pt-3 first:border-t-0 first:pt-0",
        className,
      )}
    >
      <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">{label}</p>
      <p
        className={cn("font-mono text-[18px] tabular-nums", valueClassName)}
        style={{ color: valueColor }}
      >
        {value}
      </p>
      {sub && <p className="text-muted-foreground text-[12px]">{sub}</p>}
    </div>
  );
}

function moneyOrUnbounded(value: Centavos | "unbounded"): string {
  return value === "unbounded" ? t.builder.statBlocks.unbounded : formatBRL(value);
}

// DESIGN.md's money convention: a credit (money received, positive net
// premium) is prefixed "+ R$"; a debit already reads negative through
// `formatBRL`'s own minus sign.
function formatNetPremium(value: Centavos): string {
  return value > 0 ? `+ ${formatBRL(value)}` : formatBRL(value);
}

export function StatBlocks({
  netPremium,
  maxLoss,
  maxGain,
  breakEvens,
}: {
  netPremium: Centavos;
  maxLoss: Centavos | "unbounded";
  maxGain: Centavos | "unbounded";
  breakEvens: DecimalString[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <StatBlock label={t.builder.statBlocks.netPremium} value={formatNetPremium(netPremium)} />
      <StatBlock label={t.builder.statBlocks.maxLoss} value={moneyOrUnbounded(maxLoss)} />
      <StatBlock label={t.builder.statBlocks.maxGain} value={moneyOrUnbounded(maxGain)} />
      <StatBlock
        label={t.builder.statBlocks.breakEvens}
        value={
          breakEvens.length > 0 ? breakEvens.map((value) => formatDecimal(value)).join(" / ") : "—"
        }
      />
    </div>
  );
}
