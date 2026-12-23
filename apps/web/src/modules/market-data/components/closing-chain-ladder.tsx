"use client";

import Link from "next/link";
import { useState } from "react";
import type { DecimalString, SessionDate } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatPriceBRL, keepCurrencyTogether } from "@/lib/format/brl";
import { formatSessionDate, formatSessionMonth } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { cn } from "@/lib/utils";

import type { ClosingChainExpiry, ClosingChainQuote } from "../closing-chain";
import { t } from "../strings";

const labels = t.closingChain;

function QuoteCell({
  quote,
  right,
  strike,
  dash,
}: {
  quote: ClosingChainQuote | null;
  right: string;
  strike: DecimalString;
  dash: string;
}) {
  if (!quote) {
    return (
      <TableCell className="text-muted-foreground text-right font-mono">
        <span aria-hidden>—</span>
        <span className="sr-only">{dash}</span>
      </TableCell>
    );
  }
  const price = formatPriceBRL(quote.close);
  return (
    <TableCell className="p-0 text-right font-mono tabular-nums">
      <Link
        href={`/opcoes/${encodeURIComponent(quote.ticker)}`}
        prefetch={false}
        title={quote.ticker}
        aria-label={labels.openSeries(quote.ticker, right, formatDecimal(strike), price)}
        className="hover:text-primary flex min-h-8 items-center justify-end px-2 underline-offset-4 hover:underline max-md:min-h-11"
      >
        {keepCurrencyTogether(price)}
      </Link>
    </TableCell>
  );
}

export function ClosingChainLadder({
  expiries,
  opening,
  session,
  dash,
}: {
  expiries: ClosingChainExpiry[];
  opening: SessionDate;
  session: SessionDate;
  dash: string;
}) {
  const [selected, setSelected] = useState(opening);
  const current = expiries.find(({ expiry }) => expiry === selected) ?? expiries[0];
  if (!current) return null;
  return (
    <>
      <div role="group" aria-label={labels.expiryLabel} className="flex flex-wrap gap-1.5">
        {expiries.map(({ expiry }) => (
          <Button
            key={expiry}
            type="button"
            variant="outline"
            size="sm"
            aria-pressed={expiry === current.expiry}
            className="font-mono aria-pressed:border-(--accent) aria-pressed:text-(--accent) max-md:min-h-11"
            onClick={() => {
              setSelected(expiry);
            }}
          >
            {formatSessionMonth(expiry)}
          </Button>
        ))}
      </div>
      <p className="text-muted-foreground" aria-live="polite">
        {labels.expires(
          formatSessionDate(current.expiry),
          current.sessionsAhead,
          formatSessionDate(session),
        )}
      </p>
      <Table className="table-fixed text-[13px]">
        <TableHeader>
          <TableRow>
            <TableHead className="text-right">{labels.call}</TableHead>
            <TableHead className="text-center">{labels.strike}</TableHead>
            <TableHead className="text-right">{labels.put}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {current.rungs.map(({ strike, call, put, nearest }) => (
            <TableRow key={strike} className={cn(nearest && "bg-(--accent-soft)")}>
              <QuoteCell quote={call} right={labels.call} strike={strike} dash={dash} />
              <TableHead
                scope="row"
                className="text-foreground text-center font-mono text-[13px] tracking-normal normal-case tabular-nums"
              >
                {formatDecimal(strike)}
                {nearest && <span className="sr-only"> ({labels.nearest})</span>}
              </TableHead>
              <QuoteCell quote={put} right={labels.put} strike={strike} dash={dash} />
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-muted-foreground text-xs">{labels.footnote(dash)}</p>
    </>
  );
}
