import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { getDb } from "@/db/client";
import { formatDate, formatSessionDate } from "@/lib/format/date-time";
import { cn } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth";
import { ChatPanelButton } from "@/modules/chat";
import {
  DollarValuationPanel,
  ExchangeRateChart,
  exchangeRatePairCode,
  exchangeRatePairSchema,
  ExchangeRateReadingPanel,
  exchangeRateSeries,
  expectedRangeProjection,
  ExpectedRangePanel,
  latestExchangeRate,
  loadSessionsAhead,
  priceQuote,
  QuoteLine,
  readDollarValuation,
  readExchangeRates,
  readExpectedExchangeRate,
  sessionDateToDisplayDate,
  subtitleSentence,
  t,
} from "@/modules/market-data";
import { PageHeader, Panel, SectionNav } from "@/modules/shell";

const labels = t.exchangeRate;
const section = "focus-visible:ring-ring scroll-mt-16 outline-none focus-visible:ring-1";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ pair: string }>;
}): Promise<Metadata> {
  const { pair } = await params;
  return { title: `Fetha · ${pair.toUpperCase()}` };
}

export default async function ExchangeRatePage({ params }: { params: Promise<{ pair: string }> }) {
  await requirePageUser();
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
  // Bacen's real exchange rate index is the dollar's alone.
  const showsValuation = pair === "USDBRL" && points.length > 0;
  const [reading, expectedRange, valuation] =
    points.length === 0
      ? [null, null, null]
      : await Promise.all([
          readExchangeRates(points, now),
          readExpectedExchangeRate(points, now),
          showsValuation ? readDollarValuation(db, points, now) : null,
        ]);
  const { ahead: sessionsAhead, outdatedFrom } = await loadSessionsAhead(
    db,
    expectedRange?.session ?? null,
    now,
  );

  const quote = priceQuote(
    points.map(({ date, rate }) => ({ session: date, price: rate })),
    "rate",
  );
  const hasRates = points.length > 0;
  const sections = [
    { id: "grafico", name: "chart" as const, present: true },
    { id: "medias", name: "averages" as const, present: hasRates },
    { id: "dolar", name: "valuation" as const, present: showsValuation },
    { id: "faixa-esperada", name: "expectedRange" as const, present: hasRates },
  ].filter((entry) => entry.present);

  return (
    <div className="px-5 py-4">
      <div className="@container flex flex-col gap-[14px]">
        <PageHeader
          overline={labels.overline}
          headline={exchangeRatePairCode(pair)}
          headlineClassName="font-mono uppercase"
          detail={
            latest &&
            quote && (
              <QuoteLine
                quote={quote}
                label={labels.lastRate(formatDate(sessionDateToDisplayDate(quote.session)))}
              />
            )
          }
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

        {sections.length > 3 && <SectionNav sections={sections} className="lg:@3xl:hidden" />}

        <div
          className={cn(
            "grid grid-cols-1 items-start gap-[14px]",
            hasRates && "lg:@3xl:grid-cols-[minmax(0,1fr)_320px]",
          )}
        >
          <div id="grafico" tabIndex={-1} data-column className={cn("min-w-0", section)}>
            <Panel>
              {hasRates ? (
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
              ) : (
                <p className="text-muted-foreground text-sm">{labels.noData}</p>
              )}
              <p className="text-faint text-xs">{labels.note}</p>
            </Panel>
          </div>

          {hasRates && (
            <div id="medias" tabIndex={-1} data-column className={cn("min-w-0", section)}>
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
            </div>
          )}
        </div>

        {hasRates && (
          <div
            className={cn(
              "grid grid-cols-1 items-start gap-[14px]",
              showsValuation && "@5xl:grid-cols-2",
            )}
          >
            {showsValuation && (
              <div id="dolar" tabIndex={-1} data-column className={cn("min-w-0", section)}>
                <Panel
                  title={labels.valuation.title}
                  subtitle={
                    valuation?.date
                      ? labels.valuation.subtitle(formatSessionDate(valuation.date))
                      : undefined
                  }
                >
                  <DollarValuationPanel valuation={valuation} />
                </Panel>
              </div>
            )}
            <div id="faixa-esperada" tabIndex={-1} data-column className={cn("min-w-0", section)}>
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
                  outdatedFrom={outdatedFrom}
                />
              </Panel>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
