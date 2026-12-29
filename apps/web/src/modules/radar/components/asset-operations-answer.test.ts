import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  centavosSchema,
  decimalStringSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
} from "@fetha/contracts";

import type { OperationChatButton } from "@/components/operation-chat-button";

import type { AssetOperation, AssetOperations } from "../asset-operations";
import type { ShownOperations } from "../filter-operations";
import { AssetOperationCard } from "./asset-operation-card";
import { AssetOperationsAnswer } from "./asset-operations-answer";

vi.mock("../asset-operations-actions", () => ({ findAssetOperationsAction: vi.fn() }));

const decimal = (value: string) => decimalStringSchema.parse(value);
const session = (value: string) => sessionDateSchema.parse(value);

const operation: AssetOperation = {
  recipeId: "long-call-low-iv",
  underlying: tickerSchema.parse("PETR4"),
  structure: { id: "long-call", name: "Compra de call" },
  kind: "single_option",
  legCount: 1,
  summary: "Aposta na alta com risco limitado.",
  lessonHref: "/aprender/long-call",
  expiry: session("2026-11-20"),
  sessionsToExpiry: 20,
  legs: [
    {
      role: "call",
      side: "buy",
      ticker: tickerSchema.parse("PETRK385"),
      strike: decimal("38.5"),
      expiry: session("2026-11-20"),
      quantity: quantitySchema.parse(100),
      price: decimal("1.20"),
    },
  ],
  netPremium: centavosSchema.parse(-12000),
  maxLoss: centavosSchema.parse(12000),
  maxGain: "unbounded",
  breakEvens: [decimal("39.7")],
  alerts: [],
  chart: {
    payoff: [
      { underlying: decimal("38.5"), pnl: centavosSchema.parse(-12000) },
      { underlying: decimal("41"), pnl: centavosSchema.parse(13000) },
    ],
    spot: decimal("39.06"),
  },
  probabilityOfProfit: null,
};

const operations: AssetOperations = {
  close: session("2026-10-23"),
  registryBehindSince: null,
  options: { label: "liquid", tradedSeries: 30 },
  recipesInBook: 12,
  recipesChecked: 12,
  holding: [operation],
  heldButOut: [{ recipeId: "x", name: "Trava de alta", reason: "exceeds_capital" }],
  notHolding: [
    {
      recipeId: "y",
      name: "Venda coberta",
      kind: "held_stock",
      legCount: 2,
      conditions: [[{ text: "IV alta", depth: 0 }]],
      figures: null,
    },
  ],
  notEvaluable: [],
  usingDefaultProfile: true,
  timedOut: false,
};

function answer(value: ShownOperations): string {
  return renderToStaticMarkup(
    createElement(AssetOperationsAnswer, {
      ticker: "PETR4",
      answer: { status: "ok", operations: value },
    }),
  );
}

