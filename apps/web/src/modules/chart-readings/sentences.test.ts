import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import {
  chartOutcomeThresholds,
  chartReadingKinds,
  chartReadingThresholds,
  type ChartOutcome,
  type ChartReadings,
} from "@fetha/engine";

import { ChartReadingsPanel } from "./components/chart-readings-panel";
import { TrackRecordGrid, TrackRecordVerdictLine } from "./components/track-record-table";
import { chartReadingFacts } from "./facts";
import {
  chartReadingItems,
  noticeSentence,
  priceJumpSentence,
  rateText,
  readingQuestion,
} from "./sentences";

const price = (value: string) => decimalStringSchema.parse(value);
const session = (value: string) => sessionDateSchema.parse(value);
const point = (date: string, value: string) => ({ session: session(date), price: price(value) });
const plain = (text: string) => text.replaceAll("\u00a0", " ");

function readings(overrides: Partial<ChartReadings> = {}): ChartReadings {
  return {
    ticker: tickerSchema.parse("TEST3"),
    session: session("2026-12-21"),
    close: price("38.50"),
    lookback: { from: session("2026-06-01"), sessions: 120, candles: 120 },
    swings: [],
    levels: [],
    breakout: null,
    retracement: null,
    figures: [],
    holding: [],
    started: [],
    priceJumps: [],
    thresholds: chartReadingThresholds,
    notes: [],
    provenance: {
      engineVersion: "test",
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: null,
      datasetNotes: [],
    },
    ...overrides,
  };
}

const level = (role: "support" | "resistance", value: string) => ({
  role,
  price: price(value),
  low: price(value),
  high: price(value),
  turns: 2,
  firstTurn: session("2026-08-03"),
  lastTurn: session("2026-10-01"),
  test: null,
});

function figure(kind: ChartReadings["figures"][number]["kind"]) {
  return {
    kind,
    points: [
      point("2026-10-01", "40.00"),
      point("2026-10-20", "35.00"),
      point("2026-11-20", "40.20"),
    ],
    neckline: { from: point("2026-10-20", "35.00"), to: point("2026-12-01", "35.00") },
    confirmedAt: session("2026-12-01"),
  };
}

const items = (overrides: Partial<ChartReadings>) =>
  chartReadingItems(readings(overrides)).map((item) => ({
    ...item,
    sentences: item.sentences.map(plain),
  }));

