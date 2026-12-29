const en = {
  title: "First steps",
  dismiss: "Dismiss",
  done: "done",
  pending: "to do",
  steps: {
    capital: {
      action: "Declare your capital",
      sentence: "Fetha checks each operation against your risk limits.",
    },
    asset: {
      action: "Add an asset",
      sentence: "It joins your watchlist with its price and chart reading.",
    },
    reading: {
      action: "See an asset's reading",
      sentence: "Trend, momentum and volatility in plain words.",
    },
    suggestion: {
      action: "Test a suggestion",
      sentence: "Open one, simulate it or record your decision.",
    },
  },
};

const ptBR = {
  title: "Primeiros passos",
  dismiss: "Dispensar",
  done: "feito",
  pending: "a fazer",
  steps: {
    capital: {
      action: "Declarar seu capital",
      sentence: "O Fetha confere cada operação com os seus limites de risco.",
    },
    asset: {
      action: "Adicionar um ativo",
      sentence: "Ele entra na sua watchlist com preço e leitura do gráfico.",
    },
    reading: {
      action: "Ver a leitura de um ativo",
      sentence: "Tendência, força e oscilação em palavras simples.",
    },
    suggestion: {
      action: "Testar uma sugestão",
      sentence: "Abra uma, simule ou registre sua decisão.",
    },
  },
} satisfies typeof en;

export const firstStepsStrings = { en, ptBR } as const;

export const t = firstStepsStrings.ptBR;
