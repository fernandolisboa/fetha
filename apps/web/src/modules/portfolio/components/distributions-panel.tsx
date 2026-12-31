import type { Centavos } from "@fetha/contracts";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBRL } from "@/lib/format/brl";
import { formatSessionMonth } from "@/lib/format/date-time";

import type { PortfolioDistribution, PortfolioReadModel } from "../portfolio-service";
import { t } from "../strings";

const labels = t.dashboard.distributions;

export interface DistributionsPanelProps {
  distributions: readonly PortfolioDistribution[];
  portfolioKind: PortfolioReadModel["portfolio"]["kind"];
}

function chronological(a: PortfolioDistribution, b: PortfolioDistribution): number {
  return b.creditedOn === a.creditedOn
    ? a.ticker.localeCompare(b.ticker)
    : b.creditedOn.localeCompare(a.creditedOn);
}

export function DistributionsPanel({ distributions, portfolioKind }: DistributionsPanelProps) {
  if (distributions.length === 0) {
    return <p className="text-muted-foreground text-[13px]">{labels.empty}</p>;
  }
  const rows = [...distributions].sort(chronological);
  const derivedFraction =
    portfolioKind === "paper" && distributions.some((credit) => credit.kind === "fraction");
  const table = (
    <Table stacked>
      <TableHeader>
        <TableRow>
          <TableHead>{labels.instrument}</TableHead>
          <TableHead>{labels.month}</TableHead>
          <TableHead>{labels.kind}</TableHead>
          <TableHead className="text-right">{labels.amount}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((credit, index) => (
          <TableRow key={`${credit.ticker}-${credit.creditedOn}-${credit.kind}-${String(index)}`}>
            <TableCell data-stack="title" className="font-mono uppercase">
              {credit.ticker}
            </TableCell>
            <TableCell data-label={labels.month} className="font-mono tabular-nums">
              {formatSessionMonth(credit.creditedOn)}
            </TableCell>
            <TableCell data-label={labels.kind}>{labels.kinds[credit.kind]}</TableCell>
            <TableCell
              data-label={labels.amount}
              className="text-right font-mono tabular-nums"
              style={{ color: "var(--up)" }}
            >
              {formatBRL(credit.amountCentavos as Centavos)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
  return (
    <div className="flex flex-col gap-2">
      {table}
      {derivedFraction && (
        <p className="text-muted-foreground text-[12px]">{labels.paperFractionNote}</p>
      )}
    </div>
  );
}
