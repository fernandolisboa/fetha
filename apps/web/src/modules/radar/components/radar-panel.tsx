import Link from "next/link";

import { cn } from "@/lib/utils";
import { textAction, standaloneLink } from "@/components/text-link";
import { ScrollRegion } from "@/components/scroll-region";
import { AssetReadingChips } from "@/modules/market-data";
import { Panel } from "@/modules/shell";
import { AddToWatchlistButton } from "@/modules/watchlist";

import { getMyTodaySuggestions, getRadar, getRadarStanding } from "../queries";
import { radarPanelNotes } from "../radar-tab";
import type { RadarRowMatch } from "../radar-view";
import { t } from "../strings";
import { displayDate, Facts, legText } from "./radar-facts";

function Match({ match }: { match: RadarRowMatch }) {
  return (
    <li className="flex flex-col gap-1.5">
      <p className="text-[13px] font-medium">{t.table.found(match.recipeName)}</p>
      <Facts facts={match.facts} />
      <ul aria-label={t.table.legsLabel} className="text-muted-foreground font-mono text-xs">
        {match.legs.map((leg) => (
          <li key={`${leg.side}-${leg.ticker}`}>{legText(leg)}</li>
        ))}
      </ul>
    </li>
  );
}

// Why there is nothing to list is the suggestions panel's to say, on the same tab.
export async function RadarPanel() {
  const [radar, today] = await Promise.all([getRadar(), getMyTodaySuggestions()]);
  if (!radar) return null;
  const overdueSessions =
    today.kind === "none" ? (await getRadarStanding()).overdueSessions : today.overdueSessions;
  const { showPending, showOverdue } = radarPanelNotes(
    today,
    overdueSessions,
    radar.pending.length,
  );
  const date = displayDate(radar.session);

  return (
    <Panel>
      <div className="flex flex-col gap-1 text-[13px]">
        <p>{t.panel.intro}</p>
        <p
          className="text-muted-foreground font-mono text-xs tabular-nums"
          data-testid="radar-session"
        >
          {t.panel.session(date, radar.scanned, radar.universe)}
        </p>
        {showPending && (
          <p className="text-muted-foreground text-xs">{t.panel.pending(radar.pending.length)}</p>
        )}
      </div>
      {radar.rows.length > 0 && (
        <>
          {showOverdue && (
            <p className="text-warning text-xs text-pretty" data-testid="radar-overdue">
              {t.suggestions.overdue(overdueSessions)}
            </p>
          )}
          <p className="text-muted-foreground text-xs">{t.panel.order}</p>
          <ScrollRegion className="@container/table">
            <table
              data-stacked=""
              className="w-full text-left text-sm @min-[36rem]/table:[&_td:not(:first-child)]:pl-3 @min-[36rem]/table:[&_th:not(:first-child)]:pl-3"
            >
              <thead>
                <tr className="text-muted-foreground border-line-soft border-b text-[11px] uppercase">
                  <th className="py-2 pr-4 font-normal whitespace-nowrap">
                    {t.table.columns.ticker}
                  </th>
                  <th className="py-2 pr-4 font-normal">{t.table.columns.recipes}</th>
                  <th className="py-2 pr-4 text-right font-normal whitespace-nowrap">
                    {t.table.columns.options}
                  </th>
                  <th className="py-2 font-normal">
                    <span className="sr-only">{t.table.columns.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {radar.rows.map((row) => (
                  <tr key={row.ticker} className="border-line-soft border-b align-top">
                    <td className="py-3 pr-4" data-stack="title">
                      <div className="flex flex-col gap-1.5">
                        <Link
                          href={`/ativos/${row.ticker}`}
                          className={cn(standaloneLink, "font-mono uppercase")}
                        >
                          {row.ticker}
                        </Link>
                        <AssetReadingChips reading={row.reading} />
                      </div>
                    </td>
                    <td className="py-3 pr-4 @min-[36rem]/table:min-w-[280px]" data-stack="full">
                      <ul className="flex flex-col gap-3">
                        {row.matches.map((match) => (
                          <Match key={match.recipeId} match={match} />
                        ))}
                      </ul>
                    </td>
                    <td
                      data-label={t.table.columns.options}
                      className="text-muted-foreground py-3 pr-4 text-right font-mono text-xs whitespace-nowrap tabular-nums"
                    >
                      {t.table.tradedSeries(row.reading.options.tradedSeries)}
                    </td>
                    <td className="py-3">
                      <div className="flex flex-col items-end gap-2 whitespace-nowrap">
                        {row.onWatchlist ? (
                          <span className="text-muted-foreground text-xs">
                            {t.table.onWatchlist}
                          </span>
                        ) : (
                          <AddToWatchlistButton ticker={row.ticker} variant="outline" />
                        )}
                        <Link href={`/ativos/${row.ticker}#expectativa`} className={textAction}>
                          {t.table.seeRecipes}
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        </>
      )}
    </Panel>
  );
}
