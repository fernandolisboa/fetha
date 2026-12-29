// The ranking table and the asset panel show the same five metrics under the same names;
// defined once per locale and referenced by both so they can never drift apart.
const metricLabelsEn = {
  earningsYield: "EBIT/EV",
  returnOnCapital: "Return on capital (ROC)",
  evToEbit: "EV/EBIT",
  enterpriseValue: "Enterprise value (EV)",
  marketCap: "Market cap",
};

const en = {
  ranking: {
    session: (date: string) => `Snapshot of the ${date} close`,
    rankedCount: (count: number) =>
      count === 1 ? "1 company ranked" : `${String(count)} companies ranked`,
    showing: (shown: number) => `showing the first ${String(shown)}`,
    emptyTitle: "No ranking yet",
    unreadableTitle: "The ranking is unavailable",
    empty:
      "The ranking appears after the next nightly run, once B3's closing prices and the companies' statements have been read.",
    unreadable:
      "The stored ranking could not be read right now. The numbers come back once the nightly run writes a new snapshot.",
    noneRanked: "No company passes these filters. Lower the liquidity floor or include utilities.",
    orderHint: {
      magic:
        "Greenblatt's Magic Formula: the sum of the earnings yield rank and the return on capital rank, lowest first.",
      valor: "Earnings yield alone: the most operating profit per real of enterprise value first.",
      qualidade: "Return on capital alone: the most operating profit per real of capital first.",
    },
    controls: {
      order: "Ranking",
      orders: { magic: "Magic Formula", valor: "Value", qualidade: "Quality" },
      top: "Rows",
      tops: { "20": "Top 20", "30": "Top 30", "50": "Top 50", todas: "All" },
      liquidity: "Minimum liquidity",
      liquidities: {
        "0": "No minimum",
        "500000": "R$ 500 thousand/day",
        "1000000": "R$ 1 million/day",
        "3000000": "R$ 3 million/day",
        "10000000": "R$ 10 million/day",
      },
      utilities: "Include utilities",
    },
    columns: {
      position: "#",
      ticker: "Ticker",
      company: "Company",
      ...metricLabelsEn,
      liquidity: "Liquidity (R$/day)",
      statement: "Statement",
    },
    rankOf: (rank: number) => `#${String(rank)}`,
    rankLabel: (rank: number) => `rank ${String(rank)}`,
    flagsLabel: (ticker: string) => `Notes on the figures of ${ticker}`,
    source:
      "Figures from each company's latest statements delivered to the CVM and B3's closing prices, computed after each close.",
  },
  excluded: {
    title: (count: number) => `Out of the ranking (${String(count)})`,
    reasons: {
      financial: {
        label: "Financial companies",
        sentence:
          "Banks, insurers and other financial companies use another chart of accounts, where operating profit and capital mean something else.",
      },
      utility: {
        label: "Utilities",
        sentence:
          "Electricity, water and gas companies are left out while utilities are not included.",
      },
      no_statement: {
        label: "No statement",
        sentence: "No statement delivered to the CVM that the formulas can read.",
      },
      stale_statement: {
        label: "Statement too old",
        sentence: "The newest statement ends more than 200 days before this close.",
      },
      incomplete_statement: {
        label: "Statement incomplete",
        sentence:
          "The statement lacks a line the formulas need, or the last twelve months cannot be pieced together.",
      },
      no_price: {
        label: "No price",
        sentence: "None of the company's share classes closed in the last 42 sessions.",
      },
      no_share_count: {
        label: "No share count",
        sentence:
          "B3's registry has no recent share count for the company, or a corporate action made it out of date.",
      },
      non_positive_ebit: {
        label: "Operating loss",
        sentence: "Operating profit over the last twelve months is zero or negative.",
      },
      non_positive_enterprise_value: {
        label: "Enterprise value zero or negative",
        sentence:
          "Cash exceeds market cap plus debt, so operating profit over enterprise value means nothing.",
      },
      non_positive_capital: {
        label: "Capital employed zero or negative",
        sentence:
          "The operation runs on negative capital, so operating profit over capital means nothing.",
      },
      below_liquidity: {
        label: "Below the liquidity minimum",
        sentence: "Trades less per day, on average over 42 sessions, than the chosen minimum.",
      },
    },
  },
  flags: {
    priced_at_other_class:
      "One share class did not trade in the last 42 sessions and is priced at the other class's close.",
    unlisted_class_estimated:
      "One share class is not listed on B3; its count is estimated from the capital filed with the CVM.",
    share_count_unconfirmed:
      "B3's share count could not be confirmed against the capital filed with the CVM (the numbers do not match, or the statement carries no capital table); the market cap may be off.",
  },
  panel: {
    title: "Fundamentals",
    session: (date: string) => `Snapshot of the ${date} close.`,
    figures: {
      ...metricLabelsEn,
      ebit: "EBIT (12 months)",
      capitalEmployed: "Capital employed",
    },
    statement: (form: string, date: string) => `${form} ending ${date}`,
    statementLabel: "Statement",
    openDocument: "Open on the CVM",
    openDocumentLabel: (form: string, date: string) =>
      `Open the ${form} ending ${date} on the CVM website`,
    status: {
      financial:
        "A financial company uses another chart of accounts, where operating profit and capital mean something else, so it is left out of these figures.",
      no_statement: "No statement delivered to the CVM that the formulas can read yet.",
      stale_statement:
        "The newest statement ends more than 200 days before this close, so the figures are not computed.",
      incomplete_statement:
        "The statement lacks a line the formulas need, or the last twelve months cannot be pieced together.",
      no_price:
        "None of the company's share classes closed in the last 42 sessions, so there is no market cap.",
      no_share_count:
        "B3's registry has no recent share count for the company, so there is no market cap.",
    },
    rankingLink: "See the ranking",
  },
  form: { quarterly: "ITR", annual: "DFP" },
  missing: "—",
};

