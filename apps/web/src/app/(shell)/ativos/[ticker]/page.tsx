import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { candleForms, chartReadingKinds, type CandleForm } from "@fetha/engine";
import { tickerSchema } from "@fetha/contracts";

import { Badge } from "@/components/ui/badge";
import { getDb } from "@/db/client";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPriceBRL } from "@/lib/format/brl";
import { requirePageUser } from "@/modules/auth";
import {
  ASK_PARAMETER,
  ChartReadingsPanel,
  loadChartOutcomes,
  loadChartReadings,
  readingQuestion,
  ReadingsChart,
} from "@/modules/chart-readings";
import { AskAboutButton, ChatPanelButton } from "@/modules/chat";
import { CompanyFundamentalsPanel, loadTickerFundamentals } from "@/modules/fundamentals";
import { AssetTour } from "@/modules/help";
import {
  AssetReadingPanel,
  CandleFormToggle,
  ClosingChainPanel,
  ClosingChainSkeleton,
  CompanyFilingsList,
  companyFilingsForInstrument,
  isMarketIndex,
  latestCandle,
  loadAssetReading,
  ExpectedRangePanel,
  loadCandleSeries,
  loadExpectedRange,
  loadSessionsAhead,
  RateLineChart,
  subtitleSentence,
  t,
} from "@/modules/market-data";
import { PLAN_MIN_SESSIONS_AHEAD, PlanPanel } from "@/modules/plans";
import { AssetOperationsPanel } from "@/modules/radar/client";
import { RecipePanel } from "@/modules/recipes";
import { AssetStandingPanel, loadRelativeStrength } from "@/modules/relative-strength";
import { AssetOpenedRecorder, getPreferences } from "@/modules/preferences";
import { SentimentPanel, sentimentForInstrument, t as sentimentStrings } from "@/modules/sentiment";
import { InstrumentMarketBar, PageHeader, Panel } from "@/modules/shell";
import { hasMyActiveDailyStrategy } from "@/modules/strategies";
import {
  AssetNextSteps,
  isOnMyWatchlist,
  t as watchlistStrings,
  watchlistTabHref,
} from "@/modules/watchlist";
import { ErrorNotice } from "@/components/error-notice";

export const maxDuration = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ ticker: string }>;
}): Promise<Metadata> {
  const { ticker } = await params;
  return { title: `Fetha · ${ticker.toUpperCase()}` };
}

function resolveForm(raw: string | undefined): CandleForm {
  return candleForms.includes(raw as CandleForm) ? (raw as CandleForm) : "adjusted";
}

