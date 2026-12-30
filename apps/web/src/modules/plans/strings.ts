const en = {
  summary: {
    fromView: {
      up: "Fetha built this {structure} on {ticker} because you expect it to rise and volatility is {ivRegime}.",
      down: "Fetha built this {structure} on {ticker} because you expect it to fall and volatility is {ivRegime}.",
      sideways:
        "Fetha built this {structure} on {ticker} because you expect it to move sideways and volatility is {ivRegime}.",
      big_move:
        "Fetha built this {structure} on {ticker} because you expect a big move, either way, and volatility is {ivRegime}.",
      unsure:
        "Fetha built this {structure} on {ticker} to fit the current, {ivRegime} volatility, since you have no view on direction.",
    },
    // No volatility reading at all (an asset with too little history, ticket #379): drops the
    // volatility clause entirely instead of naming it "any", which read as a literal,
    // nonsensical regime.
    fromViewNoIv: {
      up: "Fetha built this {structure} on {ticker} because you expect it to rise; there is not yet enough history to measure volatility.",
      down: "Fetha built this {structure} on {ticker} because you expect it to fall; there is not yet enough history to measure volatility.",
      sideways:
        "Fetha built this {structure} on {ticker} because you expect it to move sideways; there is not yet enough history to measure volatility.",
      big_move:
        "Fetha built this {structure} on {ticker} because you expect a big move, either way; there is not yet enough history to measure volatility.",
      unsure:
        "Fetha built this {structure} on {ticker} since you have no view on direction; there is not yet enough history to measure volatility.",
    },
    fromSuggestion: "Fetha built this {structure} on {ticker} from today's suggestion.",
    priceClose: (date: string) => ` Prices from the close on ${date}.`,
  },
  doesNotFit:
    "Even one lot of this {structure} loses more than your risk limit allows per operation; Fetha could not fit it.",
  ivRegimes: { low: "low", high: "high", normal: "normal", any: "any" },
  expectation: {
    title: (ticker: string) => `What do you expect from ${ticker}?`,
    answers: {
      up: "To rise",
      down: "To fall",
      sideways: "To move sideways",
      big_move: "A big move, either way",
      unsure: "Not sure",
    },
    hint: "Choose what you expect to use the three ways below.",
    today: {
      title: "See what holds today",
      body: "Fetha checks the ready recipes at the last close and builds those whose rule holds.",
      button: "Check the recipes",
      again: "Check again",
    },
    plan: {
      title: "Build a plan",
      body: "Fetha picks the structure and sizes it to your risk.",
      button: "Build plan",
    },
    history: {
      title: "Test on history",
      body: "Choose a ready recipe and see how it would have done in the last two years.",
      button: "Choose a recipe",
    },
    builderLink: "Prefer to pick the structure yourself? Open the builder",
  },
  view: {
    options: {
      up: "It rises",
      down: "It falls",
      sideways: "It stays flat",
      big_move: "It moves a lot",
      unsure: "Not sure",
    },
    submit: "Build plan",
    openQuestion: "What do you expect from the asset in the coming weeks?",
    tickerLabel: "Asset",
    tickerPlaceholder: "e.g. PETR4",
    invalidTicker: "Type the asset's code, such as PETR4.",
  },
  screen: {
    title: "Operation plan",
    newPlan: "New plan",
    numbers: {
      title: "Numbers",
      maxLoss: "Max loss",
      maxGain: "Max gain",
      breakEvens: "Break-even(s)",
      cashToday: "Cash today",
      riskUsed: "Share of your risk limit",
      unbounded: "Unbounded",
      riskUsedUnbounded: "Above any limit",
    },
    orders: {
      title: "Orders",
      side: "Side",
      instrument: "Instrument",
      quantity: "Quantity",
      limitPrice: "Unit limit price",
      total: "Total",
      buy: "Buy",
      sell: "Sell",
      call: (underlying: string, strike: string, expiry: string) =>
        `Call on ${underlying}, strike ${strike}, expires ${expiry}`,
      put: (underlying: string, strike: string, expiry: string) =>
        `Put on ${underlying}, strike ${strike}, expires ${expiry}`,
      stock: (ticker: string) => `${ticker} shares`,
      seriesCode: (ticker: string) => `code ${ticker}`,
    },
    rules: {
      title: "Rules",
      rollLabel: "Roll",
      rollApplies: (date: string) => `Consider rolling from ${date}`,
      rollDoesNotApply: "This structure is not rolled",
    },
    save: "Save plan",
    saving: "Saving...",
    saved: "Plan saved.",
    saveWaits: "Rebuild the plan in the notice at the top to save it.",
    savedEarlier:
      "An earlier version of this plan is already in your portfolio. Saving again creates another plan.",
    saveFailed: "Could not confirm the plan was saved. Check your portfolio before trying again.",
    goToPortfolio: "Go to your portfolio",
    doesNotFitTitle: "This plan does not fit your risk limit",
    errors: {
      invalid: "Could not build a plan for this request.",
      no_data: "There is not enough data to build a plan for this underlying today.",
      no_recipe: "The recipe book has no match for this view today.",
      unpriceable: "Fetha could not price this plan today.",
      does_not_fit: "Even one lot of this structure loses more than your risk limit allows.",
      stale_prices: "At least one leg's price is stale; Fetha will not build a plan on it.",
      no_market_price: "At least one leg has no market price today.",
      plan_changed: "This plan changed since you opened it; see the notice at the top of the page.",
      rate_limited: "Too many plans built in a short time; try again shortly.",
      invalid_adjustment: "This edit no longer matches the structure; try a different strike.",
      unavailable: "Could not build the plan now; try again.",
    },
    backToSuggestion: "Back to the suggestion",
    refusal: {
      limit: "Max loss per operation",
      oneLot: "Max loss of one lot",
      changeLimit: "Change the limit",
      openBuilder: "Open in the builder",
    },
    change: {
      newClose: (latest: string, shown: string) =>
        `There is already a close from ${latest}. This plan still uses the prices of ${shown}. Rebuilding uses the new prices and discards your adjustments. Adjusting and saving wait for the rebuild.`,
      changed:
        "Fetha's plan for this operation changed since you opened the page, because of your risk limit or corrected data. Rebuilding shows the current one and discards your adjustments.",
      rebuild: "Rebuild the plan",
      rebuildFailed: "Could not rebuild the plan; try again.",
    },
  },
  adjust: {
    title: "Adjust the plan",
    roleNames: { call: "call", put: "put", stock: "stock" },
    strikeLabel: (side: string, role: string) => `${side} ${role}, strike`,
    decreaseStrike: "Lower strike",
    increaseStrike: "Raise strike",
    lotsLabel: "Lots",
    decreaseLots: "One fewer lot",
    increaseLots: "One more lot",
    expiryLabel: "Expiry",
    preview: "Previewing, not yet official.",
    whatChanged: {
      title: "What changed from Fetha's plan",
      none: "Nothing changed yet.",
      lots: (from: number, to: number) => `Lots: ${String(from)} → ${String(to)}`,
      leg: (side: string, role: string, from: string, to: string) =>
        `${side} ${role}: ${from} → ${to}`,
    },
    reset: "Back to Fetha's plan",
    adjusting: "Repricing...",
    errors: {
      adjust_failed: "Fetha could not reprice this edit; try again.",
      expiry_remap_failed:
        "Could not move every leg to that expiry; the plan stays on its current one.",
    },
  },
  execute: {
    button: "I executed it",
    executed: "Executed",
    dialogTitle: "Record the actual fills",
    instrument: "Instrument",
    side: "Side",
    quantity: "Quantity",
    price: "Fill price",
    costs: "Costs",
    costsHint: "Enter the costs of each fill; type 0 if there were none.",
    date: "Date",
    submit: "Record fills",
    submitting: "Recording...",
    buy: "Buy",
    sell: "Sell",
    errors: {
      invalid_quantity: "Invalid quantity. Use a whole number, such as 1000 or 1.000.",
      invalid_input: "Check the fields: at least one is invalid.",
      not_found: "This plan could not be found.",
      already_executed: "This plan was already executed.",
      unknown_instrument: "At least one instrument is unknown to the reference data.",
      index_stock_leg: "A market index cannot be recorded as a stock fill.",
      not_a_session: "That date has no open trading session yet.",
      costs_required: "The costs of one or more fills are missing. If there were none, type 0.",
      rate_limited: "Too many fills recorded in a short time; try again shortly.",
      fills_unavailable: "At least one fill could not be grouped; try again.",
      repeat_in_operation:
        "One of these fills is already in another operation. Take it out of there first, or uncheck it if they are two.",
      operation_unavailable: "The target operation is no longer open.",
      empty: "No fills to group.",
      unknown_series: "At least one series is unknown to the reference data.",
      mixed_underlyings: "The fills do not all share the same underlying.",
      mixed_expiries: "The fills do not all share the same expiry.",
      unavailable: "Could not record the fills; try again.",
    },
  },
  signals: {
    panelTitle: "Plan alerts",
    empty: "No plan alert yet.",
    kinds: {
      target_hit: "Target hit",
      stop_hit: "Stop hit",
      roll_due: "Roll due",
      expiry_near: "Expiry near",
    },
    viewPortfolio: "View in the portfolio",
  },
} satisfies Record<string, unknown>;