describe("chartReadingItems", () => {
  it("lists the levels as drawing only, with both kinds' record, when none is tested", () => {
    const [item] = items({
      levels: [level("support", "30.00"), level("resistance", "40.00")],
    });

    expect(item?.state).toBe("drawn");
    expect(item?.kinds).toEqual(["support_test", "resistance_test"]);
    expect(item?.sentences).toEqual([
      "O preço já parou e voltou nestes pontos pelo menos duas vezes nos últimos 120 pregões. Suportes: R$ 30,00. Resistências: R$ 40,00.",
    ]);
  });

  it("adds the sentence of a tested level and keeps only its kind's record", () => {
    const [item] = items({
      levels: [{ ...level("support", "30.00"), test: "support_test" }],
      holding: ["support_test"],
      started: ["support_test"],
    });

    expect(item?.state).toBe("started");
    expect(item?.kinds).toEqual(["support_test"]);
    expect(item?.sentences[1]).toBe(
      "Caiu até o suporte de R$ 30,00 e não fechou abaixo dele. Quem lê gráfico espera alta.",
    );
  });

  it("words a breakout both ways, dropping the volume clause when there is none", () => {
    const up = items({
      breakout: { direction: "up", level: price("38.10"), volumeRatio: price("1.80") },
      holding: ["breakout_up"],
    });
    const down = items({
      breakout: { direction: "down", level: price("30.00"), volumeRatio: null },
      holding: ["breakout_down"],
    });

    expect(up[0]?.state).toBe("holding");
    expect(up[0]?.sentences).toEqual([
      "Fechou acima de R$ 38,10, a máxima dos 20 pregões anteriores, com 1,8 vez a quantidade média negociada. Quem lê gráfico espera que continue subindo.",
    ]);
    expect(down[0]?.sentences).toEqual([
      "Fechou abaixo de R$ 30,00, a mínima dos 20 pregões anteriores. Quem lê gráfico espera que continue caindo.",
    ]);
  });

  it("words a retracement inside and outside its band", () => {
    const retracement = {
      direction: "up" as const,
      start: point("2026-09-01", "30.00"),
      end: point("2026-11-01", "40.00"),
      retraced: price("0.450000"),
      levels: [],
    };

    expect(items({ retracement, holding: ["upswing_retracement"] })[0]?.sentences).toEqual([
      "Subiu de R$ 30,00 a R$ 40,00 e já devolveu 45% dessa alta. Entre 38,2% e 61,8%, quem usa Fibonacci espera que a alta volte.",
    ]);
    const outside = items({
      retracement: { ...retracement, direction: "down", retraced: price("0.200000") },
    });
    expect(outside[0]?.state).toBe("drawn");
    expect(outside[0]?.sentences).toEqual([
      "Caiu de R$ 30,00 a R$ 40,00 e já recuperou 20% dessa queda. A leitura só vale entre 38,2% e 61,8%.",
    ]);
  });

  it("lists the price of every drawn retracement level, which a phone chart does not tag", () => {
    const retracement = {
      direction: "up" as const,
      start: point("2026-09-01", "30.00"),
      end: point("2026-11-01", "40.00"),
      retraced: price("0.450000"),
      levels: [
        { ratio: price("0.382"), price: price("36.18") },
        { ratio: price("0.5"), price: price("35.00") },
        { ratio: price("0.618"), price: price("33.82") },
      ],
    };

    expect(items({ retracement })[0]?.sentences[1]).toBe(
      "Níveis de Fibonacci: 38,2% em R$ 36,18; 50% em R$ 35,00; 61,8% em R$ 33,82.",
    );
  });

  it.each([
    ["head_and_shoulders", "Fez três topos, o do meio mais alto, e em 01/12/2026"],
    ["inverse_head_and_shoulders", "Fez três fundos, o do meio mais baixo, e em 01/12/2026"],
    ["double_top", "Parou duas vezes perto de R$ 40,00 e em 01/12/2026 fechou abaixo"],
    ["double_bottom", "Parou duas vezes perto de R$ 40,00 e em 01/12/2026 fechou acima"],
  ] as const)("words a confirmed %s", (kind, start) => {
    const [item] = items({ figures: [figure(kind)], holding: [kind] });

    expect(item?.sentences[0]?.startsWith(start)).toBe(true);
  });
});

describe("a tested level (#454 review)", () => {
  const zone = (role: "support" | "resistance", test: "support_test" | "resistance_test") => ({
    ...level(role, "10.00"),
    low: price("9.90"),
    high: price("10.03"),
    test,
  });

  it.each([
    [
      "resistance",
      "support_test",
      "Suportes: R$ 10,00.",
      "Caiu até a faixa de suporte de R$ 9,90 a R$ 10,03 e não fechou abaixo dela. Quem lê gráfico espera alta.",
      "testou o suporte de R$ 9,90 a R$ 10,03 e não fechou abaixo",
    ],
    [
      "support",
      "resistance_test",
      "Resistências: R$ 10,00.",
      "Subiu até a faixa de resistência de R$ 9,90 a R$ 10,03 e não fechou acima dela. Quem lê gráfico espera queda.",
      "testou a resistência de R$ 9,90 a R$ 10,03 e não fechou acima",
    ],
  ] as const)(
    "names a %s level that gave a %s by the test, with its zone",
    (role, test, listed, sentence, notice) => {
      const value = readings({ levels: [zone(role, test)], holding: [test] });
      const [item] = items({ levels: [zone(role, test)], holding: [test] });

      expect(item?.sentences[0]?.endsWith(`pregões. ${listed}`)).toBe(true);
      expect(item?.sentences[1]).toBe(sentence);
      expect(plain(noticeSentence(test, value) ?? "")).toBe(notice);
    },
  );

  it("gives one price when the zone's ends format alike", () => {
    const tested = {
      ...zone("support", "support_test"),
      low: price("9.899"),
      high: price("9.901"),
    };
    const value = readings({ levels: [tested] });

    expect(items({ levels: [tested] })[0]?.sentences[1]).toBe(
      "Caiu até o suporte de R$ 9,90 e não fechou abaixo dele. Quem lê gráfico espera alta.",
    );
    expect(plain(noticeSentence("support_test", value) ?? "")).toBe(
      "testou o suporte de R$ 9,90 e não fechou abaixo",
    );
  });
});

