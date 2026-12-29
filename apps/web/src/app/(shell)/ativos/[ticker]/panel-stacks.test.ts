import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PanelStacks } from "./panel-stacks";

const panel = (name: string) => createElement("div", { key: name }, name);
const render = (stacks: Parameters<typeof PanelStacks>[0]["stacks"]) =>
  renderToStaticMarkup(createElement(PanelStacks, { stacks }));
const columns = (html: string) => html.match(/data-column/g)?.length ?? 0;

describe("PanelStacks", () => {
  it("lays three stacks in three columns, the third spanning two at the middle width", () => {
    const html = render([[panel("a")], [panel("b")], [panel("c")]]);

    expect(columns(html)).toBe(3);
    expect(html).toContain("@5xl:grid-cols-3");
    expect(html).toContain("@3xl:col-span-2");
  });

  it("leaves no empty column when panels are absent", () => {
    const two = render([[panel("a"), null], [false, null], [panel("c")]]);
    const one = render([[panel("a")], [null], [false]]);

    expect(columns(two)).toBe(2);
    expect(two).not.toContain("grid-cols-3");
    expect(columns(one)).toBe(1);
    expect(one).not.toContain("grid-cols-2");
  });

  it("renders nothing without a panel", () => {
    expect(render([[null], [false]])).toBe("");
  });
});