export default async function InstrumentPage({
  params,
  searchParams,
}: {
  params: Promise<{ ticker: string }>;
  searchParams: Promise<{ form?: string; [ASK_PARAMETER]?: string | string[] }>;
}) {
  await requirePageUser();
  const { ticker: rawTicker } = await params;
  const { form: rawForm, [ASK_PARAMETER]: asked } = await searchParams;
  const parsedTicker = tickerSchema.safeParse(rawTicker.toUpperCase());
  if (!parsedTicker.success) {
    notFound();
  }
  const ticker = parsedTicker.data;
  const form = resolveForm(rawForm);
  const isIndex = isMarketIndex(ticker);
  const askedKind = isIndex ? undefined : chartReadingKinds.find((kind) => kind === asked);

  const db = getDb();
  // An index maps to no company and can hold no strategy (ADR-0062): these four
  // never have anything to show on its page, so the index branch skips the round
  // trip rather than discarding a real result.
  const [
    lastClose,
    seriesResult,
    filings,
    reading,
    sentiment,
    onWatchlist,
    hasActiveStrategy,
    fundamentals,
    chartReadings,
    chartOutcomes,
    expectedRange,
    relativeStrength,
  ] = await Promise.all([
    latestCandle(db, ticker),
    loadCandleSeries(db, ticker, form),
    isIndex ? Promise.resolve(null) : companyFilingsForInstrument(db, ticker),
    loadAssetReading(db, ticker),
    isIndex ? Promise.resolve(null) : sentimentForInstrument(db, ticker),
    isOnMyWatchlist(ticker),
    isIndex ? Promise.resolve(false) : hasMyActiveDailyStrategy(),
    isIndex ? Promise.resolve(null) : loadTickerFundamentals(db, ticker),
    isIndex ? Promise.resolve(null) : loadChartReadings(db, ticker),
    isIndex ? Promise.resolve(null) : loadChartOutcomes(db),
    isIndex ? Promise.resolve(null) : loadExpectedRange(db, ticker),
    isIndex ? Promise.resolve(null) : loadRelativeStrength(db),
  ]);
  const { ahead: sessionsAhead, outdatedFrom } = await loadSessionsAhead(
    db,
    expectedRange?.session ?? null,
    new Date(),
  );
  const preferences = await getPreferences();

  if (!seriesResult.ok) {
    console.error("loadCandleSeries failed", {
      code: seriesResult.error.code,
      path: "path" in seriesResult.error ? seriesResult.error.path : undefined,
      message: "message" in seriesResult.error ? seriesResult.error.message : undefined,
    });
  }

  return (
    <div className="flex flex-col gap-8 px-5 py-8">
      {!preferences.assetOpened && <AssetOpenedRecorder />}
      <AssetTour autoStart={preferences.tourDismissed && !preferences.assetTourDismissed} />
      {lastClose && (
        <InstrumentMarketBar
          instrument={{
            ticker,
            lastClose: isIndex ? formatDecimal(lastClose.close) : formatPriceBRL(lastClose.close),
            session: lastClose.session,
          }}
        />
      )}

      <PageHeader
        overline={t.instrument.overline}
        headline={ticker}
        headlineClassName="font-mono uppercase"
        actions={
          lastClose && (
            <ChatPanelButton
              answersPage
              subject={{ kind: "asset", ticker }}
              initialQuestion={askedKind ? readingQuestion(ticker, askedKind) : null}
            />
          )
        }
      />

      {isIndex && (
        <ul className="flex flex-wrap gap-2">
          <li>
            <Badge variant="secondary">{t.marketIndex.chipLabel}</Badge>
          </li>
          <li>
            <Badge variant="secondary">{t.marketIndex.chipUnit}</Badge>
          </li>
          <li>
            <Badge variant="outline">{t.marketIndex.chipSource}</Badge>
          </li>
        </ul>
      )}

      <div className="@container">
        <div className="grid grid-cols-1 gap-[14px] lg:@3xl:grid-cols-[minmax(0,1fr)_320px] lg:@3xl:grid-rows-[auto_1fr]">
          <div className="flex min-w-0 flex-col gap-[14px] lg:@3xl:col-start-1 lg:@3xl:row-start-1">
            <div data-tour="asset-chart">
              <Panel>
                {!isIndex && (!seriesResult.ok || seriesResult.value.candles.length === 0) && (
                  <div className="flex md:justify-end">
                    <CandleFormToggle ticker={ticker} form={form} />
                  </div>
                )}
                {!seriesResult.ok ? (
                  <ErrorNotice live={false} className="text-sm">
                    {t.instrument.unavailable}
                  </ErrorNotice>
                ) : seriesResult.value.candles.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    {isIndex ? t.marketIndex.noData : t.instrument.noData}
                  </p>
                ) : isIndex ? (
                  <RateLineChart
                    points={seriesResult.value.candles.map((candle) => ({
                      date: candle.session,
                      rate: candle.close,
                    }))}
                  />
                ) : (
                  <ReadingsChart
                    ticker={ticker}
                    form={form}
                    candles={seriesResult.value.candles}
                    readings={chartReadings}
                    expectedRange={expectedRange}
                    ahead={sessionsAhead}
                  />
                )}
              </Panel>
            </div>
            {lastClose && !isIndex && (
              <div id="operacoes" className="scroll-mt-16">
                <AssetOperationsPanel
                  key={ticker}
                  ticker={ticker}
                  hasOptions={
                    reading?.options.session ? reading.options.nextExpiries.length > 0 : null
                  }
                  ChatButton={ChatPanelButton}
                />
              </div>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-[14px] lg:@3xl:col-start-2 lg:@3xl:row-span-2 lg:@3xl:row-start-1">
            <div data-tour="asset-reading">
              <Panel title={t.reading.title}>
                <AssetReadingPanel reading={reading} isIndex={isIndex} />
              </Panel>
            </div>
            {lastClose && !isIndex && (
              <div id="faixa-esperada" className="scroll-mt-16">
                <Panel
                  title={t.expectedRange.title}
                  subtitle={
                    expectedRange?.session
                      ? subtitleSentence(expectedRange.session, "asset")
                      : undefined
                  }
                >
                  <ExpectedRangePanel
                    range={expectedRange}
                    source="asset"
                    name={ticker}
                    ahead={sessionsAhead}
                    outdatedFrom={outdatedFrom}
                  />
                </Panel>
              </div>
            )}
            {lastClose && !isIndex && (
              <div id="forca-relativa" className="scroll-mt-16">
                <AssetStandingPanel
                  reading={relativeStrength}
                  ticker={ticker}
                  rankingHref={watchlistTabHref("relativeStrength")}
                />
              </div>
            )}
            {lastClose && !isIndex && (
              <div id="opcoes" className="scroll-mt-16">
                <Panel title={t.closingChain.title(ticker)}>
                  <Suspense fallback={<ClosingChainSkeleton />}>
                    <ClosingChainPanel
                      ticker={ticker}
                      lastClose={lastClose}
                      minSessionsAhead={PLAN_MIN_SESSIONS_AHEAD}
                    />
                  </Suspense>
                </Panel>
              </div>
            )}
            {lastClose && !isIndex && (
              <div id="plano" className="scroll-mt-16">
                <PlanPanel ticker={ticker} />
              </div>
            )}
            <div data-tour="asset-next-steps">
              <Panel title={watchlistStrings.nextSteps.title}>
                <AssetNextSteps
                  ticker={ticker}
                  onWatchlist={onWatchlist}
                  hasActiveStrategy={hasActiveStrategy}
                  isIndex={isIndex}
                />
              </Panel>
            </div>
          </div>
          <div className="flex min-w-0 flex-col gap-[14px] lg:@3xl:col-start-1 lg:@3xl:row-start-2">
            {!isIndex && (
              <ChartReadingsPanel
                readings={chartReadings}
                outcomes={chartOutcomes}
                ask={lastClose ? (question) => <AskAboutButton question={question} /> : undefined}
              />
            )}
            {fundamentals && <CompanyFundamentalsPanel fundamentals={fundamentals} />}
            {lastClose && !isIndex && (
              <div id="receitas" className="scroll-mt-16">
                <RecipePanel ticker={ticker} />
              </div>
            )}
            {!isIndex && filings && sentiment && (
              <>
                <Panel
                  title={t.companyFilings.title}
                  subtitle={
                    filings.freshness
                      ? `${t.companyFilings.subtitle} ${filings.freshness}`
                      : t.companyFilings.subtitle
                  }
                >
                  <CompanyFilingsList view={filings} />
                </Panel>
                <Panel
                  title={sentimentStrings.panel.title}
                  subtitle={sentimentStrings.panel.subtitle}
                >
                  <SentimentPanel view={sentiment} onWatchlist={onWatchlist} />
                </Panel>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
