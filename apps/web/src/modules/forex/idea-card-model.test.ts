import { describe, expect, it } from "vitest";
import { forexDefaults } from "@fetha/engine";
import type { DecimalString, MinorUnits } from "@fetha/contracts";

import { createReplayForexProvider } from "./e2e-forex-replay";
import { findForexIdea, type ForexIdeaFound } from "./find-forex-ideas";
import { forexIdeaCardModel } from "./idea-card-model";
import { buildForexView } from "./forex-view";
import type { ForexHourlyBar, ForexPair } from "./forex-types";
import { forexStrategyById } from "./strategy-catalog";

const until = new Date("2026-12-02T22:00:00Z");
const clock = new Date("2026-12-03T05:30:00Z");

async function replayHours(pair: ForexPair, count: number): Promise<ForexHourlyBar[]> {
  const result = await createReplayForexProvider("twelve_data", "a".repeat(32)).hourlyBars(
    pair,
    { kind: "newest", count },
    clock,
  );
  if (result.kind !== "ok") throw new Error("test setup: replay failed");
  return result.value;
}

async function realIdea(): Promise<ForexIdeaFound> {
  const hourly = new Map<ForexPair, ForexHourlyBar[]>([
    ["EURJPY", await replayHours("EURJPY", 5000)],
    ["USDJPY", await replayHours("USDJPY", 200)],
  ]);
  const view = buildForexView({
    pair: "EURJPY",
    timeframe: "D1",
    until,
    source: "twelve_data",
    accountCurrency: "USD",
    hourly,
  });
  const trend = forexStrategyById("fx-trend-sma-50-200");
  if (!trend) throw new Error("test setup: no trend strategy");
  const result = await findForexIdea(
    {
      pair: "EURJPY",
      strategyId: trend.id,
      definition: trend.definition,
      timeframe: "D1",
      view,
      instrument: { pair: "EURJPY", spreadPips: "1" as DecimalString },
      hasSpread: true,
      account: { currency: "USD" },
      capitalMinor: 1_000_000 as MinorUnits,
      riskFraction: "0.02" as DecimalString,
      slippagePips: forexDefaults.slippagePips as DecimalString,
    },
    until.toISOString(),
  );
  if (result.kind !== "idea") throw new Error(`test setup: expected an idea, got ${result.kind}`);
  return result;
}

// `realIdea()`'s strategy has no target; a target-bearing idea is cloned from its pricing with
// hand-picked risk/reward so `rewardToRisk` is an exact, known ratio (docs/adr/0090 section 6,
// item 3): reward 2x the risk, as `fx-bollinger-rsi-revert`'s target/stop exits would price one.
async function targetBearingIdea(): Promise<ForexIdeaFound> {
  const base = await realIdea();
  return {
    ...base,
    strategyId: "fx-bollinger-rsi-revert",
    pricing: {
      ...base.pricing,
      target: "150.500" as DecimalString,
      targetPips: "50.0" as DecimalString,
      risk: { currency: "USD", minorUnits: 20_000 as MinorUnits },
      reward: { currency: "USD", minorUnits: 40_000 as MinorUnits },
      rewardToRisk: "2" as DecimalString,
    },
  };
}

