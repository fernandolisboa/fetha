"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPriceBRL } from "@/lib/format/brl";
import { formatDate } from "@/lib/format/date-time";
import { cn } from "@/lib/utils";

import { sessionDateToDisplayDate } from "../close-freshness";
import type { OptionSeriesPrice } from "../repositories/option-repository";
import { t } from "../strings";

const labels = t.optionSeries.prices;
const SHOWN_ROWS = 10;

export function OptionSeriesPricesTable({ prices }: { prices: OptionSeriesPrice[] }) {
  const [expanded, setExpanded] = useState(false);
  if (prices.length === 0) {
    return <p className="text-muted-foreground text-[13px]">{labels.empty}</p>;
  }
  const folded = prices.length - SHOWN_ROWS;
  const shown = expanded ? prices : prices.slice(0, SHOWN_ROWS);
  return (
    <div className="flex flex-col gap-2">
      <Table className="max-md:[&_td]:px-1 max-md:[&_th]:px-1">
        <TableHeader>
          <TableRow>
            <TableHead>{labels.session}</TableHead>
            <TableHead className="text-right">{labels.close}</TableHead>
            <TableHead className="text-right">{labels.average}</TableHead>
            <TableHead className="text-right">{labels.trades}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shown.map((price) => (
            <TableRow key={price.session}>
              <TableCell className="font-mono tabular-nums">
                {formatDate(sessionDateToDisplayDate(price.session))}
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {price.close === null ? (
                  <span className="text-muted-foreground">{labels.noTrades}</span>
                ) : (
                  formatPriceBRL(price.close)
                )}
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {price.average === null ? "—" : formatPriceBRL(price.average)}
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">{price.trades}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {folded > 0 && (
        <Button
          type="button"
          variant="ghost"
          className="touch:min-h-11 -ml-2 min-h-8 self-start"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded((open) => !open);
          }}
        >
          {expanded ? labels.showLess : labels.showMore(folded)}
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "size-4 transition-transform motion-reduce:transition-none",
              expanded && "rotate-180",
            )}
          />
        </Button>
      )}
    </div>
  );
}
