import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { centavosSchema, type Centavos } from "@fetha/contracts";

import { MaxLossCell } from "./max-loss-cell";

function render(maxLossCentavos: Centavos | null): string {
  return renderToStaticMarkup(createElement(MaxLossCell, { maxLossCentavos }));
}

describe("MaxLossCell", () => {
  it("names an unlimited loss in the risk color, never with a dash", () => {
    const html = render(null);
    expect(html).toContain("Ilimitada");
    expect(html).toContain("var(--danger)");
    expect(html).not.toContain("—");
  });

  it("prints a bounded loss without the risk color", () => {
    const html = render(centavosSchema.parse(123456));
    expect(html).toContain("1.234,56");
    expect(html).not.toContain("var(--danger)");
  });
});
