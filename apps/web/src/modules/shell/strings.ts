const en = {
  wordmark: "Fetha",
  search: {
    placeholder: "Search instrument, option series or strategy",
    description: "Type to search and choose with the arrow keys and Enter.",
    shortcut: "Ctrl K",
    results: "Search results",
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
      expectation: "What you expect",
      reading: "Reading",
      chartReadings: "Chart readings",
      fundamentals: "Fundamentals",
      options: "Options",
      relativeStrength: "Strength",
      expectedRange: "Range",
      sentiment: "Sentiment and news",
      events: "Filings",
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
      title: "Your watchlist is empty",
      sentence: "Add an asset to see its price, its chart reading and its signals.",
    },
    signals: {
      title: "No signal yet",
      sentence:
        "Every night Fetha checks your strategies over your watchlist. Entries and exits show up here.",
      action: "See strategies",
    },
    strategies: {
      title: "No strategy yet",
      sentence: "Start from a ready-made recipe: Fetha sets it up and tests it on past data.",
      action: "See ready-made recipes",
    },
    journal: {
      title: "No decision yet",
      sentence:
        "Decisions you record on signals and operations show up here, scored when their horizon arrives.",
      action: "Go to the portfolio",
    },
    structures: {
      title: "The catalog has not loaded yet",
      sentence: "The operation structures show up here once the catalog is loaded.",
    },
  },
  tableActions: "Actions",
  tabBar: {
    more: "More",
  },
  loading: "Loading…",
  errorScreen: {
    title: "Something went wrong",
    sentence: "This page could not be shown. Try again in a moment.",
    retry: "Try again",
    home: "Go to the watchlist",
    digest: (digest: string) => `Error code: ${digest}`,
  },
  notFoundScreen: {
    documentTitle: "Page not found",
    title: "Page not found",
    sentence: "The address does not exist, or the item was removed or is not yours.",
    home: "Go to the watchlist",
    signIn: "Sign in",
  },
};

const ptBR = {
  wordmark: "Fetha",
  search: {
    placeholder: "Buscar ativo, série ou estratégia",
    description: "Digite para buscar e escolha com as setas e o Enter.",
    shortcut: "Ctrl K",
    results: "Resultados da busca",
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
      expectation: "O que você espera",
      reading: "Leitura",
      chartReadings: "Leituras do gráfico",
      fundamentals: "Fundamentos",
      options: "Opções",
      relativeStrength: "Força",
      expectedRange: "Faixa",
      sentiment: "Sentimento e notícias",
      events: "Eventos",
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
      title: "Sua watchlist está vazia",
      sentence: "Adicione um ativo para ver o preço, a leitura do gráfico e os sinais dele.",
    },
    signals: {
      title: "Nenhum sinal ainda",
      sentence:
        "Toda noite o Fetha confere suas estratégias na sua watchlist. Entradas e saídas aparecem aqui.",
      action: "Ver estratégias",
    },
    strategies: {
      title: "Nenhuma estratégia ainda",
      sentence: "Comece por uma receita pronta: o Fetha monta e testa com dados do passado.",
      action: "Ver receitas prontas",
    },
    journal: {
      title: "Nenhuma decisão ainda",
      sentence:
        "As decisões que você registrar em sinais e operações aparecem aqui, com nota quando o prazo chegar.",
      action: "Ir para a carteira",
    },
    structures: {
      title: "O catálogo ainda não foi carregado",
      sentence: "As estruturas de operação aparecem aqui quando o catálogo for carregado.",
    },
  },
  tableActions: "Ações",
  tabBar: {
    more: "Mais",
  },
  loading: "Carregando…",
  errorScreen: {
    title: "Algo deu errado",
    sentence: "Não foi possível mostrar esta página. Tente de novo em instantes.",
    retry: "Tentar de novo",
    home: "Ir para a watchlist",
    digest: (digest: string) => `Código do erro: ${digest}`,
  },
  notFoundScreen: {
    documentTitle: "Página não encontrada",
    title: "Página não encontrada",
    sentence: "Este endereço não existe, o item foi removido ou não é seu.",
    home: "Ir para a watchlist",
    signIn: "Entrar",
  },
} satisfies typeof en;

export const shellStrings = { en, ptBR } as const;

export const t = shellStrings.ptBR;
