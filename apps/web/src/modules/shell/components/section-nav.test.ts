import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SectionNav } from "./section-nav";

describe("SectionNav", () => {
  it("links each section present, the first marked as current", () => {
    const html = renderToStaticMarkup(
      createElement(SectionNav, {
        sections: [
          { id: "grafico", name: "chart" },
          { id: "leituras", name: "chartReadings" },
        ],
      }),
    );

    expect(html).toContain('aria-label="Seções da página"');
    expect(html).toMatch(/<a href="#grafico" aria-current="location"[^>]*>Gráfico<\/a>/);
    expect(html).toContain('href="#leituras"');
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });
});