describe("the panel's rows (#454 review)", () => {
  it("lists what started, then what holds, then what is only drawn", () => {
    const order = items({
      levels: [level("support", "30.00")],
      breakout: { direction: "up", level: price("38.10"), volumeRatio: null },
      figures: [figure("double_top"), figure("double_bottom")],
      holding: ["breakout_up", "double_bottom"],
      started: ["double_bottom"],
    }).map((item) => [item.name, item.state]);

    expect(order).toEqual([
      ["Fundo duplo", "started"],
      ["Rompimento", "holding"],
      ["Suportes e resistências", "drawn"],
      ["Topo duplo", "drawn"],
    ]);
  });

  it("gives two figures that read the same one row and one chat fact", () => {
    const first = figure("double_top");
    const second = {
      ...first,
      points: [...first.points.slice(0, 2), point("2026-11-25", "40.10")],
    };
    const value = readings({ figures: [first, second] });

    expect(chartReadingItems(value)).toHaveLength(1);
    expect(chartReadingFacts(value, null).readings).toHaveLength(1);
  });

  it("keeps two figures of one kind that read differently, under distinct ids", () => {
    const first = figure("double_top");
    const second = {
      ...first,
      points: [point("2026-10-01", "41.00"), ...first.points.slice(1, 2)],
    };
    const ids = chartReadingItems(readings({ figures: [first, second] })).map((item) => item.id);

    expect(new Set(ids).size).toBe(2);
  });
});

describe("rateText", () => {
  it.each([
    ["0.47", "47,0%"],
    ["0.512", "51,2%"],
    ["1", "100,0%"],
  ])("gives %s one decimal", (rate, text) => {
    expect(rateText(price(rate))).toBe(text);
  });
});

describe("noticeSentence", () => {
  const held = readings({
    levels: [
      { ...level("support", "30.00"), test: "support_test" },
      { ...level("resistance", "40.00"), test: "resistance_test" },
    ],
    breakout: { direction: "up", level: price("38.10"), volumeRatio: null },
    retracement: {
      direction: "up",
      start: point("2026-09-01", "30.00"),
      end: point("2026-11-01", "40.00"),
      retraced: price("0.450000"),
      levels: [],
    },
    figures: chartReadingKinds
      .filter((kind) => kind.includes("double") || kind.includes("head"))
      .map((kind) => figure(kind as ChartReadings["figures"][number]["kind"])),
  });

  it.each([
    ["breakout_up", "rompeu a máxima de 20 pregões (R$ 38,10)"],
    ["breakout_down", "perdeu a mínima de 20 pregões (R$ 38,10)"],
    ["support_test", "testou o suporte de R$ 30,00 e não fechou abaixo"],
    ["resistance_test", "testou a resistência de R$ 40,00 e não fechou acima"],
    ["upswing_retracement", "devolveu 45% da última alta (faixa de Fibonacci)"],
    ["downswing_retracement", "recuperou 45% da última queda (faixa de Fibonacci)"],
    ["head_and_shoulders", "confirmou um ombro-cabeça-ombro em 01/12/2026"],
    ["inverse_head_and_shoulders", "confirmou um ombro-cabeça-ombro invertido em 01/12/2026"],
    ["double_top", "confirmou um topo duplo em 01/12/2026"],
    ["double_bottom", "confirmou um fundo duplo em 01/12/2026"],
  ] as const)("says what %s did", (kind, sentence) => {
    expect(plain(noticeSentence(kind, held) ?? "")).toBe(sentence);
  });

  it("says nothing for a kind the reading carries no fact for", () => {
    expect(noticeSentence("breakout_up", readings())).toBeNull();
  });
});

const outcomes: ChartOutcome[] = chartOutcomeThresholds.horizons.map((horizon) => ({
  kind: "breakout_up",
  direction: "up",
  horizon,
  occurrences: 4,
  sessions: 4,
  verdict: "insufficient_sample",
  statistics: null,
}));

describe("the track record", () => {
  it("never prints a percentage for a sample too small", () => {
    const props = { outcomes, kind: "breakout_up", heading: false } as const;
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(TrackRecordVerdictLine, props),
        createElement(TrackRecordGrid, props),
      ),
    );

    expect(html).toContain("amostra insuficiente");
    expect(html).toContain("Apareceu poucas vezes para medir.");
    expect(html).not.toContain("%");
  });
});

