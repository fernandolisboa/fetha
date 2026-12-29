import { describe, expect, it } from "vitest";

import type { RadarStatus } from "./radar-status";
import { radarStatusSentences } from "./radar-status-text";

const session = "2026-10-20";

const cases: [string, RadarStatus, string][] = [
  [
    "never run, newest close known",
    { kind: "not_run", newestClose: session },
    "O radar ainda não leu nenhum fechamento. O mais recente é o de 20/10/2026; a leitura acontece à noite, depois da ingestão dos dados.",
  ],
  [
    "never run, no close",
    { kind: "not_run", newestClose: null },
    "O radar ainda não leu nenhum fechamento. A leitura acontece à noite, depois da ingestão dos dados.",
  ],
  [
    "seeded and unread",
    { kind: "not_checked", session, reason: "unread" },
    "Não deu para conferir as receitas no fechamento de 20/10/2026: o radar começou, mas ainda não conseguiu ler nenhum ativo. A próxima leitura acontece à noite, depois da ingestão dos dados.",
  ],
  [
    "no data",
    { kind: "not_checked", session, reason: "no_data", pending: 0 },
    "Não deu para conferir as receitas no fechamento de 20/10/2026: faltou histórico de preços ou de volatilidade. Isso não quer dizer que não havia entrada.",
  ],
  [
    "no data, assets pending",
    { kind: "not_checked", session, reason: "no_data", pending: 2 },
    "Não deu para conferir as receitas no fechamento de 20/10/2026: faltou histórico de preços ou de volatilidade. Isso não quer dizer que não havia entrada. 2 ativos ainda não foram lidos neste fechamento; a próxima execução continua de onde parou.",
  ],
  [
    "late",
    { kind: "late", session, overdueSessions: 2 },
    "O radar está atrasado: o último fechamento que ele leu foi o de 20/10/2026, e faltam 2 mais recentes. Enquanto isso, não dá para saber se há entrada hoje.",
  ],
  [
    "late by one",
    { kind: "late", session, overdueSessions: 1 },
    "O radar está atrasado: o último fechamento que ele leu foi o de 20/10/2026, e falta 1 mais recente. Enquanto isso, não dá para saber se há entrada hoje.",
  ],
  [
    "late, never read",
    { kind: "late", session: null, overdueSessions: 3 },
    "O radar está atrasado: ele ainda não conseguiu ler nenhum fechamento, e já são 3 sem leitura. Enquanto isso, não dá para saber se há entrada hoje.",
  ],
  [
    "nothing found",
    { kind: "nothing_found", session, checked: 9, notEvaluable: 0, pending: 0 },
    "O radar conferiu as receitas no fechamento de 20/10/2026 e nenhuma encontrou entrada. Não entrar também é uma resposta.",
  ],
  [
    "nothing found, checks left out",
    { kind: "nothing_found", session, checked: 9, notEvaluable: 1, pending: 0 },
    "O radar conferiu as receitas no fechamento de 20/10/2026 e nenhuma encontrou entrada. Não entrar também é uma resposta. 1 de 10 conferências ficou de fora por falta de dados.",
  ],
  [
    "nothing found so far",
    { kind: "nothing_found", session, checked: 8, notEvaluable: 2, pending: 1 },
    "Nos ativos lidos até agora no fechamento de 20/10/2026, nenhuma receita encontrou entrada. 2 de 10 conferências ficaram de fora por falta de dados. 1 ativo ainda não foi lido neste fechamento; a próxima execução continua de onde parou.",
  ],
  [
    "found, unpriced",
    { kind: "found_unpriced", session, count: 1, pending: 0 },
    "No fechamento de 20/10/2026, a condição de entrada se confirmou em 1 ativo, mas não deu para montar uma sugestão: faltou série ou preço em alguma perna.",
  ],
  [
    "found, unpriced, assets pending",
    { kind: "found_unpriced", session, count: 2, pending: 1 },
    "No fechamento de 20/10/2026, a condição de entrada se confirmou em 2 ativos, mas não deu para montar uma sugestão: faltou série ou preço em alguma perna. 1 ativo ainda não foi lido neste fechamento; a próxima execução continua de onde parou.",
  ],
];

describe("radarStatusSentences", () => {
  it.each(cases)("says %s", (_name, status, text) => {
    expect(radarStatusSentences(status).join(" ")).toBe(text);
  });

  it("never says the same thing for two states", () => {
    const texts = cases.map(([, status]) => radarStatusSentences(status).join(" "));
    expect(new Set(texts).size).toBe(cases.length);
  });
});
