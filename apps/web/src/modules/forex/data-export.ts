import { asc, count, eq, max, min } from "drizzle-orm";

import type { DataExportTables } from "@/lib/data-export";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import {
  forexBackfillState,
  forexBacktestSummaries,
  forexCandles,
  forexIdeaScores,
  forexIdeas,
  forexInstrumentSpecs,
  forexProviderCalls,
  forexSettings,
  forexSummaryRateLimit,
} from "./schema";

function keyStatus(ciphertext: string | null, last4: string | null, updatedAt: Date | null) {
  return { configured: ciphertext !== null, last4, updatedAt };
}

// Never a key's ciphertext (docs/adr/0084). Cached bars are the providers' market data, licensed
// to the key that fetched them, not the user's personal data: the export says what is cached for
// each pair, not the prices themselves.
export class ForexDataExport extends UserScopedRepository {
  async tables(): Promise<DataExportTables> {
    const [settings] = await this.db
      .select()
      .from(forexSettings)
      .where(eq(forexSettings.userId, this.userId))
      .limit(1);
    const cached = await this.db
      .select({
        source: forexCandles.source,
        pair: forexCandles.pair,
        hourlyBars: count(),
        firstBar: min(forexCandles.time),
        lastBar: max(forexCandles.time),
      })
      .from(forexCandles)
      .where(eq(forexCandles.userId, this.userId))
      .groupBy(forexCandles.source, forexCandles.pair)
      .orderBy(asc(forexCandles.source), asc(forexCandles.pair));
    const specs = await this.db
      .select({
        pair: forexInstrumentSpecs.pair,
        pipSize: forexInstrumentSpecs.pipSize,
        minimumTradeSize: forexInstrumentSpecs.minimumTradeSize,
        marginRate: forexInstrumentSpecs.marginRate,
        financing: forexInstrumentSpecs.financing,
        fetchedAt: forexInstrumentSpecs.fetchedAt,
      })
      .from(forexInstrumentSpecs)
      .where(eq(forexInstrumentSpecs.userId, this.userId))
      .orderBy(asc(forexInstrumentSpecs.pair));
    const calls = await this.db
      .select({
        source: forexProviderCalls.source,
        credits: forexProviderCalls.credits,
        calledAt: forexProviderCalls.calledAt,
      })
      .from(forexProviderCalls)
      .where(eq(forexProviderCalls.userId, this.userId))
      .orderBy(asc(forexProviderCalls.calledAt));
    const backfill = await this.db
      .select({
        source: forexBackfillState.source,
        pair: forexBackfillState.pair,
        exhaustedBefore: forexBackfillState.exhaustedBefore,
        checkedAt: forexBackfillState.checkedAt,
      })
      .from(forexBackfillState)
      .where(eq(forexBackfillState.userId, this.userId))
      .orderBy(asc(forexBackfillState.source), asc(forexBackfillState.pair));
    const ideas = await this.db
      .select()
      .from(forexIdeas)
      .where(eq(forexIdeas.userId, this.userId))
      .orderBy(asc(forexIdeas.createdAt));
    const scores = await this.db
      .select()
      .from(forexIdeaScores)
      .where(eq(forexIdeaScores.userId, this.userId))
      .orderBy(asc(forexIdeaScores.scoredAt));
    const summaries = await this.db
      .select()
      .from(forexBacktestSummaries)
      .where(eq(forexBacktestSummaries.userId, this.userId))
      .orderBy(asc(forexBacktestSummaries.strategyId), asc(forexBacktestSummaries.pair));
    const [rateLimit] = await this.db
      .select({
        windowStart: forexSummaryRateLimit.windowStart,
        count: forexSummaryRateLimit.count,
      })
      .from(forexSummaryRateLimit)
      .where(eq(forexSummaryRateLimit.userId, this.userId))
      .limit(1);

    return {
      forex_settings:
        settings === undefined
          ? []
          : [
              {
                pairs: settings.pairs,
                oandaEnvironment: settings.oandaEnvironment,
                twelveDataKey: keyStatus(
                  settings.twelveDataKeyCiphertext,
                  settings.twelveDataKeyLast4,
                  settings.twelveDataKeyUpdatedAt,
                ),
                oandaToken: keyStatus(
                  settings.oandaTokenCiphertext,
                  settings.oandaTokenLast4,
                  settings.oandaTokenUpdatedAt,
                ),
                accountCurrency: settings.accountCurrency,
                capitalMinor: settings.capitalMinor,
                riskFraction: settings.riskFraction,
                leverage: settings.leverage,
                slippagePips: settings.slippagePips,
                spreadPips: settings.spreadPips,
                pairOverrides: settings.pairOverrides,
                enabledStrategies: settings.enabledStrategies,
              },
            ],
      forex_candles: cached,
      forex_instrument_specs: specs,
      forex_provider_calls: calls,
      forex_backfill_state: backfill,
      forex_ideas: ideas.map((idea) => ({
        id: idea.id,
        strategyId: idea.strategyId,
        definition: idea.definition,
        definitionDigest: idea.definitionDigest,
        pair: idea.pair,
        timeframe: idea.timeframe,
        side: idea.side,
        signalAt: idea.signalAt,
        signalSession: idea.signalSession,
        signalBar: idea.signalBar,
        source: idea.source,
        settings: idea.settings,
        signal: idea.signal,
        pricing: idea.pricing,
        pricingBrl: idea.pricingBrl,
        timeLimitBars: idea.timeLimitBars,
        timeLimitEndSession: idea.timeLimitEndSession,
        timeLimitEndAt: idea.timeLimitEndAt,
        engineVersion: idea.engineVersion,
        createdAt: idea.createdAt,
      })),
      forex_idea_scores: scores.map((score) => ({
        ideaId: score.ideaId,
        outcome: score.outcome,
        closeReason: score.closeReason,
        missedReason: score.missedReason,
        unscorableReason: score.unscorableReason,
        operation: score.operation,
        pnlMinor: score.pnlMinor,
        riskMinor: score.riskMinor,
        currency: score.currency,
        engineVersion: score.engineVersion,
        scoredAt: score.scoredAt,
      })),
      forex_backtest_summaries: summaries.map((summary) => ({
        strategyId: summary.strategyId,
        pair: summary.pair,
        source: summary.source,
        definitionDigest: summary.definitionDigest,
        settingsDigest: summary.settingsDigest,
        periodFrom: summary.periodFrom,
        periodTo: summary.periodTo,
        dataThrough: summary.dataThrough,
        summary: summary.summary,
        engineVersion: summary.engineVersion,
        computedAt: summary.computedAt,
      })),
      forex_summary_rate_limit: rateLimit === undefined ? [] : [rateLimit],
    };
  }
}
