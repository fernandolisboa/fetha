import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Technique } from "@fetha/contracts";

import { TechniqueGroupSection } from "./technique-group-section";

const text = (pt: string) => ({ en: `${pt} (en)`, pt });

const computed: Technique = {
  id: "computed",
  group: "levels",
  name: text("Suporte"),
  howItWorks: text("Faixas de preço."),
  coverage: ["stocks", "exchange-rates"],
  planned: false,
  where: text("Página do ativo"),
  evidence: text("Sem diferença."),
  sources: [{ label: "Hull (2018)", url: "https://example.com/paper" }],
  lessonId: "chart-methods-and-evidence",
  indicators: [],
  chartReadings: [],
};

const bare = { coverage: [], where: undefined, sources: [], lessonId: undefined };
const planned: Technique = { ...computed, ...bare, id: "planned", planned: true };
const notComputed: Technique = { ...computed, ...bare, id: "not-computed" };

const render = (technique: Technique) =>
  renderToStaticMarkup(
    createElement(TechniqueGroupSection, {
      group: { id: "levels", title: text("Níveis"), techniques: [technique] },
    }),
  );

describe("TechniqueGroupSection", () => {
  it("shows a computed technique's markets and where it is computed", () => {
    const html = render(computed);

    expect(html).toContain(">Ações<");
    expect(html).toContain(">Dólar e euro<");
    expect(html).not.toContain(">Forex<");
    expect(html).toContain("Página do ativo");
    expect(html).not.toContain("Em breve");
    expect(html).not.toContain("Não calcula");
  });

  it("marks a planned technique as coming soon", () => {
    const html = render(planned);

    expect(html).toContain("Em breve");
    expect(html).not.toContain("Não calcula");
  });

  it("says when Fetha does not compute a technique", () => {
    const html = render(notComputed);

    expect(html).toContain("Não calcula");
    expect(html).not.toContain("Em breve");
  });

  it("links the sources as other sites and the lesson by the technique's name", () => {
    const html = render(computed);

    expect(html).toContain('href="https://example.com/paper"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('aria-label="Hull (2018) (abre outro site)"');
    expect(html).toContain('href="/aprender/chart-methods-and-evidence"');
    expect(html).toContain('aria-label="Ver a lição: Suporte"');
  });

  it("links nothing when there is no source and no lesson", () => {
    expect(render(notComputed)).not.toContain("<a ");
  });
});
