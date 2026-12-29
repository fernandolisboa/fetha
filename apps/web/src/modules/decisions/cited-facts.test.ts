import { describe, expect, it } from "vitest";
import {
  B3_DEFAULT_COST_MODEL,
  comparators,
  factAt,
  filingTones,
  filingTopics,
  indicatorKinds,
  priceFields,
  riskLimits,
  timeframes,
  type AnalysisFact,
  type AnalysisFacts,
  type Condition,
  type IndicatorSpec,
  type StrategyDefinition,
} from "@fetha/contracts";
import {
  impliedVolatilityLabels,
  momentumLabels,
  noteCodes,
  optionLiquidityLabels,
  priceSources,
  rangeLabels,
  signalKinds,
  trendLabels,
  type AssetReading,
} from "@fetha/engine";

import { catalog, recipes } from "@/modules/strategies";

import {
  backtestRunFacts,
  contemplatedOperationFacts,
  heldOperationFacts,
  researchFacts,
  signalFacts,
  suggestionFacts,
} from "./analysis-facts";
import { citedFact, citedFactLabel } from "./cited-facts";

const INDEX = /^\d+$/;
const RAW_CODE = /_|^[a-z]+([A-Z][a-z0-9]*)+$|^[a-z0-9]+(-[a-z0-9]+)+$/;
const rawWords = new Set<string>([
  ...noteCodes,
  ...riskLimits,
  ...priceSources,
  ...priceFields,
  ...indicatorKinds,
  ...filingTopics,
  ...filingTones,
  ...trendLabels,
  ...momentumLabels,
  ...rangeLabels,
  ...impliedVolatilityLabels,
  ...optionLiquidityLabels,
  ...signalKinds,
  ...comparators.filter((comparator) => /[=!]=/.test(comparator)),
  "stock",
  "call",
  "put",
  "buy",
  "sell",
  "yes",
  "no",
  "condition",
  "price",
  "constant",
  "indicator",
  "compare",
  "and",
  "or",
  "not",
  "roll",
  "moneyness",
  "nearest",
  "delta",
  "big_move",
  "any",
  "D1",
]);

function leaves(fact: AnalysisFact | AnalysisFacts, path: string): string[] {
  if (fact === null || typeof fact === "string") return [path];
  return Object.entries(fact).flatMap(([key, child]) =>
    leaves(child, path === "" ? key : `${path}.${key}`),
  );
}

function assertWorded(facts: AnalysisFacts): void {
  for (const path of leaves(facts, "")) {
    for (const segment of path.split(".").filter((part) => !INDEX.test(part))) {
      expect(citedFactLabel(segment), `no label for ${segment} (${path})`).not.toBe(
        citedFactLabel("unheardOfSegment"),
      );
    }
    const { label, value } = citedFact(facts, path);
    for (const part of label.split(" · ")) {
      expect(part, `raw label at ${path}`).not.toMatch(RAW_CODE);
    }
    const raw = factAt(facts, path);
    if (typeof raw !== "string") continue;
    expect(value, `dropped value at ${path}: ${raw}`).not.toBeNull();
    expect(value, `raw value at ${path}`).not.toMatch(RAW_CODE);
    expect(rawWords.has(value ?? ""), `raw value at ${path}: ${value ?? ""}`).toBe(false);
  }
}

const indicators: IndicatorSpec[] = indicatorKinds.map((kind) => {
  if (kind === "iv_rank") return { kind, lookbackSessions: 252 };
  if (kind === "bollinger_upper" || kind === "bollinger_lower") {
    return { kind, length: 20, deviations: "2" };
  }
  return { kind, length: 14 };
}) as IndicatorSpec[];

const comparisons: Condition[] = [
  ...comparators.map((comparator): Condition => ({
    kind: "compare",
    left: { kind: "indicator", indicator: { kind: "rsi", length: 14 } },
    comparator,
    right: { kind: "constant", value: "30" as never },
  })),
  ...priceFields.map((field): Condition => ({
    kind: "compare",
    left: { kind: "price", field },
    comparator: ">",
    right: { kind: "constant", value: "30" as never },
  })),
];
const [first, ...rest] = comparisons as [Condition, ...Condition[]];

const everyRule: StrategyDefinition = {
  name: "Tudo",
  timeframe: "D1",
  entry: {
    kind: "and",
    conditions: [
      { kind: "or", conditions: [first, ...rest] },
      { kind: "not", condition: first },
    ],
  },
  structureId: "bull-call-spread",
  strikes: [
    { kind: "delta", target: "0.3" as never },
    { kind: "moneyness", percent: "0.05" as never },
    { kind: "nearest", price: "30" as never },
  ],
  expiry: { kind: "business_days", min: 20, max: 60 },
  sizing: { kind: "fixed_fractional", fraction: "0.02" as never },
  exit: [
    { kind: "profit_target", fractionOfPremium: "0.5" as never },
    { kind: "stop_loss", multipleOfMaxLoss: "0.5" as never },
    { kind: "days_before_expiry", businessDays: 5 },
    { kind: "condition", condition: first },
  ],
  adjustments: [
    {
      kind: "roll",
      when: { kind: "days_before_expiry", businessDays: 5 },
      expiry: { kind: "business_days", min: 20, max: 60 },
      strikes: [{ kind: "delta", target: "0.3" as never }],
    },
  ],
};

const definitions: StrategyDefinition[] = [
  everyRule,
  { ...everyRule, sizing: { kind: "fixed_risk", fraction: "0.02" as never } },
  ...recipes.map((recipe) => recipe.definition),
  ...catalog.map(({ structure, defaults }) => ({
    ...everyRule,
    structureId: structure.id,
    strikes: defaults.strikes,
    expiry: defaults.expiry,
  })),
];

