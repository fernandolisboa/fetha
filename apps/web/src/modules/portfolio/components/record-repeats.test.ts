import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Centavos, DecimalString } from "@fetha/contracts";

import type { RecordMode, RecordReviewRepeat } from "../recorded-repeats";

import { RecordRepeats, RepeatsBackButton } from "./record-repeats";
import { answersOf, type RepeatsReview } from "./use-repeats-review";

const repeat: RecordReviewRepeat = {
  id: "a",
  stored: [
    {
      date: "2026-09-15",
      side: "buy",
      ticker: "PETR4",
      quantity: 100,
      price: "30.500000" as DecimalString,
      costsCentavos: 0 as Centavos,
    },
  ],
  incoming: [{ quantity: 100, price: "30.6" as DecimalString }],
  operations: [],
};

const grouped: RecordReviewRepeat = {
  ...repeat,
  operations: [{ id: "op-1", underlying: "PETR4", openedAt: "2026-09-15" }],
};

function state(repeats: RecordReviewRepeat[] | null, gone = false): RepeatsReview {
  return {
    review: repeats ? { basis: "b", repeats, changed: false } : null,
    different: new Set(),
    gone,
    answers: undefined,
    receiver: () => vi.fn(),
    setSame: vi.fn(),
    back: vi.fn(),
    reset: vi.fn(),
  };
}

const markup = (review: RepeatsReview, mode: RecordMode = "standalone") =>
  renderToStaticMarkup(
    createElement(RecordRepeats, { state: review, mode, headingRef: { current: null } }),
  ).replaceAll("\u00a0", " ");

const text = (review: RepeatsReview, mode: RecordMode = "standalone") =>
  markup(review, mode).replace(/<[^>]+>/g, "");

describe("the review step of a fill recorded by hand", () => {
  it("is not there without a possible repeat", () => {
    expect(markup(state(null))).toBe("");
  });

  it("says how many trades look imported and that nothing was recorded", () => {
    expect(text(state([repeat]))).toContain("1 execução parece já ter vindo da planilha da B3");
    expect(text(state([repeat]))).toContain("Nada foi registrado ainda.");
    expect(text(state([repeat, { ...repeat, id: "b" }]))).toContain(
      "2 execuções parecem já ter vindo da planilha da B3",
    );
  });

  it("shows the imported trade beside the one being recorded", () => {
    const shown = text(state([repeat]));
    expect(shown).toContain("Na carteira, vinda da B3Compra 100 PETR4 a 30,50");
    expect(shown).toContain("Que você está registrandoCompra 100 PETR4 a 30,60");
    expect(markup(state([repeat]))).toContain('aria-checked="true"');
  });

  it("says which fields win, by the kind of write", () => {
    expect(text(state([repeat]))).toContain("com o preço e os custos que você digitou");
    expect(text(state([repeat]), "operation")).toContain(
      "com o preço, os custos e a operação que você está registrando",
    );
  });

  it("promises nothing typed is kept when every match is already in an operation", () => {
    expect(text(state([grouped]))).toContain(
      "Deixe marcado se for a mesma. Desmarque se forem duas: as duas ficam.",
    );
    expect(text(state([grouped]))).not.toContain("com o preço e os custos que você digitou");
    expect(text(state([grouped, { ...repeat, id: "b" }]))).toContain(
      "com o preço e os custos que você digitou",
    );
  });

  it("links the operation a matched fill is already in and says what happens to it", () => {
    expect(markup(state([repeat]))).not.toContain("Já está na");
    expect(markup(state([grouped]))).toContain('href="/carteira/operacoes/op-1"');
    expect(text(state([grouped]))).toContain(
      "Já está na operação PETR4 de 15/09/2026 e continua lá, sem alteração: o que você digitou aqui não será registrado. Para incluir os custos, corrija a operação.",
    );
    expect(text(state([grouped]), "operation")).toContain(
      "Já está na operação PETR4 de 15/09/2026. Para usá-la aqui, tire-a de lá primeiro.",
    );
  });

  it("says the similar fill is gone and nothing was recorded", () => {
    expect(text(state(null, true))).toContain("Nada foi registrado: confira e envie de novo.");
  });

  it("offers a way back only during the review", () => {
    const button = (review: RepeatsReview) =>
      renderToStaticMarkup(createElement(RepeatsBackButton, { state: review, disabled: false }));
    expect(button(state([repeat]))).toContain("Voltar");
    expect(button(state(null))).toBe("");
  });

  it("answers with the basis shown and only the unchecked ids still listed", () => {
    expect(
      answersOf({ basis: "b", repeats: [repeat], changed: false }, new Set(["a", "old"])),
    ).toEqual({ basis: "b", different: ["a"] });
  });
});
