import { Decimal } from "decimal.js";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercentColumn } from "@/lib/format/percent";
import { cn } from "@/lib/utils";

import { formatForexPrice, formatPips } from "../format";
import { forexPairLabel } from "../forex-types";
import type { ForexDeskPair } from "../queries";
import { t } from "../strings";

const p = t.pairList;
const NUMBER = "font-mono tabular-nums";

function changeTone(change: string): string {
  const value = new Decimal(change);
  if (value.isZero()) return "";
  return value.isPositive() ? "text-up" : "text-down";
}

function PairRow({ row }: { row: ForexDeskPair }) {
  const { quote, reading } = row;
  const label = forexPairLabel(row.pair);
  const empty = <span className="text-muted-foreground">—</span>;
  return (
    <TableRow>
      <TableCell data-stack="title">
        <div className="flex flex-col">
          <span className={cn(NUMBER, "font-medium")}>{label}</span>
          {row.hasBars && !row.history.complete ? (
            <span className={cn(NUMBER, "text-muted-foreground text-[11px]")}>
              {p.history(row.history.months)}
            </span>
          ) : null}
          {!row.hasBars ? (
            <span className="text-muted-foreground text-[11px]">{p.empty}</span>
          ) : null}
        </div>
      </TableCell>
      <TableCell data-label={p.columns.close} className={cn(NUMBER, "text-right")}>
        {quote ? formatForexPrice(quote.close, row.pipSize) : empty}
      </TableCell>
      <TableCell
        data-label={p.columns.change}
        className={cn(NUMBER, "text-right", quote?.change ? changeTone(quote.change) : "")}
      >
        {quote?.change ? formatPercentColumn(quote.change) : empty}
      </TableCell>
      <TableCell data-label={p.columns.trend}>
        {reading?.trend.label ? p.trend[reading.trend.label] : row.hasBars ? p.noReading : empty}
      </TableCell>
      <TableCell data-label={p.columns.rsi}>
        {reading?.momentum.rsi && reading.momentum.label ? (
          <span>
            <span className={NUMBER}>{formatDecimal(reading.momentum.rsi, 1)}</span>
            <span className="text-muted-foreground"> · {p.momentum[reading.momentum.label]}</span>
          </span>
        ) : (
          empty
        )}
      </TableCell>
      <TableCell data-label={p.columns.atr} className={cn(NUMBER, "text-right")}>
        {reading?.atrPips ? formatPips(reading.atrPips) : empty}
      </TableCell>
      <TableCell data-label={p.columns.age} className={cn(NUMBER, "text-muted-foreground")}>
        {quote ? formatDateTime(new Date(quote.asOf)) : empty}
      </TableCell>
    </TableRow>
  );
}

// One hairline row per pair (docs/adr/0090 section 2). No chart: Twelve Data's bars are never
// drawn (docs/adr/0084).
export function ForexPairList({ pairs }: { pairs: readonly ForexDeskPair[] }) {
  return (
    <Table stacked>
      <TableHeader>
        <TableRow>
          <TableHead>{p.columns.pair}</TableHead>
          <TableHead className="text-right">{p.columns.close}</TableHead>
          <TableHead className="text-right">{p.columns.change}</TableHead>
          <TableHead>{p.columns.trend}</TableHead>
          <TableHead>{p.columns.rsi}</TableHead>
          <TableHead className="text-right">{p.columns.atr}</TableHead>
          <TableHead>{p.columns.age}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pairs.map((row) => (
          <PairRow key={row.pair} row={row} />
        ))}
      </TableBody>
    </Table>
  );
}
