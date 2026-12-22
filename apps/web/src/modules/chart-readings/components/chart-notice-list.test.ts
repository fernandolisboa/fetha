import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import type { ChartReadings } from "@fetha/engine";

import type { ChartNotice } from "../queries";
import { ChartNoticeList } from "./chart-notice-list";

const session = sessionDateSchema.parse("2026-12-21");

function notice(index: number, verdict: ChartNotice["verdict"] = "no_difference"): ChartNotice {
  const ticker = tickerSchema.parse(`TST${String.fromCharCode(65 + index)}3`);
  const reading = {
    ticker,
    breakout: { direction: "up", level: decimalStringSchema.parse("38.10"), volumeRatio: null },
    thresholds: { breakoutSessions: 20 },
  } as ChartReadings;
  return { ticker, kind: "breakout_up", isNew: false, reading, verdict };
}

const render = (notices: ChartNotice[], unread = 0, read = notices.length) =>
  renderToStaticMarkup(createElement(ChartNoticeList, { session, notices, unread, read }));

describe("ChartNoticeList", () => {
  it("links each row to its figure and to a question carrying only the kind", () => {
    const html = render([notice(0)]);

    expect(html).toContain('href="/ativos/TSTA3?perguntar=breakout_up"');
    expect(html).toContain('href="/ativos/TSTA3#leituras"');
    expect(html).toContain("Fechamento de 21/12/2026. Não é indicação de compra ou venda.");
    expect(html).toContain("R$\u00a038,10");
  });

  it("shows six rows and keeps the rest behind a trigger that offers both ways", () => {
    const html = render(Array.from({ length: 8 }, (_, index) => notice(index)));

    expect(html).toContain("TSTF3");
    expect(html).not.toContain("TSTG3");
    expect(html).toContain("Ver mais 2");
    expect(html).toContain("Ver menos");
  });

  it.each([
    ["no_difference", "histórico: não difere de um pregão comum"],
    ["better", "histórico: melhor que um pregão comum"],
    ["worse", "histórico: pior que um pregão comum"],
    ["mixed", "histórico: varia com o prazo"],
    ["insufficient_sample", "histórico: amostra insuficiente"],
    [null, "histórico: ainda não calculado"],
  ] as const)("says the record's verdict %s in words", (verdict, words) => {
    expect(render([notice(0, verdict)])).toContain(words);
  });

  it.each([
    [1, "1 ativo seu ainda não foi lido neste fechamento. Entra na leitura do próximo fechamento."],
    [
      3,
      "3 ativos seus ainda não foram lidos neste fechamento. Entram na leitura do próximo fechamento.",
    ],
  ])("says that %i of the user's tickers are not read yet", (unread, line) => {
    expect(render([notice(0)], unread)).toContain(line);
  });

  it("says nothing holds only when something was read, or nothing is missing", () => {
    const nothing = "Nenhuma leitura valendo nos seus ativos.";

    expect(render([], 2, 0)).not.toContain(nothing);
    expect(render([], 2, 1)).toContain(nothing);
    expect(render([], 0, 0)).toContain(nothing);
    expect(render([notice(0)])).not.toContain("ainda não");
  });
});
