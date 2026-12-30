import { describe, expect, it } from "vitest";

import { t } from "./strings";

const { skipped } = t.dashboard.importDialog;

describe("the skipped rows of an import", () => {
  it("speaks of one row in the singular and leaves out what was not skipped", () => {
    expect(skipped(1, 0, 0)).toBe(
      "Ignorada: 1 linha de exercício (confirme-a na liquidação pendente).",
    );
    expect(skipped(0, 1, 0)).toBe("Ignorada: 1 linha de outro mercado.");
  });

  it("lists every category that has rows", () => {
    expect(skipped(2, 1, 3)).toBe(
      "Ignoradas: 2 linhas de exercício (confirme-as na liquidação pendente), 1 linha de outro mercado e 3 linhas de índice de mercado (um índice não tem ações para ter em carteira).",
    );
  });
});
