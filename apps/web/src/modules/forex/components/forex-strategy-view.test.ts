import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { forexStrategyById, type ForexCatalogId } from "../strategy-catalog";
import { ForexStrategyEvidence, ForexStrategyView } from "./forex-strategy-view";

function render(id: ForexCatalogId): string {
  const entry = forexStrategyById(id);
  if (!entry) throw new Error(`no catalog entry ${id}`);
  return renderToStaticMarkup(createElement(ForexStrategyView, { id, entry }));
}

describe("ForexStrategyView", () => {
  it("renders the rules, the sources with links, the departures and the D1 roll warning", () => {
    const html = render("fx-donchian-20-10");
    expect(html).toContain("Compra");
    expect(html).toContain("Venda");
    expect(html).toContain("Fechamento &gt; Máxima do canal de Donchian (20 candles)");
    expect(html).toContain("Stop a 2 × ATR 20 da entrada");
    expect(html).toContain(
      'href="https://www.tradingblox.com/originalturtles/originalturtlerules.pdf"',
    );
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("lido em 03/12/2026");
    expect(html).toContain("O Sistema 2 (55/20) não está no catálogo.");
    expect(html).toContain("As entradas diárias acontecem às 17:00, horário de Nova York");
  });

  it("leaves the roll warning out of a strategy that is not on D1", () => {
    expect(render("fx-bollinger-rsi-revert")).not.toContain("As entradas diárias");
  });

  it("says weak evidence in words", () => {
    const html = renderToStaticMarkup(createElement(ForexStrategyEvidence, { evidence: "weak" }));
    expect(html).toContain("evidência fraca");
  });
});
