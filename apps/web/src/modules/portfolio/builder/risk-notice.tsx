import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { LimitBreach } from "@fetha/engine";

import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";
import { cn } from "@/lib/utils";

import { t } from "../strings";

function formatLimitValue(breach: LimitBreach): string {
  return breach.limit === "maxOpenOperations"
    ? formatDecimal(breach.value, 0)
    : formatPercent(breach.value);
}

export type RiskNoticeBreach = LimitBreach & {
  operation?: { label: string; href: string } | undefined;
};

function breachText(breach: LimitBreach): string {
  return `${t.builder.riskNotice.limits[breach.limit]}: ${formatLimitValue(breach)} > ${formatLimitValue({ ...breach, value: breach.allowed })}`;
}

export function RiskNotice({
  breaches,
  announce = true,
}: {
  breaches: RiskNoticeBreach[];
  announce?: boolean;
}) {
  if (breaches.length === 0) {
    return null;
  }

  return (
    <div
      role={announce ? "alert" : "group"}
      aria-label={t.builder.riskNotice.title}
      data-testid="risk-notice"
      className="flex flex-col gap-2 rounded-[var(--radius)] border p-3"
      style={{ borderColor: "var(--warning)" }}
    >
      <p
        className="flex items-center gap-1.5 text-[13px] font-medium"
        style={{ color: "var(--warning)" }}
      >
        <TriangleAlert aria-hidden="true" className="size-4" />
        {t.builder.riskNotice.title}
      </p>
      <ul
        className={cn(
          "flex flex-col gap-1",
          breaches.some((breach) => breach.operation) && "touch:gap-2",
        )}
      >
        {breaches.map((breach, index) => (
          <li
            key={`${breach.limit}-${String(index)}`}
            className={cn(
              "text-muted-foreground font-mono text-[12px] tabular-nums",
              breach.operation &&
                "touch:min-h-11 relative flex min-h-8 flex-wrap content-center items-center gap-x-2",
            )}
          >
            {breach.operation ? (
              <>
                <Link
                  href={breach.operation.href}
                  className="text-primary no-underline underline-offset-4 after:absolute after:inset-0 hover:underline"
                >
                  {breach.operation.label}
                </Link>
                <span>{breachText(breach)}</span>
              </>
            ) : (
              breachText(breach)
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