describe("forexIdeaCardModel", () => {
  it("every figure on the card is read from the engine fixture, not recomputed", async () => {
    const idea = await realIdea();
    const model = forexIdeaCardModel(idea, "documented", "Tendência: cruzamento de médias 50/200", {
      status: "not_needed",
    });

    expect(model.title).toBe("Compra EUR/JPY");
    expect(model.evidence).toBe("documented");
    expect(model.figures.risk).toContain(
      String(Math.abs(idea.pricing.risk?.minorUnits ?? 0)).slice(0, 2),
    );
    expect(model.levels.entry.price.replace(",", ".")).toBe(idea.pricing.entry);
    expect(model.levels.stop.price.replace(",", ".")).toBe(idea.pricing.stop);
    expect(model.size.units).toBe(new Intl.NumberFormat("pt-BR").format(idea.pricing.units));
    expect(model.size.lots).toBe(
      new Intl.NumberFormat("pt-BR", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(Number(idea.pricing.lots)),
    );
    expect(model.costs.slippagePips).toContain("0,5");
    // The trend's long side has no target (opposite_signal + stop only).
    expect(model.figures.reward).toBe("sem alvo");
    expect(model.levels.target).toBeNull();
    expect(model.levels.noTargetNote).not.toBeNull();
    expect(model.sentence).toContain("Compra EUR/JPY");
    expect(model.sentence).toContain("sem alvo");
    expect(model.brl).toEqual({ status: "not_needed" });
  });

  it("formats rewardToRisk as a bare ratio, not a percentage", async () => {
    const idea = await targetBearingIdea();
    const model = forexIdeaCardModel(idea, "weak", "Reversão à média: Bollinger + RSI", {
      status: "not_needed",
    });

    expect(model.figures.rewardToRisk).toBe("2,00");
    expect(model.figures.rewardToRisk).not.toContain("%");
  });

  it("shows the BRL risk with its PTAX rate and date when present", async () => {
    const idea = await realIdea();
    const model = forexIdeaCardModel(idea, "documented", "x", {
      status: "ok",
      risk: { currency: "BRL", minorUnits: 27150 as MinorUnits },
      rate: "5.43000" as DecimalString,
      asOf: "2026-12-02",
      stale: false,
    });

    expect(model.brl).toMatchObject({ status: "ok", stale: false });
    if (model.brl.status !== "ok") return;
    // PTAX shown at four decimals (docs/adr/0090 section 7's "PTAX 5,4300"), never the engine's
    // own wider scale verbatim.
    expect(model.brl.ptax).toEqual({ rate: "5,4300", date: "02/12/2026" });
    expect(model.brl.text).toContain("5,4300");
    expect(model.brl.text).toContain("02/12/2026");
  });

  it("shows the BRL amount alone, with no PTAX clause, when the pair is quoted in BRL already", async () => {
    const idea = await realIdea();
    const model = forexIdeaCardModel(idea, "documented", "x", {
      status: "ok",
      risk: { currency: "BRL", minorUnits: 27150 as MinorUnits },
      stale: false,
    });

    expect(model.brl).toMatchObject({ status: "ok", stale: false });
    if (model.brl.status !== "ok") return;
    expect(model.brl.text).not.toContain("PTAX");
  });

  it("flags a stale BRL conversion and shows 'no PTAX' when missing", async () => {
    const idea = await realIdea();
    const stale = forexIdeaCardModel(idea, "documented", "x", {
      status: "ok",
      risk: { currency: "BRL", minorUnits: 27150 as MinorUnits },
      rate: "5.43000" as DecimalString,
      asOf: "2026-12-02",
      stale: true,
    });
    expect(stale.brl).toMatchObject({ status: "ok", stale: true });
    if (stale.brl.status !== "ok") return;
    expect(stale.brl.text).toContain("desatualizada");

    const missing = forexIdeaCardModel(idea, "documented", "x", { status: "missing" });
    expect(missing.brl).toEqual({ status: "missing", text: "R$ —, sem PTAX" });
  });

  it("carries only the BRL amount in the sentence's parenthesis, never the PTAX clause nested inside it", async () => {
    const idea = await realIdea();
    const model = forexIdeaCardModel(idea, "documented", "x", {
      status: "ok",
      risk: { currency: "BRL", minorUnits: 102_820 as MinorUnits },
      rate: "5.15750" as DecimalString,
      asOf: "2026-09-18",
      stale: true,
    });

    expect(model.sentence).toContain("(R$ 1.028,20)");
    expect(model.sentence).not.toContain("PTAX");
    expect(model.sentence).not.toContain("))");
  });

  it("formats the leverage figure as a whole number when it is one, else two decimals", async () => {
    const idea = await realIdea();
    const whole = forexIdeaCardModel(
      {
        ...idea,
        pricing: {
          ...idea.pricing,
          margin: { ...idea.pricing.margin, leverage: "30" as DecimalString },
        },
      },
      "documented",
      "x",
      { status: "not_needed" },
    );
    expect(whole.size.margin.leverage).toBe("30");

    const fractional = forexIdeaCardModel(
      {
        ...idea,
        pricing: {
          ...idea.pricing,
          margin: { ...idea.pricing.margin, leverage: "25.5" as DecimalString },
        },
      },
      "documented",
      "x",
      { status: "not_needed" },
    );
    expect(fractional.size.margin.leverage).toBe("25,50");
  });

  it("flags a Twelve Data idea with no swap rates so the costs line can say so, not just the detail", async () => {
    const idea = await realIdea();
    const model = forexIdeaCardModel(
      {
        ...idea,
        pricing: {
          ...idea.pricing,
          swapPerNight: null,
          notes: [...idea.pricing.notes, { code: "swap_not_modeled", message: "" }],
        },
      },
      "documented",
      "x",
      { status: "not_needed" },
    );
    expect(model.costs.swapNotModeled).toBe(true);
  });

  it("formats indicator readings with a decimal comma at the engine's own scale", async () => {
    const idea = await realIdea();
    const model = forexIdeaCardModel(idea, "documented", "x", { status: "not_needed" });
    for (const reading of model.details.indicators) {
      expect(reading.value).not.toContain(".");
    }
  });

  it("splits the time limit into a body-font label and a mono date", async () => {
    const idea = await realIdea();
    const model = forexIdeaCardModel(idea, "documented", "x", { status: "not_needed" });
    expect(model.costs.timeLimitLabel).toBe("Limite de tempo: encerra até");
    expect(model.costs.timeLimitDate).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
  });
});
