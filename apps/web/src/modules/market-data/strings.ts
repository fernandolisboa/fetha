const en = {
  reading: {
    title: "Asset reading",
    subtitle: (session: string) =>
      `Computed by the engine from the ${session} close. Templated sentences, no AI.`,
    noSession: "No close for this asset yet, so there is nothing to read.",
    unavailable: "Couldn't compute the reading. Try again later.",
    chipsLabel: "Reading",
    trend: {
      name: "Trend",
      label: { up: "Uptrend", down: "Downtrend", sideways: "No clear trend" },
      chip: { up: "up", down: "down", sideways: "sideways" },
      sentence: {
        up: "The price closed above its 50-session average, and that average is above the 200-session one: the classic uptrend shape.",
        down: "The price closed below its 50-session average, and that average is below the 200-session one: the classic downtrend shape.",
        sideways:
          "Price and its 50- and 200-session averages don't line up in one direction: the asset is moving sideways or changing course.",
      },
      missing: "The trend needs a candle in each of the last 200 sessions, and some are missing.",
      detail: (smaShort: string, smaLong: string) => `SMA 50 ${smaShort} · SMA 200 ${smaLong}`,
    },
    momentum: {
      name: "Momentum (RSI 14)",
      label: { oversold: "Oversold", neutral: "Neutral", overbought: "Overbought" },
      sentence: {
        oversold: (rsi: string) =>
          `RSI is ${rsi}, at 30 or below: recent falls were strong, and a bounce sometimes follows.`,
        neutral: (rsi: string) =>
          `RSI is ${rsi}, between 30 and 70: neither buying nor selling has been excessive.`,
        overbought: (rsi: string) =>
          `RSI is ${rsi}, at 70 or above: recent gains were strong, and a pullback sometimes follows.`,
      },
      missing: "Not enough sessions yet to compute the RSI.",
    },
    range: {
      name: "Daily range (ATR 14)",
      label: { calm: "Calm", normal: "Normal", wide: "Wide" },
      sentence: {
        calm: (atr: string, share: string) =>
          `On average it moves ${atr} a day (${share} of the price), up to 1.5%: short moves.`,
        normal: (atr: string, share: string) =>
          `On average it moves ${atr} a day (${share} of the price), between 1.5% and 3.5%.`,
        wide: (atr: string, share: string) =>
          `On average it moves ${atr} a day (${share} of the price), 3.5% or more: wide moves, so structures with a capped loss fit better.`,
      },
      missing: "Not enough sessions yet to compute the ATR.",
    },
    impliedVolatility: {
      name: "Implied volatility",
      label: { low: "Cheap options", normal: "Usual options", high: "Expensive options" },
      chip: { low: "IV low", normal: "IV normal", high: "IV high" },
      sentence: {
        low: (iv: string, rank: string) =>
          `Implied volatility is ${iv}, IV rank ${rank}: among the lowest of the last year. Options are relatively cheap, which favors buying options or debit spreads.`,
        normal: (iv: string, rank: string) =>
          `Implied volatility is ${iv}, IV rank ${rank}: within its usual range of the last year.`,
        high: (iv: string, rank: string) =>
          `Implied volatility is ${iv}, IV rank ${rank}: among the highest of the last year. Options are relatively expensive, which favors selling options or credit spreads.`,
      },
      noRank: (iv: string) =>
        `Implied volatility is ${iv}; saying whether that is high or low takes a point in each of the last 252 sessions, and some are missing.`,
      missing: "No implied-volatility index for this asset yet: it needs traded options.",
    },
    options: {
      name: "Options",
      label: { liquid: "Liquid options", thin: "Few options traded", none: "No options traded" },
      chip: "options",
      chipTitle: "Liquid options",
      sentence: {
        liquid: (count: number, session: string) =>
          `${String(count)} option series traded in the ${session} session.`,
        thin: (count: number, session: string) =>
          `Only ${String(count)} option series traded in the ${session} session. Building an operation may be hard: check each series' trades first.`,
        none: (session: string) =>
          `No option series of this asset traded in the ${session} session.`,
      },
      notListed: "This asset has no listed options at B3.",
      expiriesTitle: "Next expiries",
      expiry: (date: string, series: number, traded: number) =>
        `${date} · ${String(series)} series, ${String(traded)} traded`,
    },
  },
  instrument: {
    overline: "Instrument",
    adjusted: "Adjusted",
    nominal: "Nominal",
    priceLabel: "Price",
    chartModeLabel: "Chart mode",
    chartModes: { candles: "Candles", bars: "Bars", line: "Line", area: "Area" },
    volume: "Volume",
    noData: "No candle for this instrument yet.",
    unavailable: "Couldn't load the chart. Try again.",
  },
  marketIndex: {
    chipLabel: "Ibovespa",
    chipUnit: "Closing level, in points",
    chipSource: "B3",
    noData: "No close for the Ibovespa yet.",
  },
  optionSeries: {
    overline: "Option series",
    right: { call: "Call", put: "Put" },
    style: { american: "American", european: "European" },
    strike: (strike: string) => `Strike ${strike}`,
    expires: (date: string) => `Expires ${date}`,
    expired: (date: string) => `Expired ${date}`,
    openUnderlying: (underlying: string) => `Open ${underlying}`,
    prices: {
      title: "Recent sessions",
      subtitle: "Daily data from B3's COTAHIST file.",
      session: "Session",
      close: "Close",
      average: "Average",
      trades: "Trades",
      noTrades: "no trades",
      empty: "No session recorded for this series yet.",
    },
    history: {
      title: "Price and volatility history",
      subtitle: (sessions: number) =>
        `${sessions === 1 ? "The last session" : `Last ${String(sessions)} sessions`} with a record. Implied volatility is solved by the engine from each session's close (Black-Scholes).`,
      seriesClose: "Series close",
      underlyingClose: (underlying: string) => `${underlying} close`,
      impliedVolatility: "Implied volatility",
      noValue: "no value",
      volatilityUnavailable: "Not enough data to solve the implied volatility on these sessions.",
    },
  },
  optionRegistryBehind: (date: string) =>
    `Fetha's list of option series is from ${date}: series created since then are missing here.`,
  closingChain: {
    title: (ticker: string) => `${ticker} options`,
    subtitle: (ticker: string, close: string, session: string) =>
      `${ticker} closed at ${close} on ${session}. Every price is from that session.`,
    expiryLabel: "Expiry",
    expires: (date: string, sessions: number, from: string) =>
      `Expires ${date}, ${sessions === 1 ? "1 session" : `${String(sessions)} sessions`} after ${from}.`,
    call: "Call",
    strike: "Strike",
    put: "Put",
    nearest: "nearest the close",
    noTrade: "did not trade",
    noTradeOrUnlisted: "did not trade, or is missing from Fetha's list of series",
    openSeries: (series: string, right: string, strike: string, price: string) =>
      `${series}, ${right} strike ${strike}, ${price}`,
    footnote: (dash: string) =>
      `Click a price to open its series. Only strikes that traded in the session are listed; the highlighted one is nearest the close. Dash: ${dash}.`,
    notListed: (ticker: string) => `${ticker} has no listed options.`,
    notOnList: (ticker: string) => `Fetha knows no listed options on ${ticker}.`,
    noTrades: (ticker: string, session: string) =>
      `No monthly option on ${ticker} traded on ${session}.`,
    fullList: "Search every series in the builder",
  },
  exchangeRate: {
    overline: "Exchange rate",
    pairLabel: { USDBRL: "Dollar", EURBRL: "Euro" },
    chipPtax: "PTAX selling rate",
    chipSource: "Banco Central (Bacen)",
    note: "PTAX is the Central Bank's daily fixing, published around 1pm on Bacen's own business-day calendar; it is not a market close.",
    lastRate: (date: string) => `Last PTAX, ${date}`,
    noData: "No PTAX point for this pair yet.",
    chart: {
      legend: "Chart lines",
      average: (length: number) => `Average ${String(length)}`,
      levels: "Supports and resistances",
      role: { support: "Support", resistance: "Resistance" },
    },
    reading: {
      title: "Averages and supports",
      subtitle: (date: string) => `From the PTAX of ${date}`,
      unavailable: "Couldn't compute the reading of this PTAX.",
      trend: {
        title: "Trend",
        label: { up: "Up", down: "Down", sideways: "No clear trend" },
        sentence: {
          up: (short: number, long: number) =>
            `The PTAX is above its ${String(short)}-rate average, and that average is above the ${String(long)} one.`,
          down: (short: number, long: number) =>
            `The PTAX is below its ${String(short)}-rate average, and that average is below the ${String(long)} one.`,
          sideways: (short: number, long: number) =>
            `The PTAX and its ${String(short)} and ${String(long)} rate averages don't agree on a side.`,
        },
        missing: (length: number) =>
          `The trend needs ${String(length)} rates, and there aren't that many yet.`,
      },
      averages: {
        title: "Moving averages",
        above: (percent: string) => `PTAX ${percent} above the average`,
        below: (percent: string) => `PTAX ${percent} below the average`,
        equal: "PTAX equal to the average",
        lessThan: (percent: string) => `less than ${percent}`,
        missing: (length: number) => `needs ${String(length)} rates`,
      },
      levels: {
        title: "Supports and resistances",
        zone: (low: string, high: string) => `Zone from ${low} to ${high}`,
        point: (rate: string) => `Zone at ${rate}`,
        turns: (times: number, date: string) =>
          `The rate turned there ${String(times)} times, last on ${date}.`,
        entered: "The latest PTAX entered this zone.",
        inside: "The PTAX is inside this zone.",
        none: {
          support: (rates: number) =>
            `No support below the PTAX in the last ${String(rates)} rates.`,
          resistance: (rates: number) =>
            `No resistance above the PTAX in the last ${String(rates)} rates.`,
        },
        missing: (rates: number) =>
          `Looking for supports and resistances takes ${String(rates)} rates.`,
      },
      record: {
        title: "What this has shown",
        tested: "We tested the averages, supports and resistances on every PTAX from 1999 to 2026.",
        ordinary:
          "When the rate entered a support or a resistance, or was in a downtrend, no edge showed that could be told from chance.",
        pair: {
          USDBRL:
            "The dollar's uptrend was the only one with some edge, small and only over the next 5 rates. It may be chance: it comes from the early years and has nearly gone since 2017.",
          EURBRL: "With the euro, the uptrend showed no edge either.",
        },
        use: "Use the lines to place the rate, not as a forecast.",
      },
      how: {
        title: "How it is computed",
        averages: (lengths: string) =>
          `A moving average is the simple mean of the latest ${lengths} rates.`,
        levels: (turns: number, lookback: number, wait: number) =>
          `A support or resistance is a zone where the rate turned, up or down, at least ${String(turns)} times in the last ${String(lookback)} rates; a turn is confirmed only ${String(wait)} rates later.`,
        oneFigure: "PTAX is one figure a day, so a turn within the day is not seen.",
        lastLength: (first: string, last: string) => `${first} or ${last}`,
      },
    },
  },
  corporateActionPanel: {
    title: "Corporate-action factors",
    subtitle:
      "Type each split, reverse split or bonus from the company's own public notice. To correct a mistaken entry, enter the same ticker and ex-date again; 1 to 1 cancels it.",
    tickerLabel: "Ticker",
    exDateLabel: "Ex-date",
    sharesBeforeLabel: "From N shares",
    sharesAfterLabel: "to M shares",
    submit: "Save factor",
    saving: "Saving…",
    forbidden: "You are not allowed to do this.",
    invalidInput: "Check the ticker, ex-date and share counts.",
    notATradingSession: "That ex-date is not a trading session in the calendar (from 2024 on).",
    unknownTicker: "No candle is stored for that ticker yet.",
    unexpectedError: "Something went wrong; try again.",
    saved: (ratio: string, factor: string) => `Saved ${ratio}: factor ${factor}.`,
    listTitle: "Recorded factors",
    listEmpty: "No factor recorded yet.",
    ratio: (sharesBefore: number, sharesAfter: number) =>
      `${String(sharesBefore)} to ${String(sharesAfter)}`,
    factorColumn: "Factor",
    recordedAtColumn: "Recorded at",
  },
  companyStatements: {
    attribution:
      "Financial statements (DFP and ITR) filed with the CVM. Source: CVM open data (ODbL).",
  },
  companyFilings: {
    title: "Recent events",
    subtitle:
      "Material facts, market notices, shareholder notices and meetings filed with the CVM. Source: CVM open data (ODbL).",
    deliveredUntilToday: "CVM data up to today.",
    deliveredUntilYesterday: "CVM data up to yesterday.",
    deliveredUntil: (date: string) => `CVM data up to ${date}.`,
    deliveredOn: "Filed",
    categoryColumn: "Type",
    subject: "Subject",
    category: {
      material_fact: "Material fact",
      market_notice: "Market notice",
      shareholder_notice: "Shareholder notice",
      shareholder_meeting: "Shareholder meeting",
    },
    openDocument: (subject: string) => `${subject} (opens the document on the CVM site)`,
    notLoaded: "The CVM filings haven't been loaded yet; they arrive with the nightly update.",
    notACompany:
      "The CVM doesn't link this code to a listed company. ETFs, real-estate funds and BDRs don't file these documents.",
    empty: "No recent filing with the CVM.",
  },
};

