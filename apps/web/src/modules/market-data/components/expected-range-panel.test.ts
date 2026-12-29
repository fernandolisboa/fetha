import { createElement, type ComponentProps, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { aheadSessions, expectedRange, sessionOf } from "../expected-range.fixtures";
import { ExpectedRangePanel } from "./expected-range-panel";

const folds = vi.hoisted(() => ({ open: true }));

vi.mock("@/components/fold", () => ({
  Fold: ({ title, children }: { title: ReactNode; children: ReactNode }) =>
    createElement(
      "section",
      null,
      createElement("button", null, title),
      folds.open ? children : null,
    ),
}));

const panel = (props: Partial<ComponentProps<typeof ExpectedRangePanel>> = {}) =>
  renderToStaticMarkup(
    createElement(ExpectedRangePanel, {
      range: expectedRange(),
      source: "asset",
      name: "PETR4",
      ahead: aheadSessions,
      ...props,
    }),
  );

beforeEach(() => {
  folds.open = true;
});

describe("the expected range panel", () => {
  it("folds the method text, keeping one caveat per fold of record and options", () => {
    folds.open = false;
    const html = panel();

    for (const title of ["O que as opções esperam", "O que isso já mostrou", "Como se calcula"]) {
      expect(html).toContain(`<button>${title}</button>`);
    }
    expect(html).toContain("não diz se as opções estão caras ou baratas");
    expect(html).toContain("Mostra o que já aconteceu, não o que vai acontecer.");
    expect(html).not.toContain("67% a 71%");
    expect(html).not.toContain("Em 20 sessões, pelas opções");
  });

  it("shows an asset's horizons, its options' side and its record", () => {
    const html = panel();

    expect(html).toContain("Não diz para que lado.");
    expect(html).toContain("Em 5 sessões");
    expect(html).toContain("até 08/01/2027");
    expect(html).toContain("2 em cada 3 vezes");
    expect(html).toContain("R$\u00a036,50 a R$\u00a039,50");
    expect(html).toContain("O que as opções esperam");
    expect(html).toContain("Em 20 sessões, pelas opções");
    expect(html).toContain("poucas sessões para medir");
    expect(html).toContain("67% a 71%");
  });

  it("says which day an old price is from, with no dates", () => {
    const html = panel({ ahead: [], outdatedFrom: sessionOf("2026-12-22") });

    expect(html).toContain("O último preço guardado é de 22/12/2026.");
    expect(html).not.toContain("até 08/01/2027");
    expect(panel()).not.toContain("preço guardado");
  });

  it("says there is nothing to compare without a recent implied volatility", () => {
    const html = panel({ range: expectedRange({ implied: null }) });

    expect(html).toContain("Ainda não dá para comparar com o que as opções esperam");
    expect(html).not.toContain("O que as opções esperam");
  });

  it("shows a PTAX with no date, no options and no study of shares", () => {
    const html = panel({ source: "exchange_rate", name: "USD/BRL" });

    expect(html).toContain("Em 5 cotações");
    expect(html).toContain("eleições e decisões de juros");
    expect(html).not.toContain("até 08/01/2027");
    expect(html).not.toContain("opções");
    expect(html).not.toContain("99 ações");
  });

  it("says a PTAX has no record yet", () => {
    const horizons = expectedRange().horizons.map((horizon) => ({ ...horizon, record: null }));
    const html = panel({ source: "exchange_rate", range: expectedRange({ horizons }) });

    expect(html).toContain("cotações suficientes para medir");
  });

  it("says what is missing, and when it could not be computed", () => {
    const short = expectedRange({ volatility: null, horizons: [] });

    expect(panel({ range: short })).toContain("pelo menos 80 variações diárias");
    expect(panel({ range: null })).toContain("Não foi possível calcular a faixa");
  });
});
