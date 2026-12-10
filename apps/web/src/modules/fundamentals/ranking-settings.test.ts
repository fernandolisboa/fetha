import { describe, expect, it } from "vitest";

import {
  defaultRankingSettings,
  minAverageDailyTradedValue,
  rankingHref,
  rankingSettingsFrom,
  topLimit,
} from "./ranking-settings";

describe("rankingSettingsFrom", () => {
  it("falls back to the Magic Formula, the top 30, R$ 1 million a day and no utilities", () => {
    expect(rankingSettingsFrom({})).toEqual(defaultRankingSettings);
    expect(defaultRankingSettings).toEqual({
      order: "magic",
      top: "30",
      liquidity: "1000000",
      includeUtilities: false,
    });
  });

  it("reads every control from the URL", () => {
    expect(
      rankingSettingsFrom({
        aba: "fundamentos",
        ordem: "qualidade",
        top: "todas",
        liquidez: "0",
        utilidades: "incluir",
      }),
    ).toEqual({ order: "qualidade", top: "todas", liquidity: "0", includeUtilities: true });
  });

  it("falls back per field on anything it does not know", () => {
    expect(
      rankingSettingsFrom({
        ordem: "dividendos",
        top: "1000",
        liquidez: ["0", "500000"],
        utilidades: "sim",
      }),
    ).toEqual(defaultRankingSettings);
    expect(rankingSettingsFrom({ ordem: "valor", top: "-1" })).toEqual({
      ...defaultRankingSettings,
      order: "valor",
    });
  });
});

describe("rankingHref", () => {
  it("leaves the defaults out of the link", () => {
    expect(rankingHref(defaultRankingSettings)).toBe("/?aba=fundamentos");
  });

  it("round-trips every non-default control", () => {
    const settings = {
      order: "valor",
      top: "50",
      liquidity: "10000000",
      includeUtilities: true,
    } as const;
    const href = rankingHref(settings);
    expect(href).toBe("/?aba=fundamentos&ordem=valor&top=50&liquidez=10000000&utilidades=incluir");
    const params = Object.fromEntries(new URL(href, "https://fetha.test").searchParams);
    expect(rankingSettingsFrom(params)).toEqual(settings);
  });
});

describe("minAverageDailyTradedValue", () => {
  it("turns reais per day into the engine's centavos", () => {
    expect(minAverageDailyTradedValue("1000000")).toBe(100_000_000);
    expect(minAverageDailyTradedValue("0")).toBe(0);
  });
});

describe("topLimit", () => {
  it("is a number of rows, or no limit for all", () => {
    expect(topLimit("20")).toBe(20);
    expect(topLimit("todas")).toBeNull();
  });
});
