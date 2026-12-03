import { engine } from "@fetha/engine";
import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";

import { e2eFundamentalsRows } from "./e2e-seed";
import { minAverageDailyTradedValue } from "./ranking-settings";
import { parseSnapshot, rankingView } from "./ranking-view";

describe("e2eFundamentalsRows", () => {
  it("reconciles every fixture's amounts with its stated ratios at six decimals", () => {
    const snapshot = parseSnapshot(e2eFundamentalsRows("2026-12-02", "PETR4"));
    if (!snapshot) throw new Error("the seed's readings must parse");

    for (const { reading } of snapshot.companies) {
      if (reading.earningsYield !== null) {
        if (reading.ebit === null || reading.enterpriseValue === null) {
          throw new Error("earningsYield is set but ebit or enterpriseValue is missing");
        }
        expect(
          new Decimal(reading.ebit).div(reading.enterpriseValue).toDecimalPlaces(6).toString(),
        ).toBe(reading.earningsYield);
      }
      if (reading.returnOnCapital !== null) {
        if (reading.ebit === null || reading.capitalEmployed === null) {
          throw new Error("returnOnCapital is set but ebit or capitalEmployed is missing");
        }
        expect(
          new Decimal(reading.ebit).div(reading.capitalEmployed).toDecimalPlaces(6).toString(),
        ).toBe(reading.returnOnCapital);
      }
      if (reading.evToEbit !== null) {
        if (reading.ebit === null || reading.enterpriseValue === null) {
          throw new Error("evToEbit is set but ebit or enterpriseValue is missing");
        }
        expect(
          new Decimal(reading.enterpriseValue).div(reading.ebit).toDecimalPlaces(6).toString(),
        ).toBe(reading.evToEbit);
      }
    }
  });

  it("ranks three companies in a different order under each ranking and leaves the bank out", async () => {
    const snapshot = parseSnapshot(e2eFundamentalsRows("2026-12-02", "PETR4"));
    if (!snapshot) throw new Error("the seed's readings must parse");
    const ranking = await engine.rankCompanies({
      companies: snapshot.companies.map((company) => company.reading),
      spec: {
        minAverageDailyTradedValue: minAverageDailyTradedValue("1000000"),
        excludeUtilities: true,
      },
    });
    if (!ranking.ok) throw new Error("the seed must rank");

    const order = (by: "magic" | "valor" | "qualidade") =>
      rankingView(snapshot, ranking.value, { order: by, limit: null }).ranked.map(
        (row) => row.ticker,
      );
    expect(order("magic")).toEqual(["PETR4", "FTHA3", "FTHB3"]);
    expect(order("valor")).toEqual(["FTHA3", "PETR4", "FTHB3"]);
    expect(order("qualidade")).toEqual(["PETR4", "FTHB3", "FTHA3"]);
    expect(ranking.value.excluded).toEqual([{ company: "90000000000353", reason: "financial" }]);
  });
});