const legs = (["stock", "call", "put"] as const).map((role, index) => ({
  role,
  side: index % 2 === 0 ? ("buy" as const) : ("sell" as const),
  ticker: "PETRK310",
  quantity: 100,
}));

const pricing = {
  spot: "31.20",
  riskFreeRate: "0.1065",
  dividendYield: "0",
  netPremium: -12000,
  maxLoss: -12000,
  maxGain: "unbounded",
  breakEvens: ["32.20"],
  greeks: { delta: "1", gamma: "1", theta: "1", vega: "1", rho: "1" },
  legs: priceSources.map((priceSource, index) => ({
    leg: legs[index % legs.length],
    price: "1.90",
    priceSource,
    stale: { session: "2026-10-08" },
    fairValue: "1.85",
    impliedVolatility: "0.312",
    greeks: { delta: "1", gamma: "1", theta: "1", vega: "1", rho: "1" },
  })),
  payoff: [{ underlying: "29.00", pnl: -12000 }],
  limitBreaches: riskLimits.map((limit) => ({ limit })),
  notes: noteCodes.map((code) => ({ code, message: "engine message" })),
} as never;

const readings = indicators.map((indicator) => ({ indicator, value: "31.00" as never }));

function reading(index: number): AssetReading {
  const pick = <T>(values: readonly T[]) => values[index % values.length];
  return {
    trend: { label: pick(trendLabels) },
    momentum: { label: pick(momentumLabels) },
    range: { label: pick(rangeLabels) },
    impliedVolatility: { label: pick(impliedVolatilityLabels) },
    options: { label: pick(optionLiquidityLabels), tradedSeries: 3 },
  } as unknown as AssetReading;
}

const metrics = {
  sessions: 935,
  operations: 42,
  totalReturn: "0.184",
  cagr: "0.0462",
  maxDrawdown: "-0.213",
  sharpe: "0.38",
  winRate: "0.4286",
  profitFactor: "1.21",
  exposure: "0.385",
  fees: 124000,
  taxes: 231000,
  slippage: 0,
} as never;

const session = "2026-10-09" as never;

describe("cited facts of every fact builder", () => {
  it("words a signal, with its readings and pricing", () => {
    assertWorded(
      signalFacts({
        session,
        kind: "entry",
        ticker: "PETR4",
        timeframe: "D1",
        indicators: readings,
        rule: null,
        proposal: { legs: [], pricing },
      }),
    );
  });

  it("words a signal, for every rule of every definition", () => {
    for (const [index, definition] of definitions.entries()) {
      for (const rule of [...definition.exit, ...definition.adjustments]) {
        assertWorded(
          signalFacts({
            session,
            kind: signalKinds[index % signalKinds.length] ?? "entry",
            ticker: "PETR4",
            timeframe: timeframes[index % timeframes.length] ?? "D1",
            indicators: [],
            rule,
            proposal: null,
          }),
        );
      }
    }
  });

  it("words a contemplated and a held operation", () => {
    assertWorded(
      contemplatedOperationFacts({
        session,
        structure: "Trava de alta com calls",
        underlying: "PETR4",
        pricing,
      }),
    );
    assertWorded(
      heldOperationFacts({
        session,
        underlying: "PETR4",
        openedAt: session,
        expiry: session,
        legs: legs.map((leg) => ({ ...leg, entryPrice: "1.20" })) as never,
        pricing,
      }),
    );
  });

  it("words a suggestion and a research of every recipe", () => {
    for (const [index, recipe] of recipes.entries()) {
      const { expectedMove, ivRegime, definition } = recipe;
      const shown = { expectedMove, ivRegime, entry: definition.entry, exit: definition.exit };
      assertWorded(
        suggestionFacts({
          session,
          expiry: session,
          underlying: "PETR4",
          structure: "Collar",
          recipe: shown,
          reading: reading(index),
          close: "31.20" as never,
          indicators: readings,
          pricing,
        }),
      );
      assertWorded(
        researchFacts({
          newestClose: session,
          ideas: [
            {
              underlying: "PETR4",
              structure: "Collar",
              foundOn: session,
              ruleHolds: index % 2 === 0,
              expiry: session,
              sessionsToExpiry: 20,
              recipe: shown,
              reading: reading(index),
              engineAlerts: [
                "rule_no_longer_holds",
                "near_expiry",
                ...riskLimits.map((limit) => `limit_breach:${limit}`),
              ],
              pricing,
              trackRecord: { claimed: 2, held: 1, scored: 2, averagePnl: 100 as never },
              filings: filingTopics.map((topic, position) => ({
                deliveredOn: session,
                topic,
                tone: filingTones[position % filingTones.length] ?? "neutral",
                summary: "A empresa publicou um comunicado.",
              })),
              providerNews: [{ publishedOn: session, title: "Título", sentiment: "0.2" as never }],
            },
          ],
        }),
      );
    }
  });

  it("still words the news tone that analyses stored before 2026-12-29 may cite", () => {
    expect(citedFactLabel("ideas.0.newsTone.averageTone")).toBe("Tom das notícias · Tom médio");
  });

  it("words a backtest run of every definition", () => {
    for (const strategy of definitions) {
      assertWorded(
        backtestRunFacts({
          period: { from: session, to: session },
          timeframe: strategy.timeframe,
          universe: ["PETR4"],
          initialCapital: 1_000_000 as never,
          costModel: B3_DEFAULT_COST_MODEL,
          strategy,
          metrics,
          walkForward: [{ from: session, to: session, metrics }] as never,
          counts: { operations: 1, missedEntries: 0, limitBreaches: 0 },
          notes: [...noteCodes],
        }),
      );
    }
  });
});
