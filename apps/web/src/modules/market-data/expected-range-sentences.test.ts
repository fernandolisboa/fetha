import { decimalStringSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { aheadSessions, expectedRange, implied } from "./expected-range.fixtures";
import {
  bandText,
  horizonHeading,
  howSentences,
  missingSentence,
  optionsSentences,
  recordPeriod,
  recordRows,
  untilDate,
  volatilityText,
} from "./expected-range-sentences";

const decimal = (value: string) => decimalStringSchema.parse(value);

describe("the expected range's sentences", () => {
  it("writes a range in reais, two decimals for an asset and four for a PTAX", () => {
    const [narrow] = expectedRange().horizons[0]?.bands ?? [];
    if (!narrow) throw new Error("no band");

    expect(bandText(narrow, "asset")).toBe("R$ 36,50 a R$ 39,50");
    expect(bandText(narrow, "exchange_rate")).toBe("R$ 36,5000 a R$ 39,5000");
  });

  it.each([
    ["0.2449", "24,5%"],
    ["0.3", "30,0%"],
    ["0.12345", "12,3%"],
  ])("writes a volatility of %s with one decimal", (fraction, text) => {
    expect(volatilityText(decimal(fraction))).toBe(text);
  });

  it("dates an asset's horizon from the calendar ahead, and never a PTAX's", () => {
    expect(horizonHeading(5, "asset")).toBe("Em 5 sessões");
    expect(horizonHeading(5, "exchange_rate")).toBe("Em 5 cotações");
    expect(untilDate(5, aheadSessions, "asset")).toBe("até 08/01/2027");
    expect(untilDate(5, [], "asset")).toBeNull();
    expect(untilDate(5, aheadSessions, "exchange_rate")).toBeNull();
  });

  it.each([
    ["higher", "o preço oscile mais do que vem oscilando", "em 70% das vezes"],
    ["similar", "continue oscilando mais ou menos como vem oscilando", "em 42% das vezes"],
    ["lower", "o preço oscile menos do que vem oscilando", "só em 19% das vezes"],
  ] as const)("says what %s implied volatility was followed by", (comparison, expects, share) => {
    const found = optionsSentences(expectedRange({ implied: implied(comparison) }));

    expect(found?.sentences[0]).toContain(expects);
    expect(found?.sentences[0]).toContain(
      "volatilidade implícita de 30,0% ao ano, contra 24,5% de volatilidade recente",
    );
    expect(found?.sentences[1]).toContain(share);
    expect(found?.session).toBeNull();
    expect(found?.sentences.join(" ")).not.toMatch(/car[oa]s?\b|barat/);
  });

  it("names the implied volatility's session when it is an earlier one", () => {
    const found = optionsSentences(expectedRange({ implied: implied("higher", "2026-12-18") }));

    expect(found?.session).toBe("As duas volatilidades desta comparação são de 18/12/2026.");
    expect(optionsSentences(expectedRange({ implied: null }))).toBeNull();
  });

  it("writes the record in whole percents, half up, with none where it was not measured", () => {
    expect(recordRows(expectedRange(), "asset")).toEqual([
      { horizon: "5 sessões", shares: ["68%", "94%"] },
      { horizon: "10 sessões", shares: ["69%", "93%"] },
      { horizon: "20 sessões", shares: null },
    ]);
    expect(recordPeriod(expectedRange(), "PETR4", "asset")).toBe(
      "Com que frequência PETR4 terminou dentro da faixa, de 01/03/2017 a 20/11/2026",
    );
    expect(recordPeriod(expectedRange(), "USD/BRL", "exchange_rate")).toContain(
      "a cotação de USD/BRL",
    );
    const unmeasured = expectedRange().horizons.map((horizon) => ({ ...horizon, record: null }));
    expect(recordPeriod(expectedRange({ horizons: unmeasured }), "PETR4", "asset")).toBeNull();
  });

  it("says what is missing with the engine's own numbers", () => {
    const range = expectedRange({ price: null, volatility: null, session: null });

    expect(missingSentence(range, "asset")).toContain(
      "pelo menos 80 variações diárias nas últimas 100 sessões",
    );
    expect(missingSentence(range, "exchange_rate")).toContain("nas últimas 100 cotações");
  });

  it("explains the calculation from the thresholds, dividends only for an asset", () => {
    const asset = howSentences(expectedRange(), "asset").join(" ");
    const rate = howSentences(expectedRange(), "exchange_rate").join(" ");

    expect(asset).toContain("últimas 100 variações diárias");
    expect(asset).toContain("RiskMetrics, 0,94");
    expect(asset).toContain("1 desvio padrão e a larga, de 2");
    expect(asset).toContain("5, 10 ou 20 sessões depois");
    expect(rate).toContain("5, 10 ou 20 cotações depois");
    expect(rate).toContain("do número de cotações");
    expect(rate).not.toContain("sessões");
    expect(asset).toContain("menos de 10 períodos que não se sobrepõem");
    expect(asset).toContain("dividendos ou JCP");
    expect(rate).not.toContain("dividendos");
  });
});
