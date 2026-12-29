import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { tickerSchema } from "@fetha/contracts";

import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { getDb } from "@/db/client";
import { formatPriceBRL } from "@/lib/format/brl";
import { formatDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { requirePageUser } from "@/modules/auth";
import { ChatPanelButton } from "@/modules/chat";
import {
  latestCandle,
  OptionSeriesHistoryCharts,
  optionSeriesDetail,
  optionSeriesHistory,
  OptionSeriesPricesTable,
  sessionDateToDisplayDate,
  t,
} from "@/modules/market-data";
import { InstrumentMarketBar, PageHeader, Panel } from "@/modules/shell";

const RECENT_SESSIONS = 20;

const labels = t.optionSeries;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ticker: string }>;
}): Promise<Metadata> {
  const { ticker } = await params;
  return { title: `Fetha · ${ticker.toUpperCase()}` };
}

export default async function OptionSeriesPage({
  params,
}: {
  params: Promise<{ ticker: string }>;
}) {
  await requirePageUser();
  const { ticker: rawTicker } = await params;
  const parsedTicker = tickerSchema.safeParse(rawTicker.toUpperCase());
  if (!parsedTicker.success) {
    notFound();
  }

  const db = getDb();
  const series = await optionSeriesDetail(
    db,
    parsedTicker.data,
    todaySaoPauloDate(),
    RECENT_SESSIONS,
  );
  if (!series) {
    notFound();
  }
  // The underlying's own candle (ADR-0062): for an index option this is now `IBOV11`'s own
  // close, so the link below renders for it too, same as for an equity underlying.
  const [underlyingCandle, history] = await Promise.all([
    latestCandle(db, series.underlying),
    optionSeriesHistory(db, series),
  ]);

  const expiry = formatDate(sessionDateToDisplayDate(series.expiry));

  return (
    <div className="flex flex-col gap-8 px-5 py-8">
      {series.lastTrade && (
        <InstrumentMarketBar
          instrument={{
            ticker: series.ticker,
            lastClose: formatPriceBRL(series.lastTrade.close),
            session: series.lastTrade.session,
          }}
        />
      )}

      <PageHeader
        overline={labels.overline}
        headline={series.ticker}
        headlineClassName="font-mono uppercase"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {underlyingCandle && (
              <Link
                href={`/ativos/${encodeURIComponent(series.underlying)}`}
                className={buttonVariants({ variant: "outline" })}
              >
                {labels.openUnderlying(series.underlying)}
              </Link>
            )}
            <ChatPanelButton subject={{ kind: "option", ticker: series.ticker }} />
          </div>
        }
      />

      <ul className="flex flex-wrap gap-2">
        <li>
          <Badge variant="secondary">{labels.right[series.right]}</Badge>
        </li>
        <li>
          <Badge variant="secondary">{labels.style[series.style]}</Badge>
        </li>
        <li>
          <Badge variant="secondary" className="font-mono tabular-nums">
            {labels.strike(formatDecimal(series.strike))}
          </Badge>
        </li>
        <li>
          <Badge
            variant={series.expired ? "outline" : "secondary"}
            className="font-mono tabular-nums"
          >
            {series.expired ? labels.expired(expiry) : labels.expires(expiry)}
          </Badge>
        </li>
      </ul>

      {history.some((point) => point.close !== null) && (
        <Panel title={labels.history.title} subtitle={labels.history.subtitle(history.length)}>
          <OptionSeriesHistoryCharts points={history} underlying={series.underlying} />
        </Panel>
      )}

      <Panel title={labels.prices.title} subtitle={labels.prices.subtitle}>
        <OptionSeriesPricesTable prices={series.prices} />
      </Panel>
    </div>
  );
}
