import { eq } from "drizzle-orm";
import { decimalStringSchema, tickerSchema } from "@fetha/contracts";

import type { Database } from "@/db/client";
import type { ScopedUser } from "@/lib/user-scoped-repository";
import { encryptApiKey } from "@/modules/ai-models/crypto";
import { readBetterAuthSecret } from "@/lib/secret-box";
import { aiSettings } from "@/modules/ai-models/schema";
import { accessLog } from "@/modules/audit/schema";
import { account, invites, session, termsAcceptances, user } from "@/modules/auth/schema";
import { backtestRuns } from "@/modules/backtests/schema";
import { chatConversations, chatExchanges, chatUsage } from "@/modules/chat/schema";
import {
  analysisRequests,
  analysisResults,
  analysisScores,
  decisions,
  decisionScores,
  forexIdeaVerdicts,
  researchIdeas,
  researchIdeaScores,
  suggestionResearches,
} from "@/modules/decisions/schema";
import {
  cashEntries,
  contemplatedOperations,
  fillImportLinks,
  fills,
  operations,
  portfolios,
  rebalanceProposals,
  rebalanceTargets,
  riskProfiles,
} from "@/modules/portfolio/schema";
import { buildFixtureIdea } from "@/modules/forex/forex-idea-test-support";
import { sealProviderKey } from "@/modules/forex/key-box";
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
} from "@/modules/forex/schema";
import { lessonProgress } from "@/modules/learning/schema";
import { operationPlanRules, planSignals } from "@/modules/plans/schema";
import { preferences } from "@/modules/preferences/schema";
import { suggestionSightings } from "@/modules/radar/schema";
import {
  evaluations,
  signalReevaluations,
  signals,
  strategies,
  strategyVersions,
} from "@/modules/strategies/schema";
import { watchlistItems } from "@/modules/watchlist/schema";

import { seedSuggestion } from "./suggestion";

function only<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) {
    throw new Error("footprint insert returned no row");
  }
  return row;
}

export interface UserFootprint {
  strategyId: string;
  strategyVersionId: string;
  // Removes the shared suggestion the sighting points at; the user's own rows go with the user.
  cleanup: () => Promise<void>;
}

async function seedAuthRows(db: Database, userId: string, tag: string, at: Date): Promise<void> {
  await db.insert(session).values({
    id: `session-${tag}`,
    token: `token-${tag}`,
    expiresAt: new Date(at.getTime() + 60_000),
    updatedAt: at,
    ipAddress: "203.0.113.7",
    userAgent: "footprint",
    userId,
  });
  await db.insert(account).values({
    id: `account-${tag}`,
    accountId: userId,
    providerId: "credential",
    password: `hash-${tag}`,
    updatedAt: at,
    userId,
  });
}

