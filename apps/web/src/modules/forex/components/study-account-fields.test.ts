import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { readStudyAccountForm, type StudyAccountFormValues } from "../study-account-form";
import { StudyAccountFields, type SpreadHints } from "./study-account-fields";

const pairs = ["EURUSD", "USDJPY"] as const;

const values: StudyAccountFormValues = {
  currency: "USD",
  capital: "10,005",
  risk: "6",
  leverage: "",
  slippage: "",
  spread: "",
  pairSpreads: { EURUSD: "0", USDJPY: "" },
};

function render(source: "twelve_data" | "oanda", hints: SpreadHints = {}): string {
  const read = readStudyAccountForm(values, pairs, {});
  return renderToStaticMarkup(
    createElement(StudyAccountFields, {
      values,
      errors: read.ok ? {} : read.errors,
      pairs,
      source,
      hints,
      currencyChanged: true,
      onChange: () => undefined,
    }),
  );
}

describe("StudyAccountFields", () => {
  it("shows each refused field's own message beside it", () => {
    const html = render("twelve_data");
    expect(html).toContain('id="forex-study-capital-error"');
    expect(html).toContain(
      "Informe um valor positivo com até duas casas decimais, como 10.000,00.",
    );
    expect(html).toContain("O risco por operação vai de 0,1% a 5%.");
    expect(html).toContain('id="forex-study-spread-EURUSD-error"');
    expect(html).toContain("O spread precisa ser maior que 0 e de no máximo 100 pips.");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Trocar a moeda apaga o capital: informe o valor na moeda nova.");
  });

  it("tells a Twelve Data user where to read the spread, with no number", () => {
    const html = render("twelve_data");
    expect(html).toContain("Use o spread que a sua corretora mostra para o par.");
    expect(html).not.toContain("Spread na OANDA agora");
  });

  it("offers an OANDA user the engine's spread with its time, as a value to use", () => {
    const html = render("oanda", {
      EURUSD: { pips: "1.4" as DecimalString, asOf: "2026-12-02T17:00:00.000Z" },
    });
    expect(html).toContain("Spread na OANDA agora: 1,4 pip (02/12/2026 14:00)");
    expect(html).toContain(">Usar<");
    expect(html).not.toContain("Use o spread que a sua corretora mostra para o par.");
  });
});