const ptBR = {
  reading: {
    title: "Leitura do ativo",
    subtitle: (session: string) =>
      `Calculada pelo motor com o fechamento de ${session}. Frases prontas, sem IA.`,
    noSession: "Ainda não há fechamento deste ativo, então não há o que ler.",
    unavailable: "Não foi possível calcular a leitura. Tente mais tarde.",
    chipsLabel: "Leitura",
    trend: {
      name: "Tendência",
      label: {
        up: "Tendência de alta",
        down: "Tendência de baixa",
        sideways: "Sem tendência clara",
      },
      chip: { up: "alta", down: "baixa", sideways: "lateral" },
      sentence: {
        up: "O preço fechou acima da média dos últimos 50 pregões, e essa média está acima da de 200: é o desenho clássico de uma tendência de alta.",
        down: "O preço fechou abaixo da média dos últimos 50 pregões, e essa média está abaixo da de 200: é o desenho clássico de uma tendência de baixa.",
        sideways:
          "O preço e as médias de 50 e de 200 pregões não apontam para o mesmo lado: o ativo está andando de lado ou mudando de rumo.",
      },
      missing: "A tendência precisa do preço de cada um dos últimos 200 pregões, e falta algum.",
      detail: (smaShort: string, smaLong: string) => `Média 50 ${smaShort} · Média 200 ${smaLong}`,
    },
    momentum: {
      name: "Força (RSI 14)",
      label: { oversold: "Sobrevendido", neutral: "Neutro", overbought: "Sobrecomprado" },
      sentence: {
        oversold: (rsi: string) =>
          `O RSI está em ${rsi}, na faixa de 30 ou menos: as quedas recentes foram fortes, e às vezes vem um respiro depois.`,
        neutral: (rsi: string) =>
          `O RSI está em ${rsi}, entre 30 e 70: nem as compras nem as vendas estão exageradas.`,
        overbought: (rsi: string) =>
          `O RSI está em ${rsi}, na faixa de 70 ou mais: as altas recentes foram fortes, e às vezes vem uma correção depois.`,
      },
      missing: "Ainda faltam pregões para calcular o RSI.",
    },
    range: {
      name: "Oscilação diária (ATR 14)",
      label: { calm: "Calma", normal: "Normal", wide: "Larga" },
      sentence: {
        calm: (atr: string, share: string) =>
          `Em média o ativo anda ${atr} por dia (${share} do preço), até 1,5%: movimentos curtos.`,
        normal: (atr: string, share: string) =>
          `Em média o ativo anda ${atr} por dia (${share} do preço), entre 1,5% e 3,5%.`,
        wide: (atr: string, share: string) =>
          `Em média o ativo anda ${atr} por dia (${share} do preço), 3,5% ou mais: movimentos largos, então estruturas com perda limitada combinam melhor.`,
      },
      missing: "Ainda faltam pregões para calcular o ATR.",
    },
    impliedVolatility: {
      name: "Volatilidade implícita",
      label: { low: "Opções baratas", normal: "Opções no preço usual", high: "Opções caras" },
      chip: { low: "IV baixa", normal: "IV normal", high: "IV alta" },
      sentence: {
        low: (iv: string, rank: string) =>
          `A volatilidade implícita está em ${iv}, com IV rank ${rank}: entre as mais baixas do último ano. As opções estão relativamente baratas, o que favorece comprar opções ou montar travas compradas.`,
        normal: (iv: string, rank: string) =>
          `A volatilidade implícita está em ${iv}, com IV rank ${rank}: dentro da faixa usual do último ano.`,
        high: (iv: string, rank: string) =>
          `A volatilidade implícita está em ${iv}, com IV rank ${rank}: entre as mais altas do último ano. As opções estão relativamente caras, o que favorece vender opções ou montar travas vendidas.`,
      },
      noRank: (iv: string) =>
        `A volatilidade implícita está em ${iv}. Para dizer se isso é alto ou baixo, é preciso um valor em cada um dos últimos 252 pregões, e falta algum.`,
      missing:
        "Ainda não há índice de volatilidade implícita para este ativo: ele depende de opções negociadas.",
    },
    options: {
      name: "Opções",
      label: {
        liquid: "Opções líquidas",
        thin: "Poucas opções negociadas",
        none: "Sem opções negociadas",
      },
      chip: "opções",
      chipTitle: "Opções líquidas",
      sentence: {
        liquid: (count: number, session: string) =>
          `${String(count)} séries de opções tiveram negócios no pregão de ${session}.`,
        thin: (count: number, session: string) =>
          `Só ${String(count)} ${count === 1 ? "série teve" : "séries tiveram"} negócios no pregão de ${session}. Montar uma operação pode ser difícil: confira os negócios de cada série antes.`,
        none: (session: string) =>
          `Nenhuma série de opção deste ativo teve negócios no pregão de ${session}.`,
      },
      notListed: "Este ativo não tem opções listadas na B3.",
      expiriesTitle: "Próximos vencimentos",
      expiry: (date: string, series: number, traded: number) =>
        `${date} · ${String(series)} ${series === 1 ? "série" : "séries"}, ${String(traded)} com negócios`,
    },
  },
  instrument: {
    overline: "Ativo",
    adjusted: "Ajustada",
    nominal: "Nominal",
    priceLabel: "Preço",
    chartModeLabel: "Modo do gráfico",
    chartModes: { candles: "Candles", bars: "Barras", line: "Linha", area: "Área" },
    volume: "Volume",
    noData: "Ainda não há candle para este ativo.",
    unavailable: "Não foi possível carregar o gráfico. Tente novamente.",
  },
  marketIndex: {
    chipLabel: "Ibovespa",
    chipUnit: "Nível de fechamento, em pontos",
    chipSource: "B3",
    noData: "Ainda não há fechamento do Ibovespa.",
  },
  optionSeries: {
    overline: "Série de opção",
    right: { call: "Call", put: "Put" },
    style: { american: "Americana", european: "Europeia" },
    strike: (strike: string) => `Strike ${strike}`,
    expires: (date: string) => `Vence em ${date}`,
    expired: (date: string) => `Venceu em ${date}`,
    openUnderlying: (underlying: string) => `Ver ${underlying}`,
    prices: {
      title: "Últimos pregões",
      subtitle: "Dados diários do arquivo COTAHIST da B3.",
      session: "Pregão",
      close: "Fechamento",
      average: "Preço médio",
      trades: "Negócios",
      noTrades: "sem negócios",
      empty: "Ainda não há pregão registrado para esta série.",
    },
    history: {
      title: "Histórico de preço e volatilidade",
      subtitle: (sessions: number) =>
        `${sessions === 1 ? "Último pregão" : `Últimos ${String(sessions)} pregões`} com registro. A volatilidade implícita é calculada pelo motor a partir do fechamento de cada pregão (Black-Scholes).`,
      seriesClose: "Fechamento da série",
      underlyingClose: (underlying: string) => `Fechamento de ${underlying}`,
      impliedVolatility: "Volatilidade implícita",
      noValue: "sem valor",
      volatilityUnavailable:
        "Não há dados suficientes para calcular a volatilidade implícita nestes pregões.",
    },
  },
  optionRegistryBehind: (date: string) =>
    `A lista de séries de opções do Fetha é de ${date}: séries criadas depois disso não aparecem aqui.`,
  closingChain: {
    title: (ticker: string) => `Opções de ${ticker}`,
    subtitle: (ticker: string, close: string, session: string) =>
      `${ticker} fechou a ${close} em ${session}. Todos os preços são desse pregão.`,
    expiryLabel: "Vencimento",
    expires: (date: string, sessions: number, from: string) =>
      `Vence em ${date}, ${sessions === 1 ? "1 pregão" : `${String(sessions)} pregões`} depois de ${from}.`,
    call: "Call",
    strike: "Strike",
    put: "Put",
    nearest: "mais perto do fechamento",
    noTrade: "sem negócio",
    noTradeOrUnlisted: "sem negócio ou fora da lista de séries do Fetha",
    openSeries: (series: string, right: string, strike: string, price: string) =>
      `${series}, ${right} strike ${strike}, ${price}`,
    footnote: (dash: string) =>
      `Clique em um preço para abrir a série. Só aparecem strikes que negociaram no pregão; o destacado é o mais perto do fechamento. Traço: ${dash}.`,
    notListed: (ticker: string) => `Não há opções listadas de ${ticker}.`,
    notOnList: (ticker: string) => `O Fetha não conhece opções listadas de ${ticker}.`,
    noTrades: (ticker: string, session: string) =>
      `Nenhuma opção mensal de ${ticker} teve negócio em ${session}.`,
    fullList: "Buscar todas as séries no montador",
  },
  exchangeRate: {
    overline: "Câmbio",
    pairLabel: { USDBRL: "Dólar", EURBRL: "Euro" },
    chipPtax: "PTAX de venda",
    chipSource: "Banco Central (Bacen)",
    note: "A PTAX é a taxa de referência do Banco Central, divulgada por volta das 13h no calendário de dias úteis do próprio Bacen; não é um fechamento de mercado.",
    lastRate: (date: string) => `Última PTAX, ${date}`,
    noData: "Ainda não há cotação PTAX para este par.",
    chart: {
      legend: "Linhas do gráfico",
      average: (length: number) => `Média ${String(length)}`,
      levels: "Suportes e resistências",
      role: { support: "Suporte", resistance: "Resistência" },
    },
    reading: {
      title: "Médias e suportes",
      subtitle: (date: string) => `Pela PTAX de ${date}`,
      unavailable: "Não foi possível calcular a leitura desta PTAX.",
      trend: {
        title: "Tendência",
        label: { up: "Alta", down: "Baixa", sideways: "Sem tendência clara" },
        sentence: {
          up: (short: number, long: number) =>
            `A PTAX está acima da média de ${String(short)} cotações, e essa média está acima da média de ${String(long)}.`,
          down: (short: number, long: number) =>
            `A PTAX está abaixo da média de ${String(short)} cotações, e essa média está abaixo da média de ${String(long)}.`,
          sideways: (short: number, long: number) =>
            `A PTAX e as médias de ${String(short)} e de ${String(long)} cotações não apontam para o mesmo lado.`,
        },
        missing: (length: number) =>
          `A tendência precisa de ${String(length)} cotações, e ainda não há tantas.`,
      },
      averages: {
        title: "Médias móveis",
        above: (percent: string) => `PTAX ${percent} acima da média`,
        below: (percent: string) => `PTAX ${percent} abaixo da média`,
        equal: "PTAX igual à média",
        lessThan: (percent: string) => `menos de ${percent}`,
        missing: (length: number) => `precisa de ${String(length)} cotações`,
      },
      levels: {
        title: "Suportes e resistências",
        zone: (low: string, high: string) => `Faixa de ${low} a ${high}`,
        point: (rate: string) => `Faixa em ${rate}`,
        turns: (times: number, date: string) =>
          `A cotação mudou de direção ali ${String(times)} vezes, a última em ${date}.`,
        entered: "A última PTAX entrou nessa faixa.",
        inside: "A PTAX está dentro dessa faixa.",
        none: {
          support: (rates: number) =>
            `Nenhum suporte abaixo da PTAX nas últimas ${String(rates)} cotações.`,
          resistance: (rates: number) =>
            `Nenhuma resistência acima da PTAX nas últimas ${String(rates)} cotações.`,
        },
        missing: (rates: number) =>
          `Para procurar suportes e resistências são necessárias ${String(rates)} cotações.`,
      },
      record: {
        title: "O que isso já mostrou",
        tested:
          "Testamos as médias, os suportes e as resistências em todas as cotações PTAX de 1999 a 2026.",
        ordinary:
          "Quando a cotação entrou em um suporte ou em uma resistência, ou estava em tendência de baixa, não apareceu nenhuma vantagem que desse para distinguir do acaso.",
        pair: {
          USDBRL:
            "A tendência de alta do dólar foi a única com alguma vantagem, pequena e só nas 5 cotações seguintes. Pode ser acaso: ela vem dos primeiros anos e quase sumiu desde 2017.",
          EURBRL: "Com o euro, a tendência de alta também não mostrou vantagem.",
        },
        use: "Use as linhas para se situar, não como previsão.",
      },
      how: {
        title: "Como se calcula",
        averages: (lengths: string) =>
          `A média móvel é a média simples das cotações mais recentes: ${lengths} delas.`,
        levels: (turns: number, lookback: number, wait: number) =>
          `Suporte ou resistência é uma faixa em que a cotação mudou de direção, para cima ou para baixo, pelo menos ${String(turns)} vezes nas últimas ${String(lookback)} cotações. Uma mudança de direção só é confirmada ${String(wait)} cotações depois.`,
        oneFigure: "A PTAX é um número só por dia: o que a cotação fez durante o dia não aparece.",
        lastLength: (first: string, last: string) => `${first} ou ${last}`,
      },
    },
  },
  corporateActionPanel: {
    title: "Fatores de evento corporativo",
    subtitle:
      "Digite cada desdobramento, grupamento ou bonificação a partir do aviso público da empresa. Para corrigir um lançamento errado, informe o mesmo ticker e a mesma data-ex de novo; 1 para 1 cancela o lançamento.",
    tickerLabel: "Ticker",
    exDateLabel: "Data-ex",
    sharesBeforeLabel: "De N ações",
    sharesAfterLabel: "para M ações",
    submit: "Salvar fator",
    saving: "Salvando…",
    forbidden: "Você não tem permissão para fazer isso.",
    invalidInput: "Confira o ticker, a data-ex e as quantidades de ações.",
    notATradingSession: "Essa data-ex não é um pregão no calendário (a partir de 2024).",
    unknownTicker: "Ainda não há candle registrado para esse ticker.",
    unexpectedError: "Algo deu errado; tente de novo.",
    saved: (ratio: string, factor: string) => `${ratio} salvo: fator ${factor}.`,
    listTitle: "Fatores registrados",
    listEmpty: "Nenhum fator registrado ainda.",
    ratio: (sharesBefore: number, sharesAfter: number) =>
      `${String(sharesBefore)} para ${String(sharesAfter)}`,
    factorColumn: "Fator",
    recordedAtColumn: "Registrado em",
  },
  companyStatements: {
    attribution:
      "Demonstrações financeiras (DFP e ITR) entregues à CVM. Fonte: dados abertos da CVM (ODbL).",
  },
  companyFilings: {
    title: "Eventos recentes",
    subtitle:
      "Fatos relevantes, comunicados, avisos aos acionistas e assembleias entregues à CVM. Fonte: dados abertos da CVM (ODbL).",
    deliveredUntilToday: "Dados da CVM até hoje.",
    deliveredUntilYesterday: "Dados da CVM até ontem.",
    deliveredUntil: (date: string) => `Dados da CVM até ${date}.`,
    deliveredOn: "Entrega",
    categoryColumn: "Tipo",
    subject: "Assunto",
    category: {
      material_fact: "Fato relevante",
      market_notice: "Comunicado ao mercado",
      shareholder_notice: "Aviso aos acionistas",
      shareholder_meeting: "Assembleia",
    },
    openDocument: (subject: string) => `${subject} (abre o documento no site da CVM)`,
    notLoaded:
      "Os documentos da CVM ainda não foram carregados; eles chegam na atualização noturna.",
    notACompany:
      "A CVM não associa este código a uma companhia aberta. ETFs, fundos imobiliários e BDRs não entregam esses documentos.",
    empty: "Nenhum documento recente entregue à CVM.",
  },
} satisfies typeof en;

export const marketDataStrings = { en, ptBR } as const;

export const t = marketDataStrings.ptBR;