const metricLabelsPtBR = {
  earningsYield: "EBIT/EV",
  returnOnCapital: "Retorno sobre o capital (ROC)",
  evToEbit: "EV/EBIT",
  enterpriseValue: "Valor da firma (EV)",
  marketCap: "Valor de mercado",
};

const ptBR = {
  ranking: {
    session: (date: string) => `Retrato do fechamento de ${date}`,
    rankedCount: (count: number) =>
      count === 1 ? "1 empresa no ranking" : `${String(count)} empresas no ranking`,
    showing: (shown: number) => `mostrando as ${String(shown)} primeiras`,
    emptyTitle: "Ainda não há ranking",
    unreadableTitle: "O ranking está indisponível",
    empty:
      "O ranking aparece depois da próxima rodada noturna, quando os fechamentos da B3 e os balanços das empresas já tiverem sido lidos.",
    unreadable:
      "O ranking guardado não pôde ser lido agora. Os números voltam quando a rodada noturna gravar um novo retrato.",
    noneRanked:
      "Nenhuma empresa passa por estes filtros. Baixe a liquidez mínima ou inclua as utilidades públicas.",
    orderHint: {
      magic:
        "A Magic Formula de Greenblatt soma a posição da empresa em dois rankings, o de EBIT/EV e o de retorno sobre o capital; a menor soma vem primeiro.",
      valor:
        "Só o EBIT/EV: primeiro quem entrega mais lucro operacional por real do valor da firma.",
      qualidade:
        "Só o retorno sobre o capital: primeiro quem tira mais lucro operacional de cada real de capital.",
    },
    controls: {
      order: "Ranking",
      orders: { magic: "Magic Formula", valor: "Valor", qualidade: "Qualidade" },
      top: "Linhas",
      tops: { "20": "20 primeiras", "30": "30 primeiras", "50": "50 primeiras", todas: "Todas" },
      liquidity: "Liquidez mínima",
      liquidities: {
        "0": "Sem mínimo",
        "500000": "R$ 500 mil/dia",
        "1000000": "R$ 1 mi/dia",
        "3000000": "R$ 3 mi/dia",
        "10000000": "R$ 10 mi/dia",
      },
      utilities: "Incluir utilidades públicas",
    },
    columns: {
      position: "#",
      ticker: "Código",
      company: "Empresa",
      ...metricLabelsPtBR,
      liquidity: "Liquidez (R$/dia)",
      statement: "Balanço",
    },
    rankOf: (rank: number) => `${String(rank)}º`,
    rankLabel: (rank: number) => `${String(rank)}º lugar`,
    flagsLabel: (ticker: string) => `Ressalvas sobre os números de ${ticker}`,
    source:
      "Números tirados dos balanços mais recentes que cada empresa entregou à CVM e dos fechamentos da B3, calculados depois de cada pregão.",
  },
  excluded: {
    title: (count: number) => `Fora do ranking (${String(count)})`,
    reasons: {
      financial: {
        label: "Empresas financeiras",
        sentence:
          "Bancos, seguradoras e outras financeiras usam outro plano de contas, em que lucro operacional e capital querem dizer outra coisa.",
      },
      utility: {
        label: "Utilidades públicas",
        sentence:
          "Empresas de energia elétrica, saneamento, água e gás. Ficam de fora enquanto “Incluir utilidades públicas” estiver desligado.",
      },
      no_statement: {
        label: "Sem balanço",
        sentence: "Nenhum balanço entregue à CVM que as fórmulas consigam ler.",
      },
      stale_statement: {
        label: "Balanço antigo",
        sentence: "O balanço mais recente termina mais de 200 dias antes deste fechamento.",
      },
      incomplete_statement: {
        label: "Balanço incompleto",
        sentence:
          "Falta no balanço uma linha de que as fórmulas precisam, ou não dá para montar os últimos doze meses.",
      },
      no_price: {
        label: "Sem cotação",
        sentence: "Nenhuma classe de ações da empresa fechou nos últimos 42 pregões.",
      },
      no_share_count: {
        label: "Sem quantidade de ações",
        sentence:
          "O cadastro da B3 não traz uma quantidade de ações recente da empresa, ou um evento societário a deixou desatualizada.",
      },
      non_positive_ebit: {
        label: "Prejuízo operacional",
        sentence: "O lucro operacional dos últimos doze meses é zero ou negativo.",
      },
      non_positive_enterprise_value: {
        label: "Valor da firma zero ou negativo",
        sentence:
          "O caixa supera o valor de mercado somado à dívida, então o EBIT/EV não tem sentido.",
      },
      non_positive_capital: {
        label: "Capital empregado zero ou negativo",
        sentence:
          "A operação roda com capital negativo, então o retorno sobre o capital não tem sentido.",
      },
      below_liquidity: {
        label: "Abaixo da liquidez mínima",
        sentence: "Negocia por dia, na média dos últimos 42 pregões, menos que o mínimo escolhido.",
      },
    },
  },
  flags: {
    priced_at_other_class:
      "Uma classe de ações não negociou nos últimos 42 pregões e foi avaliada pelo fechamento da outra classe.",
    unlisted_class_estimated:
      "Uma classe de ações não é listada na B3; a quantidade dela foi estimada pelo capital informado à CVM.",
    share_count_unconfirmed:
      "A quantidade de ações da B3 não pôde ser conferida com o capital informado à CVM (os números não batem ou o balanço não traz o capital); o valor de mercado pode estar distorcido.",
  },
  panel: {
    title: "Fundamentos",
    session: (date: string) => `Retrato do fechamento de ${date}.`,
    figures: {
      ...metricLabelsPtBR,
      ebit: "EBIT (12 meses)",
      capitalEmployed: "Capital empregado",
    },
    statement: (form: string, date: string) => `${form} de ${date}`,
    statementLabel: "Balanço",
    openDocument: "Abrir na CVM",
    openDocumentLabel: (form: string, date: string) => `Abrir o ${form} de ${date} no site da CVM`,
    status: {
      financial:
        "Empresa financeira usa outro plano de contas, em que lucro operacional e capital querem dizer outra coisa, por isso fica de fora destes números.",
      no_statement: "Ainda não há balanço entregue à CVM que as fórmulas consigam ler.",
      stale_statement:
        "O balanço mais recente termina mais de 200 dias antes deste fechamento, por isso os números não são calculados.",
      incomplete_statement:
        "Falta no balanço uma linha de que as fórmulas precisam, ou não dá para montar os últimos doze meses.",
      no_price:
        "Nenhuma classe de ações da empresa fechou nos últimos 42 pregões, por isso não há valor de mercado.",
      no_share_count:
        "O cadastro da B3 não traz uma quantidade de ações recente da empresa, por isso não há valor de mercado.",
    },
    rankingLink: "Ver o ranking",
  },
  form: { quarterly: "ITR", annual: "DFP" },
  missing: "—",
} satisfies typeof en;

export const fundamentalsStrings = { en, ptBR } as const;

export const t = fundamentalsStrings.ptBR;
