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
import { TrackRecordTable } from "./components/track-record-table";
import { chartReadingItems, noticeSentence, priceJumpSentence, readingQuestion } from "./sentences";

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
    const html = renderToStaticMarkup(
      createElement(TrackRecordTable, { outcomes, kind: "breakout_up", heading: false }),
    );

    expect(html).toContain("amostra insuficiente");
    expect(html).toContain("Apareceu poucas vezes para medir.");
    expect(html).not.toContain("%");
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

    expect(priceJumpSentence(jump)).toContain("Em 03/11/2026 o preço abriu a 50% do fechamento");
    expect(render(readings({ priceJumps: [jump] }))).toContain("abriu a 50%");
    expect(render(readings({ priceJumps: [{ ...jump, interrupts: false }] }))).not.toContain(
      "abriu a",
    );
  });

  it("points at the next nightly run while there is no record", () => {
    const html = render(readings({ levels: [level("support", "30.00")] }));

    expect(html).toContain("O histórico das leituras sai na próxima rodada noturna.");
  });
});
