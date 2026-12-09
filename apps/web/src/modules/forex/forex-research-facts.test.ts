import { describe, expect, it } from "vitest";
import type {
  AnalysisFacts,
  DecimalString,
  ForexAccountCurrency,
  ForexBacktestSummary,
  MinorUnits,
} from "@fetha/contracts";

import { buildFixtureIdea } from "./forex-idea-test-support";
import type { ForexIdeaRecordRow, StoredForexIdeaRow } from "./forex-ideas-repository";
import { forexResearchFacts, type ForexResearchIdeaFactsInput } from "./forex-research-facts";
import type { ForexPairReading } from "./pair-reading";

const decimal = (value: string): DecimalString => value as DecimalString;

async function fixtureIdea(
  overrides: { strategyId?: string; signalAt?: string } = {},
): Promise<StoredForexIdeaRow> {
  const idea = await buildFixtureIdea({
    strategyId: overrides.strategyId ?? "fx-trend-sma-50-200",
    signalAt: overrides.signalAt,
  });
  return { ...idea, id: "fixture-idea-id", createdAt: new Date("2026-01-07T00:00:00Z") };
}

function accountMoney(minorUnits: number, currency: ForexAccountCurrency = "USD") {
  return { currency, minorUnits: minorUnits as MinorUnits };
}

function fixtureSummary(dataThrough: string): ForexBacktestSummary {
  return {
    period: { from: "2026-01-01", to: "2026-01-06" },
    dataThrough,
    config: {
      capitalMinor: 1_000_000 as MinorUnits,
      currency: "USD",
      fraction: decimal("0.02"),
      spreadPips: decimal("1"),
      slippagePips: decimal("0"),
      swapRatesGiven: false,
    },
    metrics: {
      sessions: 10,
      operations: 3,
      totalReturn: decimal("0.05"),
      cagr: decimal("0.1"),
      maxDrawdown: decimal("0.02"),
      sharpe: decimal("1.1"),
      winRate: decimal("0.6"),
      profitFactor: decimal("1.5"),
      exposure: decimal("0.3"),
      stopOuts: 0,
      spread: accountMoney(500),
      slippage: accountMoney(0),
      swap: accountMoney(-200),
    },
    walkForward: [],
    operations: 3,
    missedEntries: 0,
    notes: ["swap_not_modeled"],
  };
}

function fixtureRecordRow(overrides: Partial<ForexIdeaRecordRow> = {}): ForexIdeaRecordRow {
  return {
    strategyId: "fx-trend-sma-50-200",
    currency: "USD",
    scored: 5,
    notFilled: 0,
    unscorable: 0,
    closedByReason: { stop: 2, target: 1, condition: 0, time: 2, stop_out: 0 },
    pnlMinorSum: 15_000,
    pnlMinorAverage: 3_000,
    ...overrides,
  };
}

function inputOf(
  idea: StoredForexIdeaRow,
  overrides: Partial<Omit<ForexResearchIdeaFactsInput, "idea">> = {},
): ForexResearchIdeaFactsInput {
  return { idea, reading: null, summary: null, record: [], ...overrides };
}

type IdeaFacts = AnalysisFacts & {
  pair: string;
  side: string;
  strategyId: string;
  backtestSummary: unknown;
  reading: unknown;
  record: unknown;
};

function firstIdea(facts: AnalysisFacts): IdeaFacts {
  const ideas = facts.ideas as IdeaFacts[];
  const [first] = ideas;
  if (first === undefined) throw new Error("expected at least one idea");
  return first;
}

