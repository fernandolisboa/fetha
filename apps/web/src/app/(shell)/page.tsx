import type { Metadata } from "next";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { ScrollRegion } from "@/components/scroll-region";
import { formatDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPriceBRL } from "@/lib/format/brl";
import { requirePageUser } from "@/modules/auth";
import { ChartNoticesPanel } from "@/modules/chart-readings";
import { AssetReadingChips, isMarketIndex } from "@/modules/market-data";
import { FundamentalsRankingPanel, rankingSettingsFrom } from "@/modules/fundamentals";
import { getMyPortfolios, RollAgendaPanel } from "@/modules/portfolio";
import { CreateTargetFromRankingDialog } from "@/modules/portfolio/client";
import { getMyTodaySuggestions, RadarPanel } from "@/modules/radar";
import { RelativeStrengthRankingPanel } from "@/modules/relative-strength";
import { EmptyState, PageHeader, Panel, t as shellStrings } from "@/modules/shell";
import { hasMyActiveDailyStrategy } from "@/modules/strategies";
import {
  AddInstrumentCombobox,
  getMyWatchlist,
  RemoveFromWatchlistButton,
  t,
  watchlistTabOf,
  WatchlistSparkline,
  WatchlistTabs,
} from "@/modules/watchlist";

import { FirstSteps } from "./_first-steps/first-steps-panel";
import { TodaySuggestions } from "./_suggestions/today-suggestions";

// The watchlist tab shows the most liquid few; the radar tab lists every suggestion.
const WATCHLIST_SUGGESTIONS = 3;

// "Obter sugestões" runs as a Server Action of this page: the engine stops itself at 45 s
// (modules/radar/research-actions.ts) and the model call at 100 s (modules/decisions/
// analysis-model.ts); 180 s leaves 35 s for the rest (docs/adr/0076).
export const maxDuration = 180;

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.watchlist}` };

export default async function WatchlistPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePageUser();
  const params = await searchParams;
  const tab = watchlistTabOf(params.aba);

  return (
    <div className="flex flex-1 flex-col gap-3.5 px-5 py-4">
      <PageHeader
        overline={t.page.overline}
        headline={t.page.title}
        actions={<AddInstrumentCombobox />}
      />
      <FirstSteps />
      <RollAgendaPanel onlyWithOpenOptions />
      <WatchlistTabs tab={tab} />
      {tab === "radar" ? (
        <>
          <TodaySuggestions />
          <RadarPanel />
        </>
      ) : tab === "fundamentals" ? (
        <FundamentalsRanking settings={rankingSettingsFrom(params)} />
      ) : tab === "relativeStrength" ? (
        <RelativeStrengthRankingPanel />
      ) : (
        <MyAssets />
      )}
    </div>
  );
}

// Side by side from 80rem of content; the block with something to show comes first, in the DOM
// too. The keys keep the suggestions panel's client state when the two swap.
async function MyAssets() {
  const today = await getMyTodaySuggestions();
  const suggestions = (
    <div key="suggestions" className="@container min-w-0">
      <TodaySuggestions limit={WATCHLIST_SUGGESTIONS} />
    </div>
  );
  const assets = (
    <div key="assets" className="@container flex min-w-0 flex-col gap-3.5">
      <WatchlistTable />
    </div>
  );
  const suggestionsFirst = today.kind === "open" && today.suggestions.length > 0;
  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-start gap-3.5 @min-[80rem]:grid-cols-2">
        {suggestionsFirst ? [suggestions, assets] : [assets, suggestions]}
      </div>
    </div>
  );
}

async function FundamentalsRanking({
  settings,
}: {
  settings: ReturnType<typeof rankingSettingsFrom>;
}) {
  const portfolios = (await getMyPortfolios())
    .filter((portfolio) => portfolio.archivedAt === null)
    .map(({ id, name }) => ({ id, name }));
  return (
    <FundamentalsRankingPanel
      settings={settings}
      createTarget={(tickers) => (
        <CreateTargetFromRankingDialog tickers={tickers} portfolios={portfolios} />
      )}
    />
  );
}

async function WatchlistTable() {
  const [items, hasActiveStrategy] = await Promise.all([
    getMyWatchlist(),
    hasMyActiveDailyStrategy(),
  ]);

  if (items.length === 0) {
    return (
      <Panel>
        <EmptyState {...shellStrings.emptyStates.watchlist} compact />
      </Panel>
    );
  }

  return (
    <>
      <Panel>
        <ScrollRegion className="@container/table">
          <table className="w-full text-left text-sm" data-stacked="">
            <thead>
              <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
                <th className="py-2 pr-3 font-normal whitespace-nowrap">
                  {t.table.columns.ticker}
                </th>
                <th className="py-2 pr-3 font-normal whitespace-nowrap">
                  {t.table.columns.reading}
                </th>
                <th className="py-2 pr-3 text-right font-normal">{t.table.columns.lastClose}</th>
                <th className="py-2 pr-3 text-right font-normal whitespace-nowrap">
                  {t.table.columns.trend}
                </th>
                <th className="py-2 pr-3 text-right font-normal whitespace-nowrap">
                  {t.table.columns.session}
                </th>
                <th className="py-2 font-normal">
                  <span className="sr-only">{t.table.columns.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.ticker} className="border-line-soft border-b">
                  <td className="py-2 pr-3 whitespace-nowrap" data-stack="title">
                    <Link
                      href={`/ativos/${item.ticker}`}
                      className={cn(standaloneLink, "font-mono uppercase")}
                    >
                      {item.ticker}
                    </Link>
                  </td>
                  <td className="py-2 pr-3" data-stack="full">
                    {item.reading && <AssetReadingChips reading={item.reading} />}
                  </td>
                  <td
                    className="py-2 pr-3 text-right font-mono whitespace-nowrap tabular-nums"
                    data-label={t.table.columns.lastClose}
                  >
                    {item.lastClose
                      ? isMarketIndex(item.ticker)
                        ? formatDecimal(item.lastClose.close)
                        : formatPriceBRL(item.lastClose.close)
                      : t.table.noClose}
                  </td>
                  <td className="py-2 pr-3 text-right" data-label={t.table.columns.trend}>
                    <WatchlistSparkline ticker={item.ticker} sparkline={item.sparkline} />
                  </td>
                  <td
                    className="text-muted-foreground py-2 pr-3 text-right font-mono whitespace-nowrap tabular-nums"
                    data-label={t.table.columns.session}
                  >
                    {item.lastClose
                      ? formatDate(new Date(`${item.lastClose.session}T12:00:00Z`))
                      : "—"}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap">
                    <RemoveFromWatchlistButton ticker={item.ticker} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
        {!hasActiveStrategy && (
          <p className="text-muted-foreground text-[13px]" data-testid="no-active-strategy">
            {t.table.noStrategy}{" "}
            <Link href="/estrategias" className="text-primary">
              {t.table.strategiesLink}
            </Link>
          </p>
        )}
      </Panel>
      <ChartNoticesPanel />
    </>
  );
}