// One row in every table that holds a user's data, inserted directly: the
// LGPD export and deletion tests (docs/adr/0027) need breadth, not realistic
// payloads, so jsonb columns carry placeholders no reader parses here.
// `withAuthRows: false` leaves `session` and `account` alone, for a user who
// already signed up for real and must keep a working password.
export async function seedUserFootprint(
  db: Database,
  owner: ScopedUser,
  { withAuthRows = true }: { withAuthRows?: boolean } = {},
): Promise<UserFootprint> {
  const userId = owner.id;
  const tag = crypto.randomUUID();
  const at = new Date();

  if (withAuthRows) {
    await seedAuthRows(db, userId, tag, at);
  }
  await db.insert(termsAcceptances).values({ userId, termsVersion: "footprint" });
  const [profile] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
  await db
    .insert(invites)
    .values({
      email: profile?.email ?? `${tag}@example.com`,
      consumedAt: at,
      consumedByUserId: userId,
    })
    .onConflictDoNothing();
  await db.insert(accessLog).values({ userId, event: "portfolio_read" });
  await db.insert(preferences).values({ userId });
  await db.insert(watchlistItems).values({ userId, ticker: "PETR4" });
  await db
    .insert(lessonProgress)
    .values({ userId, lessonId: "what-is-an-option", lessonVersion: 1, bestCorrect: 3, total: 4 });
  // Its own underlying per footprint, on a session older than any test's and a horizon no
  // scoring run reaches, so the shared suggestion never shows up in another test's reads.
  const seen = await seedSuggestion(
    db,
    tickerSchema.parse(`FP${tag.replace(/-/g, "").slice(0, 6).toUpperCase()}`),
    "2000-01-03",
    "2099-12-18",
  );
  await db.insert(suggestionSightings).values({ userId, suggestionId: seen.id });
  await db.insert(aiSettings).values({
    userId,
    modelFamilies: { signal: "haiku" },
    apiKeyCiphertext: encryptApiKey(
      "sk-ant-footprint-0123456789abcdef",
      readBetterAuthSecret(),
      userId,
    ),
    apiKeyLast4: "cdef",
    apiKeyUpdatedAt: at,
  });

  await db.insert(forexSettings).values({
    userId,
    pairs: ["EURUSD"],
    twelveDataKeyCiphertext: sealProviderKey(
      "footprint0123456789abcd",
      readBetterAuthSecret(),
      userId,
      "twelve_data",
    ),
    twelveDataKeyLast4: "abcd",
    twelveDataKeyUpdatedAt: at,
    accountCurrency: "EUR",
    capitalMinor: 1_000_000,
    riskFraction: "0.01",
    leverage: "20",
    slippagePips: "0.3",
    spreadPips: "1.2",
    pairOverrides: { EURUSD: { spreadPips: "0.9" } },
    enabledStrategies: ["fx-trend-sma-50-200"],
  });
  await db.insert(forexCandles).values({
    userId,
    source: "twelve_data",
    pair: "EURUSD",
    time: new Date("2026-12-01T22:00:00Z"),
    midOpen: "1.08",
    midHigh: "1.09",
    midLow: "1.07",
    midClose: "1.085",
  });
  await db.insert(forexInstrumentSpecs).values({
    userId,
    pair: "EURUSD",
    pipSize: "0.0001",
    displayPrecision: 5,
    minimumTradeSize: "1",
    marginRate: "0.0333",
    fetchedAt: at,
  });
  await db.insert(forexProviderCalls).values({
    userId,
    source: "twelve_data",
    credits: 1,
    calledAt: at,
  });
  await db.insert(forexBackfillState).values({
    userId,
    source: "twelve_data",
    pair: "EURUSD",
    exhaustedBefore: new Date("2026-12-01T22:00:00Z"),
    checkedAt: at,
  });
  await db.insert(forexBacktestSummaries).values({
    userId,
    strategyId: "fx-trend-sma-50-200",
    pair: "EURUSD",
    source: "twelve_data",
    definitionDigest: `digest-${tag}`,
    settingsDigest: `digest-${tag}`,
    periodFrom: "2026-01-02",
    periodTo: "2026-09-25",
    dataThrough: at,
    summary: {
      period: { from: "2026-01-02", to: "2026-09-25" },
      dataThrough: at.toISOString(),
      config: {
        capitalMinor: 1_000_000,
        currency: "USD",
        fraction: "0.02",
        spreadPips: "1",
        slippagePips: "0.5",
        swapRatesGiven: true,
      },
      metrics: {
        sessions: 180,
        operations: 4,
        totalReturn: "0.04",
        cagr: "0.08",
        maxDrawdown: "0.03",
        sharpe: "1.1",
        winRate: "0.5",
        profitFactor: "1.5",
        exposure: "0.5",
        stopOuts: 1,
        spread: { currency: "USD", minorUnits: 400 },
        slippage: { currency: "USD", minorUnits: 100 },
        swap: { currency: "USD", minorUnits: -150 },
      },
      walkForward: [],
      operations: 4,
      missedEntries: 0,
      notes: [],
    } as never,
    engineVersion: "footprint",
  });
  await db.insert(forexSummaryRateLimit).values({
    userId,
    windowStart: at,
    count: 1,
  });
  const fixtureIdea = await buildFixtureIdea({ strategyId: `footprint-${tag}` });
  const forexIdea = only(
    await db
      .insert(forexIdeas)
      .values({
        userId,
        strategyId: fixtureIdea.strategyId,
        definition: fixtureIdea.definition,
        definitionDigest: fixtureIdea.definitionDigest,
        pair: fixtureIdea.pair,
        timeframe: fixtureIdea.timeframe,
        side: fixtureIdea.side,
        signalAt: new Date(fixtureIdea.signalAt),
        signalSession: fixtureIdea.signalSession,
        signalBar: fixtureIdea.signalBar,
        source: fixtureIdea.source,
        settings: fixtureIdea.settings,
        signal: fixtureIdea.signal,
        pricing: fixtureIdea.pricing,
        pricingBrl: fixtureIdea.pricingBrl,
        timeLimitBars: fixtureIdea.timeLimit.bars,
        timeLimitEndSession: fixtureIdea.timeLimit.endSession,
        timeLimitEndAt: new Date(fixtureIdea.timeLimit.endAt),
        engineVersion: fixtureIdea.engineVersion,
      })
      .returning({ id: forexIdeas.id }),
  );
  await db.insert(forexIdeaScores).values({
    ideaId: forexIdea.id,
    userId,
    outcome: "not_filled",
    missedReason: "conflicting_sides",
    engineVersion: fixtureIdea.engineVersion,
  });

  const strategy = only(
    await db
      .insert(strategies)
      .values({ userId, name: `footprint-${tag}`, visibility: "shared" })
      .returning({ id: strategies.id }),
  );
  const version = only(
    await db
      .insert(strategyVersions)
      .values({
        strategyId: strategy.id,
        versionNumber: 1,
        definition: {} as never,
        definitionDigest: tag,
      })
      .returning({ id: strategyVersions.id }),
  );
  const strategyId = strategy.id;
  const strategyVersionId = version.id;

  const reevaluation = only(
    await db
      .insert(signalReevaluations)
      .values({ userId, strategyId, session: "2026-09-25", status: "applied" })
      .returning({ id: signalReevaluations.id }),
  );
  const signal = only(
    await db
      .insert(signals)
      .values({
        userId,
        strategyId,
        strategyVersionId,
        ticker: "PETR4",
        timeframe: "1d",
        session: "2026-09-25",
        at,
        kind: "entry",
        indicators: [],
        reevaluationId: reevaluation.id,
      })
      .returning({ id: signals.id }),
  );
  // A superseded row pointing at the re-evaluation, so account deletion is
  // proven over the links a real re-evaluation leaves (docs/adr/0047).
  await db.insert(evaluations).values([
    {
      userId,
      strategyId,
      strategyVersionId,
      ticker: "PETR4",
      session: "2026-09-25",
      at,
      outcome: "no_signal",
      supersededBy: reevaluation.id,
    },
    {
      userId,
      strategyId,
      strategyVersionId,
      ticker: "PETR4",
      session: "2026-09-25",
      at,
      outcome: "signal",
      reevaluationId: reevaluation.id,
    },
  ]);

  const contemplated = only(
    await db
      .insert(contemplatedOperations)
      .values({
        userId,
        structureId: "stock",
        underlying: "PETR4",
        legs: [],
        session: "2026-09-25",
        netPremiumCentavos: 0,
      })
      .returning({ id: contemplatedOperations.id }),
  );
  await db
    .insert(riskProfiles)
    .values({ userId, declaredCapital: 10_000_000, limits: {} as never });
  const portfolio = only(
    await db
      .insert(portfolios)
      .values({ userId, kind: "real", name: "Real" })
      .returning({ id: portfolios.id }),
  );
  await db
    .insert(portfolios)
    .values({ userId, kind: "paper", name: "Footprint", startingCashCentavos: 5_000_000 });
  const operation = only(
    await db
      .insert(operations)
      .values({
        userId,
        portfolioId: portfolio.id,
        underlying: "PETR4",
        status: "open",
        openedAt: "2026-09-25",
      })
      .returning({ id: operations.id }),
  );
  await db.insert(fills).values({
    userId,
    portfolioId: portfolio.id,
    ticker: "PETR4",
    assetClass: "stock",
    side: "buy",
    quantity: 100,
    price: "30.00",
    session: "2026-09-25",
    source: "manual",
    operationId: operation.id,
  });
  const [typedFill] = await db
    .select({ id: fills.id })
    .from(fills)
    .where(eq(fills.operationId, operation.id));
  await db.insert(fillImportLinks).values([
    { userId, importKey: `footprint-linked-${userId}`, fillId: typedFill?.id ?? null },
    { userId, importKey: `footprint-deleted-${userId}`, fillId: null },
  ]);
  await db.insert(cashEntries).values({
    userId,
    portfolioId: portfolio.id,
    ticker: "PETR4",
    kind: "dividend",
    creditedOn: "2026-09-25",
    quantity: 100,
    amountPerShare: "0.47",
    amountCentavos: 4700,
    institution: "XP",
    importKey: `footprint-${userId}`,
  });
  const planRules = only(
    await db
      .insert(operationPlanRules)
      .values({
        userId,
        contemplatedOperationId: contemplated.id,
        recipeId: "footprint",
        rules: {
          recipeId: "footprint",
          summary: "footprint",
          exitRules: [{ rule: { kind: "days_before_expiry", businessDays: 5 }, session: null }],
          roll: { applies: false, session: null },
        } as never,
        operationId: operation.id,
      })
      .returning({ id: operationPlanRules.id }),
  );
  await db.insert(planSignals).values({
    userId,
    operationPlanRulesId: planRules.id,
    operationId: operation.id,
    kind: "expiry_near",
    session: "2026-09-25",
    at: new Date("2026-09-25T20:00:00.000Z"),
  });
  await db.insert(rebalanceTargets).values({
    userId,
    portfolioId: portfolio.id,
    assets: [{ ticker: "PETR4", weight: "1.000000" }],
    cashWeight: "0",
    calendar: "annual",
    minimumTradeCentavos: 0,
    mode: "sell_and_buy",
    lots: "round_lot_and_fractional",
  });
  await db.insert(rebalanceProposals).values({
    userId,
    portfolioId: portfolio.id,
    session: "2026-09-25",
    trigger: "calendar",
    proposal: {},
    engineVersion: "footprint",
  });

  await db.insert(backtestRuns).values({
    userId,
    strategyId,
    strategyVersionId,
    structure: {} as never,
    universe: ["PETR4"],
    periodFrom: "2026-01-02",
    periodTo: "2026-09-25",
    initialCapital: 10_000_000,
    costModel: {} as never,
    riskProfile: {} as never,
    limits: "enforce",
    seed: 1,
    configDigest: tag,
  });

  const decisionBase = {
    userId,
    kind: "enter",
    inputs: {} as never,
    rationale: "footprint",
    confidence: "0.5",
    horizon: "2099-01-01",
    costModel: {} as never,
  };
  const signalDecision = only(
    await db
      .insert(decisions)
      .values({ ...decisionBase, originKind: "signal", signalId: signal.id, strategyVersionId })
      .returning({ id: decisions.id }),
  );
  await db.insert(decisions).values({
    ...decisionBase,
    originKind: "contemplated_operation",
    contemplatedOperationId: contemplated.id,
  });
  await db.insert(decisions).values({
    ...decisionBase,
    kind: "hold",
    originKind: "held_operation",
    operationId: operation.id,
  });
  await db.insert(decisionScores).values({
    userId,
    decisionId: signalDecision.id,
    unscorableReason: "footprint",
    engineVersion: "footprint",
  });
  const analysisRequest = only(
    await db
      .insert(analysisRequests)
      .values({
        userId,
        subjectKind: "signal",
        subjectId: signal.id,
        inputs: { subject: "signal", facts: {} },
        promptVersion: "footprint",
        model: "footprint",
      })
      .returning({ id: analysisRequests.id }),
  );
  await db.insert(analysisResults).values({
    userId,
    requestId: analysisRequest.id,
    outcome: "failed",
    reason: { kind: "api_error", status: null },
  });
  const scoredRequest = only(
    await db
      .insert(analysisRequests)
      .values({
        userId,
        subjectKind: "signal",
        subjectId: signal.id,
        inputs: { subject: "signal", facts: {} },
        promptVersion: "footprint",
        model: "footprint",
      })
      .returning({ id: analysisRequests.id }),
  );
  await db.insert(analysisResults).values({
    userId,
    requestId: scoredRequest.id,
    outcome: "accepted",
    output: {
      thesis: "footprint",
      counterThesis: "footprint",
      keyRisks: ["footprint"],
      maxLoss: "footprint",
      breakEvens: "footprint",
      invalidation: ["footprint"],
      confidence: { level: "low", justification: "footprint" },
      inputsCited: ["footprint"],
      outlook: null,
    },
    claim: { kind: "close_above", instrument: "PETR4", level: decimalStringSchema.parse("30") },
    claimConfidence: "0.6",
    horizon: "2026-09-10",
  });
  await db.insert(analysisScores).values({
    userId,
    requestId: scoredRequest.id,
    unscorableReason: "footprint",
    engineVersion: "footprint",
  });

  const researchRequest = only(
    await db
      .insert(analysisRequests)
      .values({
        userId,
        subjectKind: "research",
        subjectId: `footprint-${tag}`,
        inputs: { subject: "research", facts: { ideas: [] } },
        promptVersion: "research@1",
        model: "footprint",
      })
      .returning({ id: analysisRequests.id }),
  );
  await db.insert(analysisResults).values({
    userId,
    requestId: researchRequest.id,
    outcome: "accepted",
    output: {
      overview: "footprint",
      ideas: [
        {
          idea: "ideas.0",
          verdict: "enter",
          justification: "footprint",
          alerts: [],
          inputsCited: ["ideas.0"],
        },
      ],
    },
  });
  const research = only(
    await db
      .insert(suggestionResearches)
      .values({
        userId,
        analysisRequestId: researchRequest.id,
        newestClose: "2026-09-25",
        sessionsLooked: 3,
        candidates: 1,
        dropped: { unpriced: 0, expires_too_soon: 0, exceeds_capital: 0, not_evaluable: 0 },
        usingDefaultProfile: true,
      })
      .returning({ id: suggestionResearches.id }),
  );
  const researchIdea = only(
    await db
      .insert(researchIdeas)
      .values({
        researchId: research.id,
        userId,
        position: 0,
        underlying: "PETR4",
        recipeId: "footprint",
        foundOn: "2026-09-24",
        newestClose: "2026-09-25",
        sessionsToExpiry: 10,
        legs: [] as never,
        pricing: {} as never,
        reading: {} as never,
        engineAlerts: [],
        verdict: "enter",
        justification: "footprint",
        aiAlerts: [],
        inputsCited: ["ideas.0"],
        claim: { kind: "operation_pnl_positive" },
        horizon: "2026-10-09",
      })
      .returning({ id: researchIdeas.id }),
  );
  await db.insert(researchIdeaScores).values({
    userId,
    ideaId: researchIdea.id,
    unscorableReason: "footprint",
    engineVersion: "footprint",
  });
  await db.insert(decisions).values({
    ...decisionBase,
    originKind: "research_idea",
    researchIdeaId: researchIdea.id,
  });

  const forexResearchRequest = only(
    await db
      .insert(analysisRequests)
      .values({
        userId,
        subjectKind: "forex_research",
        subjectId: `footprint-${tag}`,
        inputs: { subject: "forex_research", facts: { ideas: [] } },
        promptVersion: "forex-research@1",
        model: "footprint",
      })
      .returning({ id: analysisRequests.id }),
  );
  await db.insert(analysisResults).values({
    userId,
    requestId: forexResearchRequest.id,
    outcome: "accepted",
    output: {
      overview: "footprint",
      ideas: [
        {
          idea: "ideas.0",
          verdict: "enter",
          justification: "footprint",
          alerts: [],
          inputsCited: ["ideas.0"],
        },
      ],
    },
  });
  await db.insert(forexIdeaVerdicts).values({
    userId,
    analysisRequestId: forexResearchRequest.id,
    ideaId: forexIdea.id,
    position: 0,
    verdict: "enter",
    justification: "footprint",
    alerts: [],
    inputsCited: ["ideas.0"],
  });

  const conversation = only(
    await db
      .insert(chatConversations)
      .values({
        userId,
        subjectKind: "draft_operation",
        subjectTicker: "PETR4",
        subjectDraft: {
          legs: [{ role: "stock", side: "buy", ticker: "PETR4", quantity: 100 }] as never,
          recipeId: null,
        },
        title: "footprint",
      })
      .returning({ id: chatConversations.id }),
  );
  const usage = only(
    await db
      .insert(chatUsage)
      .values({ userId, status: "answered", model: "footprint", modelReplies: 1, webSearches: 1 })
      .returning({ id: chatUsage.id }),
  );
  await db.insert(chatExchanges).values({
    userId,
    conversationId: conversation.id,
    usageId: usage.id,
    position: 0,
    question: "footprint",
    status: "answered",
    reply: "footprint",
    webSearches: [{ query: "footprint", sources: [] }],
    assumedPrices: [
      { ticker: "PETR4", price: decimalStringSchema.parse("38.2"), origin: "typed", close: null },
    ],
    promptVersion: "footprint",
    modelOptionId: "footprint",
    effort: "high",
  });

  return { strategyId, strategyVersionId, cleanup: seen.cleanup };
}
