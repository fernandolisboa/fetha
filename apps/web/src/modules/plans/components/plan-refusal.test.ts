import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { centavosSchema } from "@fetha/contracts";

import { PlanRefusal } from "./plan-refusal";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const overLimit = {
  status: "error",
  error: "does_not_fit",
  riskLimitCentavos: centavosSchema.parse(200),
  oneLotMaxLossCentavos: centavosSchema.parse(123_456),
} as const;

const suggestion = { kind: "suggestion", suggestionId: "sug-1" } as const;
const view = { kind: "view", underlying: "PETR4", view: "up" } as const;

function render(props: ComponentProps<typeof PlanRefusal>): string {
  return renderToStaticMarkup(createElement(PlanRefusal, props)).replaceAll(/\s/g, " ");
}

function classOfChangeLimit(html: string): string {
  const link = /<a [^>]*href="\/configuracoes\/risco"[^>]*>/.exec(html)?.[0] ?? "";
  return /class="([^"]*)"/.exec(link)?.[1] ?? "";
}

describe("PlanRefusal", () => {
  it("shows the limit, what one lot risks and the three ways forward for a suggestion", () => {
    const html = render({ input: suggestion, outcome: overLimit });

    expect(html).toContain("Esse plano não cabe no seu limite de risco");
    expect(html).toContain("R$ 2,00");
    expect(html).toContain("R$ 1.234,56");
    expect(html).toContain('href="/configuracoes/risco"');
    expect(html).toContain('href="/carteira/nova-operacao?sugestao=sug-1"');
    expect(html).toContain('href="/sugestoes/sug-1"');
    expect(html).toContain("Perda máxima por operação");
    expect(html).not.toContain("Mesmo um lote");
    expect(classOfChangeLimit(html)).toContain("bg-primary");
  });

  it("leaves the primary button to the question form of a view", () => {
    const html = render({ input: view, outcome: overLimit });

    expect(classOfChangeLimit(html)).not.toContain("bg-primary");
  });

  it("never prints an unbounded loss as money", () => {
    const html = render({
      input: suggestion,
      outcome: { ...overLimit, oneLotMaxLossCentavos: "unbounded" },
    });

    expect(html).toMatch(/color:var\(--danger\)[^>]*>Ilimitada</);
  });

  it("opens the builder on the asset and keeps the question for a view", () => {
    const html = render({ input: view, outcome: overLimit });

    expect(html).toContain('href="/carteira/nova-operacao?ticker=PETR4"');
    expect(html).not.toContain("/sugestoes/");
    expect(html).toContain("O que você espera do ativo");
  });

  it("keeps the way back to the suggestion for any other refusal", () => {
    const html = render({ input: suggestion, outcome: { status: "error", error: "no_data" } });

    expect(html).toContain("Não há dados suficientes");
    expect(html).toContain('href="/sugestoes/sug-1"');
    expect(html).not.toContain("O que você espera do ativo");
  });

  it("keeps the question for any other refusal of a view", () => {
    const html = render({ input: view, outcome: { status: "error", error: "no_recipe" } });

    expect(html).toContain("O receituário não tem uma receita");
    expect(html).toContain("O que você espera do ativo");
  });
});
