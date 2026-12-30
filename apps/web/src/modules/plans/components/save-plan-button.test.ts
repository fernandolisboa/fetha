import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SavePlanButton } from "./save-plan-button";

vi.mock("../actions", () => ({ savePlanAction: vi.fn() }));
vi.mock("@/modules/decisions/client", () => ({ AnalysisDialog: () => null }));

function render(newerClose: boolean): string {
  return renderToStaticMarkup(
    createElement(SavePlanButton, {
      input: { kind: "suggestion", suggestionId: "s1" },
      fingerprint: "fp",
      repricing: false,
      newerClose,
      onRefused: () => undefined,
    }),
  );
}

const WAIT = "Para salvar, refaça o plano no aviso do topo.";

describe("SavePlanButton", () => {
  it("waits for the rebuild while a newer close is known, and says so", () => {
    const html = render(true);

    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Salvar plano/);
    expect(html).toContain(WAIT);
  });

  it("saves otherwise", () => {
    const html = render(false);

    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain(WAIT);
  });
});
