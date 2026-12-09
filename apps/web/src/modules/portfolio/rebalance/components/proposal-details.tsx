import type { StoredRebalanceProposal } from "@fetha/contracts";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBRL, formatPriceBRL } from "@/lib/format/brl";
import { formatPercent } from "@/lib/format/percent";
import { formatQuantity } from "@/lib/format/quantity";

import { tradeTicker } from "../display";
import { t } from "../strings";
import type { ShareSalesWarning } from "../tax-warning";

const columns = t.detail.columns;
const numeric = "text-right font-mono tabular-nums";

// The proposal as the engine computed it (docs/adr/0093 "/sinais"): trades, weights before and
// after, cash, and the notes the screen owes the user (proventos, satellite, tax).
export function ProposalDetails({
  proposal,
  taxWarning,
}: {
  proposal: StoredRebalanceProposal;
  taxWarning: ShareSalesWarning | null;
}) {
  return (
    <div className="flex flex-col gap-4 text-[13px]">
      {proposal.trades.length === 0 ? (
        <p className="text-muted-foreground">{t.detail.noTrades}</p>
      ) : (
        <Table stacked aria-label={t.detail.trades}>
          <TableHeader>
            <TableRow>
              <TableHead>{columns.side}</TableHead>
              <TableHead>{columns.ticker}</TableHead>
              <TableHead className="text-right">{columns.quantity}</TableHead>
              <TableHead className="text-right">{columns.price}</TableHead>
              <TableHead className="text-right">{columns.value}</TableHead>
              <TableHead className="text-right">{columns.costs}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {proposal.trades.map((trade) => (
              <TableRow key={`${trade.ticker}-${trade.side}-${trade.market}`}>
                <TableCell data-label={columns.side}>{t.detail.sideLabel[trade.side]}</TableCell>
                <TableCell data-stack="title" className="font-mono uppercase">
                  {tradeTicker(trade)}
                </TableCell>
                <TableCell data-label={columns.quantity} className={numeric}>
                  {formatQuantity(trade.quantity)}
                </TableCell>
                <TableCell data-label={columns.price} className={numeric}>
                  {formatPriceBRL(trade.price)}
                </TableCell>
                <TableCell data-label={columns.value} className={numeric}>
                  {formatBRL(trade.value)}
                </TableCell>
                <TableCell data-label={columns.costs} className={numeric}>
                  {formatBRL(trade.costs)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <Table stacked aria-label={t.detail.weights}>
        <TableHeader>
          <TableRow>
            <TableHead>{columns.asset}</TableHead>
            <TableHead className="text-right">{columns.target}</TableHead>
            <TableHead className="text-right">{columns.before}</TableHead>
            <TableHead className="text-right">{columns.after}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {proposal.assets.map((line) => (
            <TableRow key={line.ticker}>
              <TableCell data-stack="title" className="font-mono uppercase">
                {line.ticker}
              </TableCell>
              <TableCell data-label={columns.target} className={numeric}>
                {formatPercent(line.targetWeight)}
              </TableCell>
              <TableCell data-label={columns.before} className={numeric}>
                {formatPercent(line.weightBefore)}
              </TableCell>
              <TableCell data-label={columns.after} className={numeric}>
                {formatPercent(line.weightAfter)}
              </TableCell>
            </TableRow>
          ))}
          <TableRow>
            <TableCell data-stack="title">{t.detail.cash}</TableCell>
            <TableCell data-label={columns.target} className={numeric}>
              {formatPercent(proposal.cash.targetWeight)}
            </TableCell>
            <TableCell data-label={columns.before} className={numeric}>
              {formatPercent(proposal.cash.weightBefore)}
            </TableCell>
            <TableCell data-label={columns.after} className={numeric}>
              {formatPercent(proposal.cash.weightAfter)}
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>

      <div className="text-muted-foreground flex flex-col gap-1 text-xs">
        <p className="font-mono tabular-nums">
          {t.detail.cashLine(formatBRL(proposal.cash.before), formatBRL(proposal.cash.after))}
        </p>
        <p className="font-mono tabular-nums">{t.detail.costs(formatBRL(proposal.costs))}</p>
        <p>{t.detail.proventos}</p>
        <p>{t.detail.satellite}</p>
      </div>

      {taxWarning &&
        (taxWarning.exceeds ? (
          <p role="note" className="text-[12px]" style={{ color: "var(--warning)" }}>
            {t.detail.taxWarning(formatBRL(taxWarning.total))}
          </p>
        ) : (
          <p className="text-muted-foreground text-xs">
            {t.detail.taxSummary(
              formatBRL(taxWarning.monthSales),
              formatBRL(taxWarning.proposalSales),
            )}
          </p>
        ))}
    </div>
  );
}