const ptBR = {
  summary: {
    fromView: {
      up: "O Fetha montou essa {structure} em {ticker} porque você espera alta e a volatilidade está {ivRegime}.",
      down: "O Fetha montou essa {structure} em {ticker} porque você espera queda e a volatilidade está {ivRegime}.",
      sideways:
        "O Fetha montou essa {structure} em {ticker} porque você espera lateralização e a volatilidade está {ivRegime}.",
      big_move:
        "O Fetha montou essa {structure} em {ticker} porque você espera um movimento forte, para qualquer lado, e a volatilidade está {ivRegime}.",
      unsure:
        "O Fetha montou essa {structure} em {ticker} para a volatilidade atual, {ivRegime}, já que você não tem uma visão de direção.",
    },
    fromViewNoIv: {
      up: "O Fetha montou essa {structure} em {ticker} porque você espera alta; ainda não há histórico suficiente para medir a volatilidade.",
      down: "O Fetha montou essa {structure} em {ticker} porque você espera queda; ainda não há histórico suficiente para medir a volatilidade.",
      sideways:
        "O Fetha montou essa {structure} em {ticker} porque você espera lateralização; ainda não há histórico suficiente para medir a volatilidade.",
      big_move:
        "O Fetha montou essa {structure} em {ticker} porque você espera um movimento forte, para qualquer lado; ainda não há histórico suficiente para medir a volatilidade.",
      unsure:
        "O Fetha montou essa {structure} em {ticker} já que você não tem uma visão de direção; ainda não há histórico suficiente para medir a volatilidade.",
    },
    fromSuggestion: "O Fetha montou essa {structure} em {ticker} a partir da sugestão de hoje.",
    priceClose: (date: string) => ` Preços do fechamento de ${date}.`,
  },
  doesNotFit:
    "Mesmo um lote dessa {structure} perde mais do que o seu limite de risco permite por operação; o Fetha não conseguiu encaixar o plano.",
  ivRegimes: { low: "baixa", high: "alta", normal: "normal", any: "qualquer" },
  expectation: {
    title: (ticker: string) => `O que você espera de ${ticker}?`,
    answers: {
      up: "Que suba",
      down: "Que caia",
      sideways: "Que fique de lado",
      big_move: "Que se mexa muito, para qualquer lado",
      unsure: "Não sei",
    },
    hint: "Escolha o que você espera para usar os três caminhos abaixo.",
    today: {
      title: "Ver o que vale hoje",
      body: "O Fetha confere as receitas prontas no último fechamento e monta as que valem.",
      button: "Conferir as receitas",
      again: "Conferir de novo",
    },
    plan: {
      title: "Montar um plano",
      body: "O Fetha escolhe a estrutura e calcula o tamanho pelo seu risco.",
      button: "Montar plano",
    },
    history: {
      title: "Testar no histórico",
      body: "Escolha uma receita pronta e veja como ela teria se saído nos últimos dois anos.",
      button: "Escolher receita",
    },
    builderLink: "Prefere escolher a estrutura? Abrir o montador",
  },
  view: {
    options: {
      up: "Sobe",
      down: "Cai",
      sideways: "Fica de lado",
      big_move: "Se mexe muito",
      unsure: "Não sei",
    },
    submit: "Montar plano",
    openQuestion: "O que você espera do ativo nas próximas semanas?",
    tickerLabel: "Ativo",
    tickerPlaceholder: "ex.: PETR4",
    invalidTicker: "Digite o código do ativo, como PETR4.",
  },
  screen: {
    title: "Plano de operação",
    newPlan: "Novo plano",
    numbers: {
      title: "Números",
      maxLoss: "Perda máxima",
      maxGain: "Ganho máximo",
      breakEvens: "Ponto(s) de equilíbrio",
      cashToday: "Caixa hoje",
      riskUsed: "Parte do seu limite de risco",
      unbounded: "Ilimitado",
      riskUsedUnbounded: "Acima de qualquer limite",
    },
    orders: {
      title: "Ordens",
      side: "Lado",
      instrument: "Instrumento",
      quantity: "Quantidade",
      limitPrice: "Preço limite por unidade",
      total: "Total",
      buy: "Compra",
      sell: "Venda",
      call: (underlying: string, strike: string, expiry: string) =>
        `Call de ${underlying}, strike ${strike}, vence ${expiry}`,
      put: (underlying: string, strike: string, expiry: string) =>
        `Put de ${underlying}, strike ${strike}, vence ${expiry}`,
      stock: (ticker: string) => `Ações de ${ticker}`,
      seriesCode: (ticker: string) => `código ${ticker}`,
    },
    rules: {
      title: "Regras",
      rollLabel: "Rolagem",
      rollApplies: (date: string) => `Considere rolar a partir de ${date}`,
      rollDoesNotApply: "Essa estrutura não é rolada",
    },
    save: "Salvar plano",
    saving: "Salvando...",
    saved: "Plano salvo.",
    saveWaits: "Para salvar, refaça o plano no aviso do topo.",
    savedEarlier:
      "Uma versão anterior deste plano já está na carteira. Salvar de novo cria outro plano.",
    saveFailed:
      "Não deu para confirmar se o plano foi salvo. Confira a carteira antes de tentar de novo.",
    goToPortfolio: "Ir para a carteira",
    doesNotFitTitle: "Esse plano não cabe no seu limite de risco",
    errors: {
      invalid: "Não foi possível montar um plano para esse pedido.",
      no_data: "Não há dados suficientes para montar um plano desse ativo hoje.",
      no_recipe: "O receituário não tem uma receita para essa visão hoje.",
      unpriceable: "O Fetha não conseguiu precificar esse plano hoje.",
      does_not_fit: "Mesmo um lote dessa estrutura perde mais do que seu limite de risco permite.",
      stale_prices:
        "Pelo menos uma ponta está com preço desatualizado; o Fetha não monta o plano com ele.",
      no_market_price: "Pelo menos uma ponta não tem preço de mercado hoje.",
      plan_changed: "Esse plano mudou desde que você abriu; veja o aviso no topo da página.",
      rate_limited: "Muitos planos montados em pouco tempo; tente novamente em breve.",
      invalid_adjustment: "Esse ajuste não corresponde mais à estrutura; tente outro strike.",
      unavailable: "Não deu para montar o plano agora; tente de novo.",
    },
    backToSuggestion: "Voltar para a sugestão",
    refusal: {
      limit: "Perda máxima por operação",
      oneLot: "Perda máxima de um lote",
      changeLimit: "Mudar o limite",
      openBuilder: "Abrir no montador",
    },
    change: {
      newClose: (latest: string, shown: string) =>
        `Já há um fechamento de ${latest}. Este plano ainda usa os preços de ${shown}. Refazer usa os preços novos e descarta os seus ajustes. Para ajustar ou salvar, refaça o plano.`,
      changed:
        "O plano do Fetha para esta operação mudou desde que você abriu a página, por causa do seu limite de risco ou de dados corrigidos. Refazer mostra o plano atual e descarta os seus ajustes.",
      rebuild: "Refazer o plano",
      rebuildFailed: "Não deu para refazer o plano; tente de novo.",
    },
  },
  adjust: {
    title: "Ajustar o plano",
    roleNames: { call: "call", put: "put", stock: "ação" },
    strikeLabel: (side: string, role: string) => `${side} de ${role}, strike`,
    decreaseStrike: "Diminuir o strike",
    increaseStrike: "Aumentar o strike",
    lotsLabel: "Lotes",
    decreaseLots: "Um lote a menos",
    increaseLots: "Um lote a mais",
    expiryLabel: "Vencimento",
    preview: "Pré-visualização, ainda não é o valor oficial.",
    whatChanged: {
      title: "O que mudou em relação ao plano do Fetha",
      none: "Nada mudou ainda.",
      lots: (from: number, to: number) => `Lotes: ${String(from)} → ${String(to)}`,
      leg: (side: string, role: string, from: string, to: string) =>
        `${side} de ${role}: ${from} → ${to}`,
    },
    reset: "Voltar ao plano do Fetha",
    adjusting: "Reprecificando...",
    errors: {
      adjust_failed: "O Fetha não conseguiu reprecificar esse ajuste; tente de novo.",
      expiry_remap_failed:
        "Não foi possível mover todas as pontas para esse vencimento; o plano continua no vencimento atual.",
    },
  },
  execute: {
    button: "Executei",
    executed: "Executado",
    dialogTitle: "Registrar as execuções",
    instrument: "Instrumento",
    side: "Lado",
    quantity: "Quantidade",
    price: "Preço de execução",
    costs: "Custos",
    costsHint: "Informe os custos de cada execução; se não houve, digite 0,00.",
    date: "Data",
    submit: "Registrar execuções",
    submitting: "Registrando...",
    buy: "Compra",
    sell: "Venda",
    errors: {
      invalid_quantity: "Quantidade inválida. Use um número inteiro, como 1000 ou 1.000.",
      invalid_input: "Confira os campos: pelo menos um está inválido.",
      not_found: "Esse plano não foi encontrado.",
      already_executed: "Esse plano já foi executado.",
      unknown_instrument: "Pelo menos um instrumento é desconhecido para os dados de referência.",
      index_stock_leg: "Um índice de mercado não pode ser registrado como execução de ação.",
      not_a_session: "Essa data ainda não teve um pregão aberto.",
      costs_required: "Faltam os custos de uma ou mais execuções. Se não houve, digite 0,00.",
      rate_limited: "Muitas execuções registradas em pouco tempo; tente novamente em breve.",
      fills_unavailable: "Pelo menos uma execução não pôde ser agrupada; tente de novo.",
      repeat_in_operation:
        "Uma destas execuções já está em outra operação. Tire-a de lá primeiro ou desmarque, se forem duas.",
      operation_unavailable: "A operação de destino não está mais aberta.",
      empty: "Nenhuma execução para agrupar.",
      unknown_series: "Pelo menos uma série é desconhecida para os dados de referência.",
      mixed_underlyings: "As execuções não compartilham o mesmo ativo-objeto.",
      mixed_expiries: "As execuções não compartilham o mesmo vencimento.",
      unavailable: "Não foi possível registrar as execuções; tente de novo.",
    },
  },
  signals: {
    panelTitle: "Alertas de planos",
    empty: "Nenhum alerta de plano ainda.",
    kinds: {
      target_hit: "Alvo atingido",
      stop_hit: "Stop atingido",
      roll_due: "Rolagem no prazo",
      expiry_near: "Vencimento próximo",
    },
    viewPortfolio: "Ver na carteira",
  },
} satisfies typeof en;

export const plansStrings = { en, ptBR } as const;

export const t = plansStrings.ptBR;
