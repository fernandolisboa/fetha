import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { exchangeRateValuationGaps, exchangeRateValuationThresholds } from "@fetha/engine";
import { describe, expect, it } from "vitest";

import { newYorkFedNotice } from "./dollar-record";
import {
  averageSentence,
  chartDescription,
  dollarRecordSentences,
  followedRows,
  lagSentence,
  highestSentence,
  interestSentences,
  lowestSentence,
  missingValuationSentence,
  recentSentence,
  sinceStartSentence,
  sinceStartStandsSentence,
  valuationHowSentences,
  verdictSentence,
} from "./exchange-rate-valuation-sentences";
import { marketDataStrings } from "./strings";
import {
  interestReading,
  realReading,
  recentStanding,
  standing,
  valuation,
} from "./valuation.fixtures";

const figure = (value: string) => decimalStringSchema.parse(value);
const withAll = (over: Parameters<typeof standing>[0]) => ({
  ...realReading,
  all: standing(over),
});
const BANNED = /deve subir|compre|venda o|preço justo|valor justo/i;

describe("the verdict", () => {
  it.each([
    ["expensive", "Caro em relação ao próprio histórico"],
    ["middle", "Nem caro nem barato em relação ao próprio histórico"],
    ["cheap", "Barato em relação ao próprio histórico"],
  ] as const)("says %s in words", (verdict, said) => {
    expect(verdictSentence(withAll({ verdict }))).toBe(said);
  });
});

describe("the comparison since 1999", () => {
  it("gives whole percents and the average in the index month's money", () => {
    expect(sinceStartSentence(realReading)).toBe(
      "Descontada a inflação do Brasil e dos Estados Unidos, está mais alto que em 85% dos meses " +
        "desde janeiro de 1999 e 28% acima da média desse período. Essa média é de R$ 4,41, a " +
        "preços de setembro de 2026.",
    );
  });

  it.each([
    ["1", "mais alto que em todos os meses desde janeiro de 1999"],
    ["0", "mais baixo que em todos os meses desde janeiro de 1999"],
    ["0.9970", "mais alto que em 99% dos meses desde"],
    ["0.0030", "mais alto que em 1% dos meses desde"],
  ])("words a share of %s", (shareBelow, said) => {
    expect(sinceStartStandsSentence(withAll({ shareBelow: figure(shareBelow) }))).toContain(said);
  });

  it.each([
    ["-0.2000", "20% abaixo da média"],
    ["0.0000", "igual à média desse período"],
    ["0.0030", "menos de 1% acima da média"],
    ["-0.0030", "menos de 1% abaixo da média"],
  ])("words a distance of %s from the average", (distance, said) => {
    expect(sinceStartStandsSentence(withAll({ distance: figure(distance) }))).toContain(said);
  });

  it("names the average of a period by its own months", () => {
    expect(averageSentence(recentStanding(), "2026-09-01")).toBe(
      "A média de outubro de 2016 a setembro de 2026, a preços de setembro de 2026, é R$ 5,03.",
    );
  });
});

describe("the comparison over the last ten years", () => {
  it("agrees with the longer one", () => {
    expect(recentSentence(realReading, "relative")).toBe(
      "Nos últimos 10 anos, também: mais alto que em 76% dos meses e 12% acima da média.",
    );
    expect(recentSentence(realReading, "named")).toBe(
      "De outubro de 2016 a setembro de 2026, também: mais alto que em 76% dos meses e 12% " +
        "acima da média.",
    );
  });

  it.each([
    ["middle", "estaria no meio"],
    ["cheap", "estaria barato"],
  ] as const)("says when it would read %s instead", (verdict, said) => {
    const real = { ...realReading, recent: recentStanding({ verdict }) };

    expect(recentSentence(real, "relative")).toBe(
      `Olhando só os últimos 10 anos, a resposta muda: ${said}, mais alto que em 76% dos meses ` +
        "e 12% acima da média.",
    );
    expect(recentSentence(real, "named")).toContain(
      "Olhando só de outubro de 2016 a setembro de 2026, a resposta muda",
    );
  });

  it("says it would be expensive when the longer period does not", () => {
    const real = { ...withAll({ verdict: "middle" }), recent: recentStanding() };
    expect(recentSentence(real, "relative")).toContain("a resposta muda: estaria caro");
  });

  it("is left out with fewer months", () => {
    expect(recentSentence({ ...realReading, recent: null }, "relative")).toBeNull();
  });
});

describe("the history", () => {
  it("names the highest and lowest months", () => {
    expect(highestSentence(realReading)).toBe("Mais alto, corrigido: R$ 7,39 em outubro de 2002.");
    expect(lowestSentence(realReading)).toBe("Mais baixo, corrigido: R$ 2,43 em julho de 2011.");
  });

  it("carries the reading in the chart's description", () => {
    const description = chartDescription(realReading);
    for (const said of [
      "O dólar mês a mês, corrigido pela inflação.",
      "a preços de setembro de 2026",
      verdictSentence(realReading),
      "85% dos meses",
      "R$ 7,39",
      "R$ 2,43",
    ]) {
      expect(description).toContain(said);
    }
  });
});

