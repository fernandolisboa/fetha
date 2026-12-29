import Link from "next/link";
import type { RelativeStrengthReading } from "@fetha/contracts";
import { relativeStrengthGroups, type RelativeStrengthGroup } from "@fetha/engine";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getDb } from "@/db/client";
import { EmptyState, Panel } from "@/modules/shell";

import { loadRelativeStrength } from "../queries";
import { howSentences, rankingHeader, signedReturnText } from "../sentences";
import { hasEnoughHistory } from "../standing";
import { t } from "../strings";
import { CollapsibleSection } from "./collapsible-section";
import { RecordSection } from "./record-section";

const { columns, groups } = t.tab;

function TickerLink({ ticker }: { ticker: string }) {
  return (
    <Link href={`/ativos/${ticker}`} className={cn(standaloneLink, "font-mono uppercase")}>
      {ticker}
    </Link>
  );
}

function GroupTable({
  group,
  rows,
}: {
  group: RelativeStrengthGroup;
  rows: RelativeStrengthReading["ranked"];
}) {
  return (
    <section className="flex min-w-0 flex-col gap-1" data-testid={`relative-strength-${group}`}>
      <h3 className="text-[13px] font-medium">{groups[group]}</h3>
      <Table aria-label={groups[group]}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-10 text-right">{columns.position}</TableHead>
            <TableHead>{columns.ticker}</TableHead>
            <TableHead className="text-right whitespace-normal">{columns.return}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.ticker}>
              <TableCell className="text-muted-foreground text-right font-mono tabular-nums">
                {row.rank}
              </TableCell>
              <TableCell>
                <TickerLink ticker={row.ticker} />
              </TableCell>
              <TableCell className="text-right font-mono tabular-nums">
                {signedReturnText(row.momentum)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

export function RelativeStrengthRanking({ reading }: { reading: RelativeStrengthReading | null }) {
  if (!reading) return <EmptyState title={t.noRankingTitle} sentence={t.noRanking} />;
  if (!hasEnoughHistory(reading))
    return <EmptyState title={t.notEnoughHistoryTitle} sentence={t.notEnoughHistory} />;
  return (
    <Panel title={t.title}>
      <div className="@container flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <p
            className="text-muted-foreground font-mono text-xs tabular-nums"
            data-testid="relative-strength-session"
          >
            {rankingHeader(reading)}
          </p>
          <p className="max-w-[72ch] text-[13px] text-pretty">{t.tab.lead}</p>
        </div>
        <RecordSection group={null} />
        <div className="border-line-soft grid grid-cols-1 gap-x-6 gap-y-4 border-t pt-3 @3xl:grid-cols-3">
          {relativeStrengthGroups.map((group) => (
            <GroupTable
              key={group}
              group={group}
              rows={reading.ranked.filter((row) => row.group === group)}
            />
          ))}
        </div>
        {reading.excluded.length > 0 && (
          <CollapsibleSection title={t.tab.excludedTitle(reading.excluded.length)}>
            <ul className="flex flex-col gap-1 text-xs">
              {reading.excluded.map((entry) => (
                <li key={entry.ticker} className="flex items-baseline gap-2">
                  <TickerLink ticker={entry.ticker} />
                  <span className="text-muted-foreground">{t.reasons[entry.reason]}</span>
                </li>
              ))}
            </ul>
          </CollapsibleSection>
        )}
        <CollapsibleSection title={t.tab.howTitle}>
          <div className="text-muted-foreground flex max-w-[72ch] flex-col gap-1 text-xs text-pretty">
            {howSentences().map((sentence) => (
              <p key={sentence}>{sentence}</p>
            ))}
          </div>
        </CollapsibleSection>
      </div>
    </Panel>
  );
}

export async function RelativeStrengthRankingPanel() {
  return <RelativeStrengthRanking reading={await loadRelativeStrength(getDb())} />;
}
