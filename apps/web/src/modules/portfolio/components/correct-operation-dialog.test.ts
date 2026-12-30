import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Centavos, DecimalString, SessionDate, Ticker } from "@fetha/contracts";

import type { CorrectionPreview } from "../correction-actions";
import { t } from "../strings";

vi.mock("../correction-actions", () => ({
  previewCorrectionAction: vi.fn(),
  correctOperationAction: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const {
  confirmLabel,
  CorrectionFillsList,
  CorrectionSummary,
  CorrectOperationDialog,
  initialDraft,
  sentEdits,
} = await import("./correct-operation-dialog");

const fill = {
  id: "a",
  side: "buy" as const,
  ticker: "PETR4" as Ticker,
  session: "2031-03-03" as SessionDate,
  quantity: 1000,
  price: "30.123456" as DecimalString,
  costsCentavos: 150,
  source: "manual" as const,
};

const summaryFill = {
  id: "s",
  side: "buy" as const,
  ticker: "PETRC32" as Ticker,
  quantity: 100,
  price: "0.000000" as DecimalString,
  costsCentavos: 0,
  session: "2031-03-21" as SessionDate,
};

const preview: CorrectionPreview = {
  basis: "x",
  before: {
    status: "closed",
    pendingSettlement: false,
    result: { kind: "realized", value: 50_000 as Centavos },
  },
  after: {
    status: "open",
    pendingSettlement: false,
    result: null,
    legs: [{ ticker: "PETR4", side: "buy", quantity: 40 }],
  },
  cashChangeCentavos: -1_000 as Centavos,
  editedFills: [],
  undoneSettlementFills: [],
  takenOutFills: [],
  rollSource: false,
  importedFillEdited: false,
};

const summary = (overrides: Partial<CorrectionPreview> = {}) =>
  renderToStaticMarkup(createElement(CorrectionSummary, { preview: { ...preview, ...overrides } }));

describe("the correction's fill inputs", () => {
  it("prefill every stored decimal and send nothing for an untouched fill", () => {
    const draft = initialDraft(fill);
    expect(draft).toEqual({ quantity: "1.000", price: "30,123456", costs: "1,50", remove: false });
    expect(sentEdits([fill], { a: draft })).toEqual([]);
  });

  it("send only the fields that changed, or the removal alone", () => {
    const draft = initialDraft(fill);
    expect(sentEdits([fill], { a: { ...draft, price: "31" } })).toEqual([
      { fillId: "a", price: "31" },
    ]);
    expect(sentEdits([fill], { a: { ...draft, price: "31", remove: true } })).toEqual([
      { fillId: "a", remove: true },
    ]);
  });

  it("lists a settlement fill as undone, with no input", () => {
    const html = renderToStaticMarkup(
      createElement(CorrectionFillsList, {
        fills: [{ ...fill, source: "settlement" }],
        drafts: {},
        onChange: () => undefined,
      }),
    );
    expect(html).toContain("será desfeita");
    expect(html).not.toContain("<input");
  });

  it("names every input after its fill", () => {
    const html = renderToStaticMarkup(
      createElement(CorrectionFillsList, { fills: [fill], drafts: {}, onChange: () => undefined }),
    );
    expect(html).toContain('aria-label="Preço PETR4 03/03/2031, execução 1"');
    expect(html).toContain('aria-label="Tirar da operação PETR4 03/03/2031, execução 1"');
  });
});

describe("CorrectionSummary", () => {
  it("says what changes and the position left open", () => {
    const html = summary();
    expect(html).toContain("encerrada → aberta");
    expect(html).toContain("+ R$ 500,00 → —");
    expect(html).toContain("−R$ 10,00");
    expect(html).toContain("Fica em aberto:");
    expect(html).toContain("nota");
    expect(html).not.toContain("liquidação será desfeita");
    expect(html).not.toContain("rolagem");
    expect(html).not.toContain("importada");
  });

  it("shows the old and the new value of each corrected field, and only those", () => {
    const html = summary({
      editedFills: [
        { before: summaryFill, after: { ...summaryFill, price: "31.125" as DecimalString } },
      ],
    }).replace(/<[^>]+>/g, "");
    expect(html).toContain("Preço 0,00 → 31,125");
    expect(html).not.toContain("Custos");
    expect(html).not.toContain("Quantidade");
  });

  it("adds only the notes that apply", () => {
    const html = summary({
      undoneSettlementFills: [summaryFill],
      takenOutFills: [summaryFill],
      rollSource: true,
      importedFillEdited: true,
    });
    expect(html).toContain("A liquidação será desfeita");
    expect(html).toContain("voltam para a lista");
    expect(html).toContain("encerrada por uma rolagem");
    expect(html).toContain("execução importada");
  });

  it("names a pending settlement before, and shows an unchanged value once", () => {
    const html = summary({
      before: { status: "open", pendingSettlement: true, result: null },
      after: { ...preview.after, pendingSettlement: true },
    });
    expect(html).toContain(">liquidação pendente<");
    expect(html).not.toContain("→");
  });
});

describe("the correction's trigger", () => {
  const trigger = (status: "open" | "closed", readOnly: boolean) =>
    renderToStaticMarkup(
      createElement(CorrectOperationDialog, {
        portfolioId: "p",
        operationId: "o",
        status,
        readOnly,
        fills: [fill],
      }),
    );

  it("reads by the operation's status", () => {
    expect(trigger("closed", false)).toContain(">Reabrir<");
    expect(trigger("open", false)).toContain(">Corrigir execuções<");
  });

  it("is absent in an archived portfolio", () => {
    expect(trigger("closed", true)).toBe("");
  });

  it("confirms with the action's own words", () => {
    expect(confirmLabel("closed", 1)).toBe("Reabrir e corrigir");
    expect(confirmLabel("expired", 0)).toBe("Reabrir");
    expect(confirmLabel("open", 1)).toBe("Corrigir");
  });
});

describe("the summary step (#555)", () => {
  it("has a heading that can take focus", () => {
    const html = renderToStaticMarkup(createElement(CorrectionSummary, { preview }));
    expect(html).toMatch(new RegExp(`<h3[^>]*tabindex="-1"[^>]*>${t.correction.changes}</h3>`));
  });
});
