import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Centavos, DecimalString, SessionDate, Ticker } from "@fetha/contracts";

import type { DeletedRow, ReviewRepeat } from "../import-repository";

import { DeletedRowsList, ImportRepeatsReview } from "./import-repeats-review";

const trade = {
  date: "2026-09-15" as SessionDate,
  side: "buy" as const,
  ticker: "PETR4" as Ticker,
};

const split: ReviewRepeat = {
  id: "a",
  stored: [
    {
      ...trade,
      quantity: 100,
      price: "30.500000" as DecimalString,
      costsCentavos: 490 as Centavos,
    },
  ],
  incoming: [
    { quantity: 60, price: "30.5" as DecimalString },
    { quantity: 40, price: "30.52" as DecimalString },
  ],
};

const review = (repeats: ReviewRepeat[], { different = [] as string[], changed = false } = {}) =>
  renderToStaticMarkup(
    createElement(ImportRepeatsReview, {
      repeats,
      different: new Set(different),
      changed,
      headingRef: { current: null },
      onSameChange: vi.fn(),
    }),
  ).replaceAll("\u00a0", " ");

describe("the import's review step", () => {
  it("says how many trades look repeated and that nothing was imported", () => {
    expect(review([split])).toContain("1 execução do arquivo parece já estar na carteira");
    expect(review([split])).toContain("Nada foi importado ainda.");
    expect(review([split, { ...split, id: "b" }])).toContain(
      "2 execuções do arquivo parecem já estar na carteira",
    );
  });

  it("shows what the portfolio holds and what the spreadsheet brings, one line per split row", () => {
    const text = review([split]).replace(/<[^>]+>/g, "");
    expect(text).toContain("Compra 100 PETR4 a 30,5015/09/2026 · custos de R$ 4,90");
    expect(text).toContain("Compra 60 PETR4 a 30,5015/09/2026");
    expect(text).toContain("Compra 40 PETR4 a 30,5215/09/2026");
    expect(text).toContain("O preço é diferente.");
  });

  it("says nothing about the price when it is the same", () => {
    const same = { ...split, incoming: [{ quantity: 100, price: "30.5" as DecimalString }] };
    expect(review([same])).not.toContain("O preço é diferente.");
  });

  it("checks every repeat until the user says it is not the same", () => {
    expect(review([split])).toContain('aria-checked="true"');
    expect(review([split], { different: ["a"] })).toContain('aria-checked="false"');
  });

  it("warns that the list was updated", () => {
    expect(review([split])).not.toContain("A carteira mudou");
    expect(review([split], { changed: true })).toContain(
      "A carteira mudou e a lista foi atualizada.",
    );
  });
});

describe("the deleted fills an import left out", () => {
  const row: DeletedRow = {
    ...trade,
    importKey: "k",
    quantity: 100,
    price: "30.5" as DecimalString,
  };
  const list = (selected: string[]) =>
    renderToStaticMarkup(
      createElement(DeletedRowsList, {
        rows: [row],
        selected: new Set(selected),
        pending: false,
        onSelectedChange: vi.fn(),
        onRestore: vi.fn(),
      }),
    );

  it("lists them unchecked, with nothing to import yet", () => {
    const markup = list([]);
    expect(markup).toContain("1 linha de execução que você excluiu ficou de fora");
    expect(markup).toContain('aria-checked="false"');
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Importar as marcadas/);
  });

  it("offers to import the checked ones", () => {
    expect(list(["k"])).not.toMatch(/<button[^>]*disabled=""[^>]*>Importar as marcadas/);
  });
});
