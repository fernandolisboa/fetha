import Link from "next/link";
import type { ReactNode } from "react";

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
import { formatCompactBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { t as marketDataStrings } from "@/modules/market-data";
import { EmptyState, Panel } from "@/modules/shell";

import { amountText, multipleText, ratioColumnText, statementText } from "../display";
import { loadFundamentalsRanking } from "../queries";
import type { RankingSettings } from "../ranking-settings";
import type { RankedCompanyView } from "../ranking-view";
import { t } from "../strings";
import { ExcludedCompanies } from "./excluded-companies";
import { FlagMarker } from "./flag-marker";
import { RankingControls } from "./ranking-controls";

const columns = t.ranking.columns;
const numeric = "text-right font-mono tabular-nums";

function RatioWithRank({
  value,
  rank,
}: {
  value: RankedCompanyView["earningsYield"];
  rank: number;
}) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span>{ratioColumnText(value)}</span>
      <span className="text-faint w-8 text-left text-[11px]">
        <span aria-hidden>{t.ranking.rankOf(rank)}</span>
        <span className="sr-only">{t.ranking.rankLabel(rank)}</span>
      </span>
    </span>
  );
}

function RankingRow({ row }: { row: RankedCompanyView }) {
  const ticker = row.ticker ?? row.company;
  return (
    <TableRow>
      <TableCell className={`${numeric} text-muted-foreground`} data-label={columns.position}>
        {row.position}
      </TableCell>
      <TableCell data-stack="title">
        <span className="inline-flex items-center gap-1">
          {row.ticker ? (
            <Link
              href={`/ativos/${row.ticker}`}
              className={cn(standaloneLink, "font-mono uppercase")}
            >
              {row.ticker}
            </Link>
          ) : (
            <span className="text-muted-foreground font-mono">{t.missing}</span>
          )}
          <FlagMarker ticker={ticker} flags={row.flags} />
        </span>
      </TableCell>
      <TableCell
        className="text-muted-foreground max-w-72 truncate"
        data-stack="full"
        title={row.companyName ?? undefined}
      >
        {row.companyName ?? t.missing}
      </TableCell>
      <TableCell className={numeric} data-label={columns.earningsYield}>
        <RatioWithRank value={row.earningsYield} rank={row.earningsYieldRank} />
      </TableCell>
      <TableCell className={numeric} data-label={columns.returnOnCapital}>
        <RatioWithRank value={row.returnOnCapital} rank={row.returnOnCapitalRank} />
      </TableCell>
      <TableCell className={numeric} data-label={columns.evToEbit}>
        {multipleText(row.evToEbit)}
      </TableCell>
      <TableCell className={numeric} data-label={columns.enterpriseValue}>
        {amountText(row.enterpriseValue)}
      </TableCell>
      <TableCell className={numeric} data-label={columns.marketCap}>
        {amountText(row.marketCap)}
      </TableCell>
      <TableCell className={numeric} data-label={columns.liquidity}>
        {formatCompactBRL(row.averageDailyTradedValue)}
      </TableCell>
      <TableCell className={`${numeric} text-muted-foreground`} data-label={columns.statement}>
        {statementText(row.statement)}
      </TableCell>
    </TableRow>
  );
}

// `createTarget` is the page's slot for "Criar carteira-alvo" (docs/adr/0093): it receives the
// ranked tickers in order, so this module never depends on the portfolio module.
export async function FundamentalsRankingPanel({
  settings,
  createTarget,
}: {
  settings: RankingSettings;
  createTarget?: (tickers: string[]) => ReactNode;
}) {
  const result = await loadFundamentalsRanking(getDb(), settings);
  if (result.status === "empty") {
    return <EmptyState title={t.ranking.emptyTitle} sentence={t.ranking.empty} />;
  }
  if (result.status === "unreadable") {
    return <EmptyState title={t.ranking.unreadableTitle} sentence={t.ranking.unreadable} />;
  }
  const { view } = result;

  const limited = view.ranked.length < view.rankedCount;
  const rankedTickers = view.ranked.flatMap((row) => (row.ticker ? [row.ticker] : []));
  return (
    <Panel>
      <div className="flex flex-col gap-1">
        <p
          className="text-muted-foreground font-mono text-xs tabular-nums"
          data-testid="fundamentals-session"
        >
          {t.ranking.session(formatSessionDate(view.session))} ·{" "}
          {t.ranking.rankedCount(view.rankedCount)}
          {limited && ` · ${t.ranking.showing(view.ranked.length)}`}
        </p>
        <p className="text-[13px]">{t.ranking.orderHint[settings.order]}</p>
      </div>
      {createTarget && rankedTickers.length > 0 && (
        <div className="flex justify-end">{createTarget(rankedTickers)}</div>
      )}
      <RankingControls settings={settings} />
      {view.ranked.length === 0 ? (
        <p className="text-muted-foreground py-6 text-[13px]">{t.ranking.noneRanked}</p>
      ) : (
        <Table stacked aria-label={t.ranking.controls.orders[settings.order]}>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10 text-right">{columns.position}</TableHead>
              <TableHead>{columns.ticker}</TableHead>
              <TableHead>{columns.company}</TableHead>
              <TableHead className="text-right">{columns.earningsYield}</TableHead>
              <TableHead className="text-right">{columns.returnOnCapital}</TableHead>
              <TableHead className="text-right">{columns.evToEbit}</TableHead>
              <TableHead className="text-right">{columns.enterpriseValue}</TableHead>
              <TableHead className="text-right">{columns.marketCap}</TableHead>
              <TableHead className="text-right">{columns.liquidity}</TableHead>
              <TableHead className="text-right">{columns.statement}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {view.ranked.map((row) => (
              <RankingRow key={row.company} row={row} />
            ))}
          </TableBody>
        </Table>
      )}
      <ExcludedCompanies groups={view.excluded} count={view.excludedCount} />
      <div className="text-muted-foreground border-line-soft flex flex-col gap-1 border-t pt-3 text-xs">
        <p>{t.ranking.source}</p>
        <p>{marketDataStrings.companyStatements.attribution}</p>
      </div>
    </Panel>
  );
}
