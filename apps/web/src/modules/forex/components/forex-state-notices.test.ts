import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { ForexScreenState } from "../screen-state";
import { ForexStateNotices } from "./forex-state-notices";

function render(states: ForexScreenState[]): string {
  return renderToStaticMarkup(createElement(ForexStateNotices, { states }));
}

describe("ForexStateNotices", () => {
  it("shows nothing for an empty set or a refresh in flight alone", () => {
    expect(render([])).toBe("");
    expect(render([{ kind: "running" }])).toBe("");
  });

  it("without a key, explains the module, the providers and links the setup and lessons", () => {
    const html = render([{ kind: "no_key" }]);
    expect(html).toContain("A mesa começa com uma chave");
    expect(html).toContain("Twelve Data: chave grátis no plano Basic");
    expect(html).toContain("OANDA: o token de uma conta demo");
    expect(html).toContain('href="/configuracoes/forex"');
    expect(html).toContain('href="/aprender/what-is-forex"');
    expect(html).toContain('href="/aprender/forex-strategy-evidence"');
    expect(html).not.toContain("<button");
  });

  it("with an unreadable key, links saving it again", () => {
    const html = render([{ kind: "key_unreadable" }]);
    expect(html).toContain("Não dá mais para ler a chave salva");
    expect(html).toContain("Salvar a chave de novo");
  });

  it("names what the study account lacks", () => {
    const html = render([
      { kind: "setup_incomplete", capitalMissing: true, pairsWithoutSpread: ["EURUSD", "USDJPY"] },
    ]);
    expect(html).toContain(
      "Falta na conta de estudo: o capital; o spread de EUR/USD, USD/JPY. O tamanho e o risco das operações dependem disso.",
    );
  });

  it("says what stopped early and why, and each failed pair, at once", () => {
    const html = render([
      {
        kind: "stopped_early",
        deferred: [
          { pair: "GBPUSD", reason: "quota_minute" },
          { pair: "AUDUSD", reason: "quota_minute" },
        ],
        retryAfterSeconds: 60,
      },
      { kind: "error", pairs: [{ pair: "USDBRL", reason: "not_found" }], refresh: null },
    ]);
    expect(html).toContain(
      "Parei no limite da Twelve Data (8 por minuto): GBP/USD e AUD/USD ficam para a próxima atualização, daqui a 1 min.",
    );
    expect(html).toContain("USD/BRL não foi atualizado: par não oferecido.");
  });

  it("gives fixed copy when the refresh itself was refused", () => {
    const html = render([{ kind: "error", pairs: [], refresh: "rate_limited" }]);
    expect(html).toContain("Muitas atualizações em pouco tempo. Tente de novo em instantes.");
  });

  it("explains a first fetch and a first backfill", () => {
    expect(render([{ kind: "first_fetch" }])).toContain("Nada buscado ainda");
    expect(render([{ kind: "first_backfill", pairs: [{ pair: "EURUSD", months: 10 }] }])).toContain(
      "Montando o histórico",
    );
  });
});
