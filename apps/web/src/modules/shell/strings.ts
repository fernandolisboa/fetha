const en = {
  wordmark: "Fetha",
  search: {
    placeholder: "Search instrument, option series or strategy",
    shortcut: "Ctrl K",
    searching: "Searching…",
    searchError: "Could not search. Try again.",
    rateLimited: "Too many searches in a row. Wait a few seconds and try again.",
    empty: "No instrument, option series or strategy found.",
    groups: {
      instruments: "Instruments",
      optionSeries: "Option series",
      strategies: "Strategies",
      exchangeRates: "Exchange rates",
      modules: "Modules",
    },
    forexModule: "Currency pairs for study",
    optionRight: {
      call: "Call",
      put: "Put",
    },
  },
  sectionNav: {
    label: "Page sections",
    sections: {
      chart: "Chart",
      expectation: "What to do",
      reading: "Reading",
      chartReadings: "Chart analysis",
      fundamentals: "Fundamentals",
      options: "Options",
      relativeStrength: "Strength",
      expectedRange: "Range",
      sentiment: "Sentiment",
      events: "News",
      averages: "Averages",
      valuation: "Dollar value",
    },
  },
  marketBar: {
    noData: "no data yet",
    closeFreshnessToday: "today's close",
    closeFreshnessYesterday: "yesterday's close",
    closeFreshnessOlder: (date: string) => `close on ${date}`,
    usdBrlAsOf: (date: string) => `Bacen PTAX, ${date}`,
    ibovAsOf: (date: string) => `B3 index close, ${date}`,
  },
  rail: {
    navigationLabel: "Main navigation",
    collapse: "Collapse the navigation",
    expand: "Expand the navigation",
    declaredCapital: "Declared capital",
    capitalNotDeclared: "not declared",
  },
  destinations: {
    watchlist: "Watchlist",
    signals: "Signals",
    strategies: "Strategies",
    forex: "Forex",
    portfolio: "Portfolio",
    journal: "Journal",
    learn: "Learn",
    settings: "Settings",
  },
  statusBar: {
    label: "Status bar",
    noUnreadSignals: "No unread signal",
    unreadSignalsNoun: (count: number): string =>
      count === 1 ? "unread signal" : "unread signals",
  },
  accountMenu: {
    open: "Account menu",
    howToUse: "How to use",
  },
  emptyStates: {
    watchlist: {
      sentence: "No instrument in your watchlist yet.",
    },
    signals: {
      sentence: "No signal in your inbox yet.",
    },
    strategies: {
      sentence: "No strategy in your catalog yet.",
    },
    portfolio: {
      sentence: "No open position yet.",
    },
    journal: {
      sentence: "No decision recorded yet.",
    },
  },
};

const ptBR = {
  wordmark: "Fetha",
  search: {
    placeholder: "Buscar ativo, série ou estratégia",
    shortcut: "Ctrl K",
    searching: "Buscando…",
    searchError: "Não foi possível buscar. Tente novamente.",
    rateLimited: "Muitas buscas seguidas. Espere alguns segundos e tente de novo.",
    empty: "Nenhum ativo, série ou estratégia encontrado.",
    groups: {
      instruments: "Ativos",
      optionSeries: "Séries de opção",
      strategies: "Estratégias",
      exchangeRates: "Câmbio",
      modules: "Módulos",
    },
    forexModule: "Pares de moedas para estudo",
    optionRight: {
      call: "Call",
      put: "Put",
    },
  },
  sectionNav: {
    label: "Seções da página",
    sections: {
      chart: "Gráfico",
      expectation: "O que fazer",
      reading: "Leitura",
      chartReadings: "Análise do gráfico",
      fundamentals: "Fundamentos",
      options: "Opções",
      relativeStrength: "Força",
      expectedRange: "Faixa",
      sentiment: "Sentimento",
      events: "Notícias",
      averages: "Médias",
      valuation: "Dólar caro?",
    },
  },
  marketBar: {
    noData: "sem dados",
    closeFreshnessToday: "fechamento de hoje",
    closeFreshnessYesterday: "fechamento de ontem",
    closeFreshnessOlder: (date: string) => `fechamento de ${date}`,
    usdBrlAsOf: (date: string) => `PTAX do Bacen, ${date}`,
    ibovAsOf: (date: string) => `Fechamento do índice B3, ${date}`,
  },
  rail: {
    navigationLabel: "Navegação principal",
    collapse: "Recolher a navegação",
    expand: "Expandir a navegação",
    declaredCapital: "Capital declarado",
    capitalNotDeclared: "não declarado",
  },
  destinations: {
    watchlist: "Watchlist",
    signals: "Sinais",
    strategies: "Estratégias",
    forex: "Forex",
    portfolio: "Carteira",
    journal: "Diário",
    learn: "Aprender",
    settings: "Configurações",
  },
  statusBar: {
    label: "Barra de status",
    noUnreadSignals: "Nenhum sinal não lido",
    unreadSignalsNoun: (count: number) => (count === 1 ? "sinal não lido" : "sinais não lidos"),
  },
  accountMenu: {
    open: "Menu da conta",
    howToUse: "Como usar",
  },
  emptyStates: {
    watchlist: {
      sentence: "Você ainda não tem nenhum ativo na watchlist.",
    },
    signals: {
      sentence: "Nenhum sinal na sua caixa de entrada ainda.",
    },
    strategies: {
      sentence: "Você ainda não tem nenhuma estratégia no catálogo.",
    },
    portfolio: {
      sentence: "Nenhuma posição em aberto ainda.",
    },
    journal: {
      sentence: "Nenhuma decisão registrada ainda.",
    },
  },
} satisfies typeof en;

export const shellStrings = { en, ptBR } as const;

export const t = shellStrings.ptBR;
