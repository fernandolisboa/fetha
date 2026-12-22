import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ReplyText } from "./markdown";

function render(text: string): string {
  return renderToStaticMarkup(createElement(ReplyText, { text }));
}

const tags = (html: string) => [...new Set(html.match(/<[a-z0-9]+/g))].sort();

describe("ReplyText", () => {
  it("renders paragraphs, bold and dash lists", () => {
    const html = render("Fechou em **R$ 38,42**.\n\n- primeira\n- **segunda**\n\nFim.");

    expect(html).toContain("<strong");
    expect(html).toContain("R$\u00a038,42</strong>");
    expect(html.match(/<li>/g)).toHaveLength(2);
    expect(html.match(/<p/g)).toHaveLength(2);
    expect(html).not.toContain("**");
  });

  it("keeps a list that follows a line without a blank one", () => {
    const html = render("Riscos:\n- um\n- outro");

    expect(html).toMatch(/<p[^>]*>Riscos:<\/p><ul/);
  });

  it.each([
    "<script>alert(1)</script>",
    '<img src=x onerror="alert(1)">',
    "[clique aqui](javascript:alert(1))",
    "![x](https://evil.example/x.png)",
    "<a href='https://evil.example'>x</a>",
    "**<iframe src=//evil.example></iframe>**",
    "- <style>body{display:none}</style>",
  ])("renders %s as text only", (hostile) => {
    const html = render(hostile);

    expect(
      tags(html).filter((tag) => !["<div", "<p", "<ul", "<li", "<strong"].includes(tag)),
    ).toEqual([]);
    expect(html).not.toMatch(/<[a-z]+[^>]*\s(href|src|onerror)=/);
  });

  it("keeps R$ on the same line as its number", () => {
    const html = render("Perde R$ 26,00 e ganha **R$ 51,00**.\n\n- saldo −R$ 1,00");

    expect(html).not.toContain("R$ ");
    expect(html.match(/R\$\u00a0/g)).toHaveLength(3);
  });

  it("leaves headings, tables and unclosed bold as written", () => {
    const html = render("# Título\n| a | b |\n**sem fim");

    expect(html).toContain("# Título");
    expect(html).toContain("**sem fim");
  });
});
