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
    expect(model.brl.text).toContain("5,43000");
    expect(model.brl.text).toContain("02/12/2026");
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
});
