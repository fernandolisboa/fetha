import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ErrorScreen } from "./error-screen";

function markup(error: unknown): string {
  return renderToStaticMarkup(createElement(ErrorScreen, { error, retry: vi.fn() }));
}

describe("ErrorScreen", () => {
  it("offers a retry and a document load home", () => {
    const html = markup(new Error("boom"));

    expect(html).toContain("Algo deu errado");
    expect(html).toMatch(/<button[^>]*>Tentar de novo<\/button>/);
    expect(html).toMatch(/<a href="\/"[^>]*>Ir para a watchlist<\/a>/);
  });

  it("shows the digest and never the message", () => {
    const html = markup(Object.assign(new Error("relation users"), { digest: "123" }));

    expect(html).toContain("Código do erro: 123");
    expect(html).not.toContain("relation users");
    expect(markup(new Error("relation users"))).not.toContain("Código do erro");
  });
});