describe("AssetOperationsAnswer", () => {
  it("sums up the close, names what holds and what was left out, and folds the rest", () => {
    const html = answer(operations);

    expect(html).toContain(
      "Fechamento de 23/10/2026 · 12 de 12 receitas conferidas · 2 valem hoje",
    );
    expect(html).toContain("Prontas para montar");
    expect(html).toContain("sem ranking");
    expect(html).toContain("a perda passa do seu capital");
    expect(html).toContain("Não valem hoje (1)");
    expect(html).toContain("/configuracoes/risco");
    expect(html).not.toContain("Pouca negociação");
    expect(html).not.toContain("lista de séries");
  });

  it("says not entering is an answer when no recipe holds, and warns about thin trading", () => {
    const html = answer({
      ...operations,
      holding: [],
      heldButOut: [],
      options: { label: "thin", tradedSeries: 2 },
    });

    expect(html).toContain("não entrar também é uma resposta");
    expect(html).toContain("2 séries de opções negociadas");
  });

  it("counts what a check cut short reached against the whole book", () => {
    const html = answer({ ...operations, recipesChecked: 3, timedOut: true });

    expect(html).toContain("3 de 12 receitas conferidas");
    expect(html).toContain("parou no limite de tempo");
  });

  it("never calls a recipe it could not check invalid", () => {
    const html = answer({
      ...operations,
      holding: [],
      heldButOut: [],
      notHolding: [],
      notEvaluable: operations.notHolding,
    });

    expect(html).toContain("11 de 12 receitas conferidas");
    expect(html).toContain("Não deu para conferir (1)");
    expect(html).toContain("Não deu para conferir nenhuma receita hoje");
    expect(html).toContain("não quer dizer que não haja operação");
    expect(html).not.toContain("Não valem hoje");
  });

  it("says a partial check may have missed an operation", () => {
    const html = answer({
      ...operations,
      holding: [],
      heldButOut: [],
      notEvaluable: operations.notHolding,
    });

    expect(html).toContain("Uma ficou sem conferir");
    expect(html).toContain("pode haver uma operação que eu não consigo ver");
  });

  it("does not say no recipe holds when one held and was left out", () => {
    const html = answer({ ...operations, holding: [] });

    expect(html).toContain("Nenhuma operação pode ser montada hoje");
    expect(html).not.toContain("Nenhuma receita vale hoje");
  });

  it("warns that the option registry trails the close, with operations or with none", () => {
    const since = session("2026-10-15");
    const none = renderToStaticMarkup(
      createElement(AssetOperationsAnswer, {
        ticker: "PETR4",
        answer: { status: "no_options", close: operations.close, registryBehindSince: since },
      }),
    );

    for (const html of [answer({ ...operations, registryBehindSince: since }), none]) {
      expect(html).toContain("A lista de séries de opções do Fetha é de 15/10/2026");
      expect(html).toContain("confira na corretora");
    }
  });

  it("gives every card the chat button", () => {
    const ChatButton = vi.fn<(props: ComponentProps<OperationChatButton>) => null>(() => null);
    renderToStaticMarkup(
      createElement(AssetOperationsAnswer, {
        ticker: "PETR4",
        answer: { status: "ok", operations },
        ChatButton,
      }),
    );

    expect(ChatButton).toHaveBeenCalledTimes(operations.holding.length);
  });

  it("says why nothing is priced for a stale asset", () => {
    const html = renderToStaticMarkup(
      createElement(AssetOperationsAnswer, {
        ticker: "PETR4",
        answer: {
          status: "stale",
          lastClose: session("2026-10-01"),
          newestClose: session("2026-10-23"),
        },
      }),
    );

    expect(html).toContain("01/10/2026");
    expect(html).toContain("Sem preço atual");
  });
});

describe("AssetOperationsAnswer narrowed to an expectation", () => {
  const narrowed = { ...operations, holding: [], heldButOut: [], recipesInBook: 3 };

  it("speaks of that expectation's recipes and says how many others hold", () => {
    const html = answer({ ...narrowed, recipesChecked: 1, hiddenHolding: 2 });

    expect(html).toContain("1 de 3 receitas para essa expectativa conferidas");
    expect(html).toContain("Nenhuma receita para essa expectativa vale hoje, e não entrar");
    expect(html).toContain(
      "Fora dessa expectativa, 2 receitas valem hoje. Escolha “Não sei” para ver todas.",
    );
  });

  it("words one hidden recipe in the singular", () => {
    expect(answer({ ...narrowed, hiddenHolding: 1 })).toContain(
      "Fora dessa expectativa, 1 receita vale hoje.",
    );
  });

  it("adds no line when nothing holds outside it", () => {
    const html = answer({ ...narrowed, hiddenHolding: 0 });

    expect(html).toContain("Nenhuma receita para essa expectativa vale hoje");
    expect(html).not.toContain("Fora dessa expectativa");
  });
});

describe("AssetOperationCard", () => {
  it("shows the kind, the recipe summary, the lot and a builder link carrying no leg", () => {
    const html = renderToStaticMarkup(createElement(AssetOperationCard, { operation }));

    expect(html).toContain('data-testid="asset-operation"');
    expect(html).toContain("Compra de call em PETR4");
    expect(html).toContain("Opção simples");
    expect(html).toContain("Aposta na alta com risco limitado.");
    expect(html).toContain("PETRK385");
    expect(html).toContain(
      'href="/carteira/nova-operacao?ticker=PETR4&amp;receita=long-call-low-iv"',
    );
    expect(html).toContain('href="/aprender/long-call"');
  });

  it("hands the chat this lot and its recipe", () => {
    const ChatButton = vi.fn<(props: ComponentProps<OperationChatButton>) => null>(() => null);
    renderToStaticMarkup(createElement(AssetOperationCard, { operation, ChatButton }));

    expect(ChatButton.mock.calls[0]?.[0]).toEqual({
      size: "sm",
      label: "Compra de call",
      subject: {
        kind: "draft_operation",
        ticker: "PETR4",
        draft: {
          legs: [{ role: "call", side: "buy", ticker: "PETRK385", quantity: 100 }],
          recipeId: "long-call-low-iv",
        },
      },
    });
  });
});
