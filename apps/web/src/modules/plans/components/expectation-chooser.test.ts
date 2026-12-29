import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { tickerSchema } from "@fetha/contracts";

import { ExpectationChooser } from "./expectation-chooser";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/modules/radar/client", () => ({
  AssetOperationsAnswer: () => null,
  findAssetOperationsAction: vi.fn(),
  operationsForRecipes: vi.fn(),
  radarT: {
    assetOperations: { noOptions: "sem opções listadas", pending: "Buscando…", errors: {} },
  },
}));
vi.mock("@/modules/recipes/client", () => ({ RecipePicker: () => null }));

const panel = (props: Partial<ComponentProps<typeof ExpectationChooser>> = {}) =>
  renderToStaticMarkup(
    createElement(ExpectationChooser, {
      ticker: tickerSchema.parse("PETR4"),
      hasOptions: true,
      cards: [],
      riskOptions: null,
      ...props,
    }),
  );

describe("ExpectationChooser", () => {
  it("asks once, with five answers and none chosen", () => {
    const html = panel();

    expect(html).toContain("O que você espera de PETR4?");
    for (const answer of [
      "Que suba",
      "Que caia",
      "Que fique de lado",
      "Que se mexa muito, para qualquer lado",
      "Não sei",
    ]) {
      expect(html).toContain(answer);
    }
    expect(html).not.toContain('aria-checked="true"');
    expect(panel({ hasOptions: null })).toContain("Ver o que vale hoje");
  });

  it("keeps the three ways disabled, each described by the line that says to choose first", () => {
    const html = panel();
    const buttons = [...html.matchAll(/<button[^>]*data-slot="button"[^>]*>/g)].map(
      ([button]) => button,
    );
    const hint = /<p id="([^"]+)"[^>]*>Escolha o que você espera/.exec(html)?.[1];

    expect(buttons).toHaveLength(3);
    expect(hint).toBeDefined();
    for (const button of buttons) {
      expect(button).toContain("disabled");
      expect(button).toContain(`aria-describedby="${hint ?? ""}"`);
    }
  });

  it("links the builder", () => {
    expect(panel()).toContain('href="/carteira/nova-operacao?ticker=PETR4"');
  });

  it("says there are no listed options and offers only the builder", () => {
    const html = panel({ hasOptions: false });

    expect(html).toContain("sem opções listadas");
    expect(html).toContain('href="/carteira/nova-operacao?ticker=PETR4"');
    expect(html).not.toContain("<button");
    expect(html).not.toContain("Que suba");
  });
});
