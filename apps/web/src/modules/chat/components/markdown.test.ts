import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ChatWebSource } from "../types";
import { ReplyText } from "./markdown";

function render(text: string, sources: ChatWebSource[] = []): string {
  return renderToStaticMarkup(createElement(ReplyText, { text, sources }));
}

const valor: ChatWebSource = {
  id: "w1",
  url: "https://valor.globo.com/empresas/petr4",
  site: "valor.globo.com",
  title: "Petrobras aprova dividendos",
};
const b3: ChatWebSource = {
  id: "w2",
  url: "https://www.b3.com.br/pt_br/noticias",
  site: "b3.com.br",
  title: "Proventos",
};

const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1]);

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

  it("turns a source marker into a link to the stored address, opening apart", () => {
    const html = render("Aprovou R$ 1,00 por ação [w1].", [valor]);

    expect(html).toContain('href="https://valor.globo.com/empresas/petr4"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(
      'aria-label="valor.globo.com: Petrobras aprova dividendos (abre em nova aba)"',
    );
    expect(html).not.toContain("[w1]");
  });

  it("links every id of a shared marker", () => {
    expect(hrefs(render("Os dois dizem [w1, w2].", [valor, b3]))).toEqual([valor.url, b3.url]);
  });

  it("links markers inside bold and list items", () => {
    const html = render("**Data: 20/12 [w1]**\n- pagamento [w2]", [valor, b3]);

    expect(hrefs(html)).toEqual([valor.url, b3.url]);
    expect(html).toMatch(/<strong[^>]*>Data: 20\/12 <a/);
    expect(html).toMatch(/<li>pagamento <a/);
  });

  it("renders nothing for an id with no source", () => {
    const html = render("Fim [w9].", [valor]);

    expect(hrefs(html)).toEqual([]);
    expect(html).not.toContain("w9");
    expect(hrefs(render("Fim [w1, w9].", [valor]))).toEqual([valor.url]);
  });

  it("never takes an address from the text", () => {
    const html = render("[w1](https://evil.example) e https://evil.example [w1]", [valor]);

    expect(hrefs(html)).toEqual([valor.url, valor.url]);
  });
});