describe("a drawn row's record", () => {
  const holdingOutcomes = {
    tickers: 100,
    fromSession: "2024-01-02",
    toSession: "2026-12-21",
    outcomes,
  };
  const render = (holding: ChartReadings["holding"]) =>
    renderToStaticMarkup(
      createElement(ChartReadingsPanel, {
        readings: readings({
          breakout: { direction: "up", level: price("38.10"), volumeRatio: null },
          holding,
        }),
        outcomes: holdingOutcomes,
      }),
    );

  it("links the list of every technique, with readings or without them", () => {
    const empty = renderToStaticMarkup(
      createElement(ChartReadingsPanel, { readings: null, outcomes: null }),
    );

    for (const html of [render([]), empty]) {
      expect(html).toContain('href="/aprender?ver=tecnicas"');
      expect(html).toContain("Ver todas as técnicas");
    }
  });

  it("keeps the verdict and folds the table away", () => {
    const html = render([]);

    expect(html).toContain("Apareceu poucas vezes para medir.");
    expect(html).toContain("Ver o histórico");
    expect(html).not.toContain("<table");
  });

  it("folds the table of a reading that holds too", () => {
    const html = render(["breakout_up"]);

    expect(html).toContain("Ver o histórico");
    expect(html).not.toContain("<table");
  });

  it("never breaks an amount from its currency on screen", () => {
    expect(render([])).toContain("R$\u00a038,10");
  });
});

describe("readingQuestion", () => {
  it.each([
    ["support_test", "O que os suportes e resistências de PETR4 querem dizer agora?"],
    ["resistance_test", "O que os suportes e resistências de PETR4 querem dizer agora?"],
    ["breakout_up", "PETR4 rompeu a máxima. O que isso quer dizer, e costuma funcionar?"],
    ["breakout_down", "PETR4 perdeu a mínima. O que isso quer dizer, e costuma funcionar?"],
    ["upswing_retracement", "O que o Fibonacci de PETR4 mostra agora, e costuma funcionar?"],
    ["downswing_retracement", "O que o Fibonacci de PETR4 mostra agora, e costuma funcionar?"],
    ["head_and_shoulders", "fez um ombro-cabeça-ombro."],
    ["inverse_head_and_shoulders", "fez um ombro-cabeça-ombro invertido."],
    ["double_top", "fez um topo duplo."],
    ["double_bottom", "fez um fundo duplo."],
  ] as const)("asks about %s", (kind, question) => {
    expect(readingQuestion("PETR4", kind)).toContain(question);
  });
});

describe("the readings panel", () => {
  it("offers one question per reading, when asking is possible", () => {
    const value = readings({
      levels: [level("support", "30.00"), level("resistance", "40.00")],
      figures: [figure("double_top")],
    });
    const asked: string[] = [];
    renderToStaticMarkup(
      createElement(ChartReadingsPanel, {
        readings: value,
        outcomes: null,
        ask: (question: string) => {
          asked.push(question);
          return null;
        },
      }),
    );

    expect(asked).toEqual([
      readingQuestion("TEST3", "support_test"),
      readingQuestion("TEST3", "double_top"),
    ]);
  });

  const render = (value: ChartReadings | null) =>
    renderToStaticMarkup(createElement(ChartReadingsPanel, { readings: value, outcomes: null }));

  it("says why it has nothing to show", () => {
    expect(render(null)).toContain("Não foi possível calcular as leituras.");
    expect(render(readings({ lookback: null }))).toContain("são precisos 175 pregões");
    expect(render(readings())).toContain("Nenhuma leitura no último fechamento.");
  });

  it("warns of an interrupting price jump only", () => {
    const jump = {
      ticker: tickerSchema.parse("TEST3"),
      session: session("2026-11-03"),
      ratio: price("0.500000"),
      interrupts: true,
    };

    expect(priceJumpSentence(jump)).toBe(
      "Em 03/11/2026 o preço abriu valendo 50% do fechamento anterior, e o Fetha não tem o ajuste desse evento. As leituras contam só o que veio depois.",
    );
    expect(render(readings({ priceJumps: [jump] }))).toContain("abriu valendo 50%");
    expect(render(readings({ priceJumps: [{ ...jump, interrupts: false }] }))).not.toContain(
      "abriu valendo",
    );
  });

  it("points at the next nightly run while there is no record", () => {
    const html = render(readings({ levels: [level("support", "30.00")] }));

    expect(html).toContain("O histórico das leituras sai na próxima rodada noturna.");
  });
});