describe("forexResearchFacts", () => {
  it("builds one entry per idea, in the given order", async () => {
    const first = await fixtureIdea();
    const second = { ...(await fixtureIdea()), pair: "GBPUSD" as StoredForexIdeaRow["pair"] };
    const result = forexResearchFacts({ ideas: [inputOf(first), inputOf(second)] });
    const ideas = result.facts.ideas as IdeaFacts[];
    expect(ideas.map((entry) => entry.pair)).toEqual(["EUR/USD", "GBP/USD"]);
  });

  it("sends the strategy id, evidence and rendered rules from the catalog, not the idea's own snapshot", async () => {
    const idea = await fixtureIdea();
    const result = forexResearchFacts({ ideas: [inputOf(idea)] });
    const first = firstIdea(result.facts);
    expect(first.strategyId).toBe("fx-trend-sma-50-200");
    expect(first.evidence).toBe("evidência documentada");
    expect(first.rules).not.toBeNull();
  });

  it("caps at 20 ideas even when given more", async () => {
    const idea = await fixtureIdea();
    const result = forexResearchFacts({
      ideas: Array.from({ length: 25 }, () => inputOf(idea)),
    });
    expect((result.facts.ideas as unknown[]).length).toBe(20);
    expect(result.ideaIds.length).toBe(20);
  });

  it("drops an idea whose strategy id the catalog no longer has, and its id along with it", async () => {
    const idea = await fixtureIdea();
    const unknown = { ...idea, id: "unknown-idea-id", strategyId: "no-such-strategy" };
    const result = forexResearchFacts({ ideas: [inputOf(idea), inputOf(unknown)] });
    expect((result.facts.ideas as unknown[]).length).toBe(1);
    expect(result.ideaIds).toEqual([idea.id]);
  });

  it("returns ideaIds in the same order and count as facts.ideas, from one source", async () => {
    const first = { ...(await fixtureIdea()), id: "idea-a" };
    const unknown = { ...(await fixtureIdea()), id: "idea-b", strategyId: "no-such-strategy" };
    const second = { ...(await fixtureIdea()), id: "idea-c" };
    const result = forexResearchFacts({
      ideas: [inputOf(first), inputOf(unknown), inputOf(second)],
    });
    expect(result.ideaIds).toEqual(["idea-a", "idea-c"]);
    expect((result.facts.ideas as unknown[]).length).toBe(result.ideaIds.length);
  });

  describe("the backtest summary cut", () => {
    it("sends the summary when its dataThrough is at or before the idea's signal bar", async () => {
      const idea = await fixtureIdea();
      const onTime = fixtureSummary(idea.signalAt);
      const result = forexResearchFacts({ ideas: [inputOf(idea, { summary: onTime })] });
      expect(firstIdea(result.facts).backtestSummary).not.toBeNull();
    });

    it("drops the summary when its dataThrough is after the idea's signal bar", async () => {
      const idea = await fixtureIdea();
      const later = new Date(Date.parse(idea.signalAt) + 86_400_000).toISOString();
      const stale = fixtureSummary(later);
      const result = forexResearchFacts({ ideas: [inputOf(idea, { summary: stale })] });
      expect(firstIdea(result.facts).backtestSummary).toBeNull();
    });

    it("sends null with no stored summary", async () => {
      const idea = await fixtureIdea();
      const result = forexResearchFacts({ ideas: [inputOf(idea, { summary: null })] });
      expect(firstIdea(result.facts).backtestSummary).toBeNull();
    });
  });

  describe("the record cut", () => {
    it("reflects only the rows the loader already cut at the idea's signal_at", async () => {
      const idea = await fixtureIdea();
      const cutRows = [fixtureRecordRow({ scored: 2, pnlMinorSum: 1_000, pnlMinorAverage: 500 })];
      const result = forexResearchFacts({ ideas: [inputOf(idea, { record: cutRows })] });
      const record = firstIdea(result.facts).record as { scored: string }[];
      expect(record).toEqual([expect.objectContaining({ scored: "2" })]);
    });

    it("sends null when the strategy has no scored rows yet", async () => {
      const idea = await fixtureIdea();
      const result = forexResearchFacts({ ideas: [inputOf(idea, { record: [] })] });
      expect(firstIdea(result.facts).record).toBeNull();
    });
  });

  describe("the reading", () => {
    it("sends null when there is none, reflects it when there is", async () => {
      const idea = await fixtureIdea();
      const withoutReading = forexResearchFacts({ ideas: [inputOf(idea, { reading: null })] });
      expect(firstIdea(withoutReading.facts).reading).toBeNull();

      const reading: ForexPairReading = {
        session: idea.signalSession,
        close: idea.signalBar.close,
        trend: { label: "up", smaShort: decimal("1.1"), smaLong: decimal("1.0") },
        momentum: { label: "neutral", rsi: decimal("55") },
        atr: decimal("0.0020"),
        atrPips: decimal("20"),
      };
      const withReading = forexResearchFacts({ ideas: [inputOf(idea, { reading })] });
      expect(firstIdea(withReading.facts).reading).toEqual({
        trend: "up",
        momentum: "neutral",
        atrPips: "20,0 pips",
      });
    });
  });

  it("never sends the capital, the risk fraction, slippage or any BRL figure", async () => {
    const idea = await fixtureIdea();
    const withBrl: StoredForexIdeaRow = {
      ...idea,
      pricingBrl: {
        status: "ok",
        risk: { currency: "BRL", minorUnits: 135_750 as MinorUnits },
        rate: decimal("5.4300"),
        asOf: "2026-01-06",
        stale: false,
      },
    };
    const result = forexResearchFacts({
      ideas: [inputOf(withBrl, { summary: fixtureSummary(withBrl.signalAt) })],
    });
    const sent = JSON.stringify(result.facts);

    expect(sent).not.toContain("R$");
    expect(sent).not.toContain("1357,50");
    expect(sent).not.toContain("1.357,50");
    expect(sent).not.toContain("5,4300");
    expect(sent).not.toContain(idea.settings.capitalMinor.toString());
    expect(sent).not.toContain(idea.settings.fraction);
    expect(sent).not.toContain(idea.id);
    expect(sent).not.toContain("slippagePips");
  });
});
