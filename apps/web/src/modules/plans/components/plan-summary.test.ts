import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PlanSummary } from "./plan-summary";

function render(lessonHref: string | null): string {
  return renderToStaticMarkup(
    createElement(PlanSummary, {
      summary: "Resumo do plano.",
      structureName: "Trava de alta com calls",
      lessonHref,
    }),
  );
}

describe("PlanSummary", () => {
  it("links to the matching lesson", () => {
    const html = render("/aprender/bull-call-spread");

    expect(html).toContain("Resumo do plano.");
    expect(html).toContain('href="/aprender/bull-call-spread"');
    expect(html).toContain("Aprender:");
  });

  it("leaves out the lesson link for a structure with no lesson", () => {
    expect(render(null)).not.toContain("/aprender/");
  });
});
