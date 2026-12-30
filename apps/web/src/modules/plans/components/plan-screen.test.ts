import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { tickerSchema } from "@fetha/contracts";
import { describe, expect, it, vi } from "vitest";

vi.mock("./plan-adjuster", () => ({ PlanAdjuster: () => "adjuster" }));
vi.mock("./plan-refusal", () => ({ PlanRefusal: () => "refusal" }));

import type { BuildPlanActionInput, BuildPlanOutcome } from "../actions";
import { PlanScreen } from "./plan-screen";

const input: BuildPlanActionInput = { kind: "view", underlying: "PETR4", view: "up" };

function render(screenInput: BuildPlanActionInput, outcome: BuildPlanOutcome): string {
  return renderToStaticMarkup(createElement(PlanScreen, { input: screenInput, outcome }));
}

describe("PlanScreen", () => {
  it("heads a built plan with its underlying", () => {
    const html = render({ kind: "suggestion", suggestionId: "sug-1" }, {
      status: "ok",
      plan: { underlying: "VALE3" },
    } as unknown as BuildPlanOutcome);

    expect(html).toContain("VALE3");
    expect(html).toContain("Plano de operação");
    expect(html).toContain("adjuster");
  });

  it("shows the refusal, headed by the asked underlying, when no plan was built", () => {
    const html = render(input, { status: "error", error: "no_data" });

    expect(html).toContain("PETR4");
    expect(html).toContain("refusal");
    expect(html).not.toContain("adjuster");
  });

  it("names the asset of a refused suggestion when the refusal carries it", () => {
    const html = render(
      { kind: "suggestion", suggestionId: "sug-1" },
      { status: "error", error: "no_data", underlying: tickerSchema.parse("VALE3") },
    );

    expect(html).toContain("VALE3");
    expect(html).not.toContain("Novo plano");
  });

  it("keeps the new-plan heading for a refused suggestion with no known asset", () => {
    const html = render(
      { kind: "suggestion", suggestionId: "sug-1" },
      { status: "error", error: "no_data" },
    );

    expect(html).toContain("Novo plano");
  });
});