describe("why there is no comparison", () => {
  it.each(exchangeRateValuationGaps.filter((gap) => gap !== "rate_too_old"))(
    "says %s in a sentence of its own",
    (gap) => {
      expect(missingValuationSentence(gap, "2026-12-23")).toBe(
        marketDataStrings.ptBR.exchangeRate.valuation.missing[gap],
      );
    },
  );

  it("dates the PTAX that is too old to read", () => {
    expect(missingValuationSentence("rate_too_old", "2026-12-04")).toBe(
      "A última PTAX guardada é de 04/12/2026, antiga demais para dizer se o dólar está caro hoje.",
    );
  });

  it("tells a missing index from a failed calculation", () => {
    expect(missingValuationSentence("no_index", null)).toContain("próxima atualização da noite");
    expect(missingValuationSentence(null, null)).toBe("Não foi possível fazer essa conta agora.");
  });
});

describe("the dollar or the CDI", () => {
  const said = (over: Partial<typeof interestReading> = {}) =>
    interestSentences({ ...interestReading, ...over }, 12);
  const change = (value: string, rate: string) => ({
    change: figure(value),
    rate: figure(rate),
  });

  it("says what the dollar must do to tie", () => {
    expect(said()).toEqual({
      rates: "Em 12 meses, o CDI paga 13,65% e o dólar aplicado nos Estados Unidos paga 4,29%.",
      invested: "Para empatar, o dólar precisa subir 8,98% e chegar a R$ 6,16.",
      idle: "Dólar parado, sem render nada, precisa subir 13,65% e chegar a R$ 6,43.",
      basis: "Pelas taxas de 22/12/2026, supondo que não mudem.",
      excluded: "Sem contar impostos, taxas nem a diferença entre compra e venda.",
    });
  });

  it("says how far it may fall when the US pays more", () => {
    const found = said({
      breakEven: {
        invested: change("-0.012300", "5.5872"),
        idle: change("-0.004000", "5.6342"),
      },
    });

    expect(found.invested).toBe("O dólar pode cair até 1,23%, para R$ 5,59, e ainda empata.");
    expect(found.idle).toBe(
      "Dólar parado, sem render nada, pode cair até 0,4%, para R$ 5,63, e ainda empata.",
    );
  });

  it("says it only has to stay when the rates cancel out", () => {
    const found = said({
      breakEven: { invested: change("0.000000", "5.6568"), idle: change("0.000001", "5.6568") },
    });

    expect(found.invested).toBe("Para empatar, basta o dólar ficar onde está.");
    expect(found.idle).toBe("Dólar parado, sem render nada, só precisa ficar onde está.");
  });

  it("dates each rate when their dates differ", () => {
    const found = said({
      foreign: { ...interestReading.foreign, date: sessionDateSchema.parse("2026-12-21") },
    });

    expect(found.basis).toBe(
      "Pelo CDI de 22/12/2026 e pela taxa americana de 21/12/2026, supondo que não mudem.",
    );
  });
});

describe("the record", () => {
  it("says what ADR-0104 measured", () => {
    expect(Object.values(dollarRecordSentences())).toEqual([
      "Caro não quer dizer que vai cair.",
      "Medimos mês a mês, de 2004 a 2026: 12 meses depois de estar caro, o dólar tinha subido em " +
        "43% das vezes; depois de estar no meio, em 69%; depois de estar barato, em 47%.",
      "São poucos períodos, e essas diferenças podem ser acaso.",
      "Ele pode ficar caro por anos: de agosto de 2019 a novembro de 2026, estava caro no fim " +
        "de 85 dos 88 meses.",
      "De 1999 a 2026, o dólar aplicado nos Estados Unidos rendeu mais que o CDI em 38% dos " +
        "períodos de 12 meses, e essas vezes vieram agrupadas, como de 2011 a 2014.",
      "Use para saber onde o dólar está, não para adivinhar para onde vai.",
    ]);
  });

  it("sets the same shares as rows for the screen", () => {
    expect(followedRows()).toEqual({
      lead: "Com que frequência o dólar estava mais alto 12 meses depois, medindo mês a mês de 2004 a 2026:",
      rows: [
        { label: "Depois de caro", value: "43%" },
        { label: "Depois de ficar no meio", value: "69%" },
        { label: "Depois de barato", value: "47%" },
      ],
    });
  });

  it("explains the calculation, with the index's lag when there is an index", () => {
    const sentences = valuationHowSentences(valuation).join(" ");
    expect(sentences).toContain("Ele sai com cerca de três meses de atraso.");
    expect(sentences).toContain(lagSentence(realReading));
    expect(lagSentence(realReading)).toBe(
      "A inflação depois de setembro de 2026 ainda não entra na conta, o que faz o dólar parecer " +
        "um pouco mais caro, em média de 1% a 2%.",
    );
    expect(sentences).toContain("A comparação começa em janeiro de 1999");
    expect(
      valuationHowSentences({ real: null, thresholds: exchangeRateValuationThresholds }).join(" "),
    ).not.toContain("A inflação depois");
  });

  it("carries the New York Fed's notice as its terms word it", () => {
    const { beforeDomain, domain, afterDomain } = newYorkFedNotice;
    expect(`${beforeDomain}${domain}${afterDomain}`).toBe(
      "The EFFR is subject to the Terms of Use posted at newyorkfed.org. The New York Fed is " +
        "not responsible for publication of the EFFR by Fetha, does not sanction or endorse any " +
        "particular republication, and has no liability for your use.",
    );
  });

  it("promises no direction and never calls the average a fair price", () => {
    const { valuation: words } = marketDataStrings.ptBR.exchangeRate;
    const everything = [
      ...Object.values(dollarRecordSentences()),
      ...valuationHowSentences(valuation),
      sinceStartSentence(realReading),
      ...Object.values(interestSentences(interestReading, 12)),
      ...Object.values(words.verdict),
    ].join(" ");
    expect(everything).not.toMatch(BANNED);
  });
});
