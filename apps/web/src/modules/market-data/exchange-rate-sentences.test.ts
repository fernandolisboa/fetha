import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { exchangeRateReadingThresholds as thresholds, type ExchangeRateLevel } from "@fetha/engine";
import { describe, expect, it } from "vitest";

import {
  distanceFrom,
  howSentences,
  levelsNearestFirst,
  missingTrendSentence,
  recordSentences,
  trendSentences,
  turnsSentence,
  zonePositionSentence,
  zoneSentence,
} from "./exchange-rate-sentences";

const rate = (value: string) => decimalStringSchema.parse(value);

const level = (overrides: Partial<ExchangeRateLevel> = {}): ExchangeRateLevel => ({
  role: "support",
  rate: rate("5.1000"),
  low: rate("5.0900"),
  high: rate("5.1100"),
  turns: 3,
  firstTurn: sessionDateSchema.parse("2026-10-01"),
  lastTurn: sessionDateSchema.parse("2026-12-10"),
  test: null,
  ...overrides,
});

describe("trendSentences", () => {
  it.each([
    [
      "up",
      "Alta",
      "A PTAX está acima da média de 50 cotações, e essa média está acima da média de 200.",
    ],
    [
      "down",
      "Baixa",
      "A PTAX está abaixo da média de 50 cotações, e essa média está abaixo da média de 200.",
    ],
    [
      "sideways",
      "Sem tendência clara",
      "A PTAX e as médias de 50 e de 200 cotações não apontam para o mesmo lado.",
    ],
  ] as const)("says why the trend is %s", (trend, label, reason) => {
    expect(trendSentences({ trend, thresholds })).toEqual({ label, reason });
  });

  it("has no sentence without a trend, and says how many rates it takes", () => {
    expect(trendSentences({ trend: null, thresholds })).toBeNull();
    expect(missingTrendSentence({ thresholds })).toBe(
      "A tendência precisa de 200 cotações, e ainda não há tantas.",
    );
  });
});

describe("distanceFrom", () => {
  it.each([
    ["5.0000", "4.8960", "PTAX 2,08% abaixo da média"],
    ["5.0000", "5.1040", "PTAX 2,08% acima da média"],
    ["5.0000", "5.0000", "PTAX igual à média"],
    ["5.0000", "5.0001", "PTAX menos de 0,01% acima da média"],
    ["5.0000", "4.9999", "PTAX menos de 0,01% abaixo da média"],
    ["5.0000", "5.0005", "PTAX 0,01% acima da média"],
  ])("puts the PTAX against an average of %s at %s: %s", (average, latest, said) => {
    expect(distanceFrom(rate(average), rate(latest))).toBe(said);
  });
});

describe("levelsNearestFirst", () => {
  it("keeps one side, nearest to the rate first", () => {
    const levels = [
      level({ rate: rate("4.8000") }),
      level({ rate: rate("5.1000") }),
      level({ rate: rate("5.6000"), role: "resistance" }),
      level({ rate: rate("5.3000"), role: "resistance" }),
    ];
    const reading = { levels, rate: rate("5.2000") };
    expect(levelsNearestFirst(reading, "support").map((l) => l.rate)).toEqual(["5.1000", "4.8000"]);
    expect(levelsNearestFirst(reading, "resistance").map((l) => l.rate)).toEqual([
      "5.3000",
      "5.6000",
    ]);
    expect(levelsNearestFirst({ levels: [], rate: rate("5.2000") }, "support")).toEqual([]);
  });
});

describe("the sentences of a level", () => {
  it("writes a zone, or one rate when its turns met exactly", () => {
    expect(zoneSentence(level())).toBe("Faixa de R$ 5,0900 a R$ 5,1100");
    expect(zoneSentence(level({ low: rate("5.1000"), high: rate("5.1000") }))).toBe(
      "Faixa em R$ 5,1000",
    );
  });

  it("says how often the rate turned there and when last", () => {
    expect(turnsSentence(level())).toBe(
      "A cotação mudou de direção ali 3 vezes, a última em 10/12/2026.",
    );
  });

  it.each([
    ["5.1100", null, "A PTAX está dentro dessa faixa."],
    ["5.0900", null, "A PTAX está dentro dessa faixa."],
    ["5.1101", null, null],
    ["5.0899", null, null],
    ["5.1000", "support_test", "A última PTAX entrou nessa faixa."],
  ] as const)("places a PTAX of %s (test %s)", (latest, test, said) => {
    expect(zonePositionSentence(level({ test }), rate(latest))).toBe(said);
  });
});

describe("recordSentences", () => {
  it.each([
    ["USDBRL", /tendência de alta do dólar.*Pode ser acaso.*desde 2017/],
    ["EURBRL", /Com o euro, a tendência de alta também não mostrou vantagem/],
  ] as const)("says what the rules showed on %s", (pair, own) => {
    const text = recordSentences(pair).join(" ");
    expect(text).toContain("todas as cotações PTAX de 1999 a 2026");
    expect(text).toContain("nenhuma vantagem que desse para distinguir do acaso");
    expect(text).toMatch(own);
    expect(text).toMatch(/Use as linhas para se situar, não como previsão\.$/);
    for (const sentence of recordSentences(pair)) expect(sentence.length).toBeLessThanOrEqual(200);
  });
});

describe("howSentences", () => {
  it("takes its numbers from the engine's thresholds", () => {
    const text = howSentences({ thresholds }).join(" ");
    expect(text).toContain("20, 50 ou 200");
    expect(text).toContain("pelo menos 2 vezes");
    expect(text).toContain("últimas 120 cotações");
    expect(text).toContain("5 cotações depois");
    expect(text).toContain("um número só por dia");
  });
});
