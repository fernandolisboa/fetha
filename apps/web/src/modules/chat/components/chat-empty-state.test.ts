import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ChatEmptyState } from "./chat-empty-state";

const render = (ticker: string) =>
  renderToStaticMarkup(
    createElement(ChatEmptyState, {
      subject: { kind: "exchange_rate", ticker },
      onPick: () => undefined,
    }),
  );

describe("ChatEmptyState on an exchange rate", () => {
  it.each([
    ["USDBRL", "dólar"],
    ["EURBRL", "euro"],
  ])("asks about %s by the currency's name", (ticker, currency) => {
    const html = render(ticker);

    expect(html).toContain(`Como o ${currency} andou neste mês?`);
    expect(html).toContain(`O ${currency} está subindo ou caindo?`);
    expect(html).toContain("O que é a PTAX?");
  });

  it("says the answers use the PTAX", () => {
    expect(render("USDBRL")).toContain("As respostas usam a PTAX do Banco Central");
  });
});
