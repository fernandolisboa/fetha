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
      "Isso diz onde ele está, não para onde vai.",
      "O dólar mês a mês, corrigido pela inflação",
      "Não é a cotação da época: é quanto ela valeria a preços de setembro de 2026.",
      "Dólar corrigido pela inflação",
      "Setembro de 2026, corrigido:",
      "Média desde 1999",
      "PTAX de 23/12/2026: R$ 5,66",
      "Mais alto, corrigido: R$ 7,39 em outubro de 2002.",
      "Dólar ou CDI",
      "chegar a R$ 6,16",
      "Caro não quer dizer que vai cair.",
      "Com que frequência o dólar estava mais alto 12 meses depois, medindo mês a mês de 2004 a 2026:",
      "Depois de ficar no meio",
      "São poucos períodos, e essas diferenças podem ser acaso.",
      "Como se calcula",
    ]) {
      expect(html).toContain(said);
    }
    expect(html).not.toContain("Use para saber onde");
  });

  it("sets what followed each verdict as three rows", () => {
    const rows = [...render(valuation).matchAll(/<dt[^>]*>(.*?)<\/dt><dd[^>]*>(.*?)<\/dd>/g)];

    expect(rows.map(([, label, value]) => [label, value])).toEqual([
      ["Depois de caro", "43%"],
      ["Depois de ficar no meio", "69%"],
      ["Depois de barato", "47%"],
    ]);
  });

  it("keeps the New York Fed's notice on screen, outside what has to be opened", () => {
    const html = render(valuation);

    expect(html).toContain("Aviso exigido pelo Fed de Nova York, em inglês:");
    expect(html.replaceAll(/<[^>]+>/g, "")).toContain(
      "The EFFR is subject to the Terms of Use posted at newyorkfed.org. The New York Fed is not " +
        "responsible for publication of the EFFR by Fetha, does not sanction or endorse any " +
        "particular republication, and has no liability for your use.",
    );
    expect(html).toContain('href="https://www.newyorkfed.org/privacy/termsofuse"');
    expect(render({ ...valuation, interest: null })).not.toContain("newyorkfed.org");
  });

  it("says the PTAX is too old, and asks for no interest rates", () => {
    const html = render({ ...valuation, real: null, interest: null, missing: "rate_too_old" });

    expect(html).toContain(
      "A última PTAX guardada é de 23/12/2026, antiga demais para dizer se o dólar está caro hoje.",
    );
    expect(html).not.toContain("Sem as taxas de juros atualizadas");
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
