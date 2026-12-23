import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ExchangeRateValuation } from "@fetha/engine";

import { valuation } from "../valuation.fixtures";
import { DollarValuationPanel } from "./dollar-valuation-panel";

const render = (value: ExchangeRateValuation | null) =>
  renderToStaticMarkup(createElement(DollarValuationPanel, { valuation: value })).replaceAll(
    "\u00a0",
    " ",
  );

describe("DollarValuationPanel", () => {
  it("shows the verdict, the history, the break-even and the record", () => {
    const html = render(valuation);

    for (const said of [
      "Caro em relação ao próprio histórico",
      "Nos últimos 10 anos, também",
      "Quanto o dólar custou em cada mês, em dinheiro de setembro de 2026",
      "Média desde 1999",
      "PTAX de 23/12/2026: R$ 5,66",
      "Mais alto: R$ 7,39 em outubro de 2002.",
      "Dólar ou CDI",
      "chegar a R$ 6,16",
      "Caro não quer dizer que vai cair.",
      "Como se calcula",
    ]) {
      expect(html).toContain(said);
    }
  });

  it("keeps the interest and the record when there is no index", () => {
    const html = render({ ...valuation, real: null, missing: "no_index" });

    expect(html).toContain("ainda não foi carregado");
    expect(html).toContain("chegar a R$ 6,16");
    expect(html).toContain("O que isso já mostrou");
    expect(html).not.toContain("Caro em relação");
    expect(html).not.toContain("Quanto o dólar custou");
  });

  it("says in one line that the rates are missing", () => {
    const html = render({ ...valuation, interest: null });

    expect(html).toContain(
      "Sem as taxas de juros atualizadas, não dá para fazer essa conta agora.",
    );
    expect(html).not.toContain("Para empatar");
  });

  it("says when the calculation failed", () => {
    const html = render(null);

    expect(html).toContain("Não foi possível fazer essa conta agora.");
    expect(html).not.toContain("O que isso já mostrou");
  });
});
