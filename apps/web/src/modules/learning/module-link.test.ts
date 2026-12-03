import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { lessons } from "./catalog";
import { ModuleLink } from "./components/module-link";
import { moduleHrefForLesson, moduleHrefForTopic } from "./module-link";

describe("moduleHrefForTopic", () => {
  it("links the forex topic's section to the module and no other topic", () => {
    expect(moduleHrefForTopic("forex")).toBe("/forex");
    expect(moduleHrefForTopic("pricing")).toBeNull();
  });
});

describe("moduleHrefForLesson", () => {
  it("links exactly what-is-forex and forex-strategy-evidence, both catalog lessons", () => {
    const linked = lessons.filter((lesson) => moduleHrefForLesson(lesson.id) !== null);
    expect(linked.map((lesson) => lesson.id).sort()).toEqual([
      "forex-strategy-evidence",
      "what-is-forex",
    ]);
    expect(moduleHrefForLesson("what-is-forex")).toBe("/forex");
  });
});

describe("ModuleLink", () => {
  it("says it opens the Forex module", () => {
    const html = renderToStaticMarkup(createElement(ModuleLink, { href: "/forex" }));
    expect(html).toContain('href="/forex"');
    expect(html).toContain("Abrir o módulo Forex");
  });
});
