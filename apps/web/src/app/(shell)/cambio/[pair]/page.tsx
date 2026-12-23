import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { getDb } from "@/db/client";
import { formatExchangeRateBRL } from "@/lib/format/brl";
import { formatDate, formatSessionDate } from "@/lib/format/date-time";
import { requireUser } from "@/modules/auth";
import { ChatPanelButton } from "@/modules/chat";
import {
  ExchangeRateChart,
  exchangeRatePairCode,
  exchangeRatePairSchema,
  ExchangeRateReadingPanel,
  exchangeRateSeries,
  expectedRangeProjection,
  ExpectedRangePanel,
  latestExchangeRate,
  loadSessionsAhead,
  readExchangeRates,
  readExpectedExchangeRate,
  sessionDateToDisplayDate,
  subtitleSentence,
  t,
} from "@/modules/market-data";
import { PageHeader, Panel } from "@/modules/shell";

const labels = t.exchangeRate;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ pair: string }>;
}): Promise<Metadata> {
  const { pair } = await params;
  return { title: `Fetha · ${pair.toUpperCase()}` };
}

export default async function ExchangeRatePage({ params }: { params: Promise<{ pair: string }> }) {
  await requireUser();
  const { pair: rawPair } = await params;
  const parsed = exchangeRatePairSchema.safeParse(rawPair.toUpperCase());
  if (!parsed.success) {
    notFound();
  }
  const pair = parsed.data;

  const db = getDb();
  const [latest, points] = await Promise.all([
    latestExchangeRate(db, pair),
    exchangeRateSeries(db, pair),
  ]);
  const now = new Date();
  const [reading, expectedRange] =
    points.length === 0
      ? [null, null]
      : await Promise.all([readExchangeRates(points, now), readExpectedExchangeRate(points, now)]);
  const { ahead: sessionsAhead } = await loadSessionsAhead(db, expectedRange?.session ?? null, now);

  return (
    <div className="flex flex-col gap-8 px-5 py-8">
      <PageHeader
        overline={labels.overline}
        headline={exchangeRatePairCode(pair)}
        headlineClassName="font-mono uppercase"
        actions={
          latest ? <ChatPanelButton subject={{ kind: "exchange_rate", ticker: pair }} /> : null
        }
      />

      <ul className="flex flex-wrap gap-2">
        <li>
          <Badge variant="secondary">{labels.pairLabel[pair]}</Badge>
        </li>
        <li>
          <Badge variant="secondary">{labels.chipPtax}</Badge>
        </li>
        <li>
          <Badge variant="outline">{labels.chipSource}</Badge>
        </li>
      </ul>

      <div className="@container">
        <div className="grid grid-cols-1 items-start gap-[14px] lg:@3xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-[14px]">
            <Panel>
              {latest ? (
                <div className="flex flex-col gap-1">
                  <p className="text-muted-foreground text-xs">
                    {labels.lastRate(formatDate(sessionDateToDisplayDate(latest.date)))}
                  </p>
                  <p className="font-mono text-[22px] font-semibold tabular-nums">
                    {formatExchangeRateBRL(latest.rate)}
                  </p>
                </div>
              ) : (
                <p className="text-muted-foreground text-sm">{labels.noData}</p>
              )}
              <p className="text-faint text-xs">{labels.note}</p>
            </Panel>

            <Panel>
              {points.length === 0 ? (
                <p className="text-muted-foreground text-sm">{labels.noData}</p>
              ) : (
                <ExchangeRateChart
                  points={points.map(({ date, rate }) => ({ date, rate }))}
                  averages={(reading?.averages ?? []).map(({ length, points }) => ({
                    length,
                    points,
                  }))}
                  levels={(reading?.levels ?? []).map(({ role, rate }) => ({ role, rate }))}
                  expected={expectedRangeProjection(
                    expectedRange,
                    sessionsAhead,
                    points.at(-1)?.date,
                  )}
                />
              )}
            </Panel>
          </div>

          {points.length > 0 && (
            <div className="flex min-w-0 flex-col gap-[14px]">
              <Panel
                title={labels.reading.title}
                subtitle={
                  reading?.date
                    ? labels.reading.subtitle(formatSessionDate(reading.date))
                    : undefined
                }
              >
                {reading ? (
                  <ExchangeRateReadingPanel reading={reading} pair={pair} />
                ) : (
                  <p className="text-muted-foreground text-sm">{labels.reading.unavailable}</p>
                )}
              </Panel>
              <Panel
                title={t.expectedRange.title}
                subtitle={
                  expectedRange?.session
                    ? subtitleSentence(expectedRange.session, "exchange_rate")
                    : undefined
                }
              >
                <ExpectedRangePanel
                  range={expectedRange}
                  source="exchange_rate"
                  name={exchangeRatePairCode(pair)}
                  ahead={sessionsAhead}
                />
              </Panel>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
