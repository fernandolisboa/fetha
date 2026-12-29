const timesPt = (ratio: string): string =>
  `${ratio} ${Number(ratio.replace(",", ".")) < 2 ? "vez" : "vezes"}`;

const en = {
  groups: {
    levels: "Support and resistance",
    breakout: "Breakout",
    retracement: "Fibonacci",
    head_and_shoulders: "Head and shoulders",
    double: "Double top or bottom",
    expected_range: "Expected range",
  },
  valuesIn: "The lines' values are in",
  legendLabel: "Drawings on the chart",
  nominalNotice: "The drawings use the adjusted price.",
  seeAdjusted: "See adjusted",
  axis: {
    support: "Support",
    resistance: "Resistance",
    channelHigh: (sessions: number) => `High ${String(sessions)}`,
    channelLow: (sessions: number) => `Low ${String(sessions)}`,
  },
  panel: {
    title: "Chart readings",
    subtitle: (session: string) =>
      `Fixed rules applied to the ${session} close. Not a recommendation to buy or sell.`,
    loadError: "Couldn't compute the readings. Try again later.",
    shortHistory: (sessions: number) =>
      `Not enough history yet: ${String(sessions)} sessions are needed.`,
    nothing: "No reading at the last close.",
    allTechniques: "See every technique",
    state: { started: "Started this session", holding: "Holding", drawn: "Drawing only" },
    history: { show: "See the history" },
    names: {
      levels: "Support and resistance",
      breakout: "Breakout",
      retracement: "Fibonacci",
      head_and_shoulders: "Head and shoulders",
      inverse_head_and_shoulders: "Inverse head and shoulders",
      double_top: "Double top",
      double_bottom: "Double bottom",
    },
    footer: (tickers: number, from: string, to: string) =>
      `Measured on the ${String(tickers)} most traded assets, from ${from} to ${to}, close to close, without costs or taxes.`,
    noOutcomes: "The readings' history comes out with the next nightly run.",
  },
  sentences: {
    levels: (turns: number, sessions: number) =>
      `The price has stopped and turned at these points at least ${turns === 2 ? "twice" : `${String(turns)} times`} in the last ${String(sessions)} sessions.`,
    supports: (prices: string) => `Support: ${prices}.`,
    resistances: (prices: string) => `Resistance: ${prices}.`,
    supportTest: (low: string, high: string | null) =>
      `It fell to the ${high === null ? `${low} support` : `support zone from ${low} to ${high}`} and did not close below it. Chart readers expect a rise.`,
    resistanceTest: (low: string, high: string | null) =>
      `It rose to the ${high === null ? `${low} resistance` : `resistance zone from ${low} to ${high}`} and did not close above it. Chart readers expect a fall.`,
    breakoutUp: (level: string, sessions: number, volume: string | null) =>
      `It closed above ${level}, the high of the previous ${String(sessions)} sessions${volume ? `, with ${volume} times the average traded quantity` : ""}. Chart readers expect it to keep rising.`,
    breakoutDown: (level: string, sessions: number, volume: string | null) =>
      `It closed below ${level}, the low of the previous ${String(sessions)} sessions${volume ? `, with ${volume} times the average traded quantity` : ""}. Chart readers expect it to keep falling.`,
    volume: (ratio: string) => ratio,
    upswing: (from: string, to: string, share: string) =>
      `It rose from ${from} to ${to} and has given back ${share} of that rise.`,
    downswing: (from: string, to: string, share: string) =>
      `It fell from ${from} to ${to} and has recovered ${share} of that fall.`,
    upswingInside: (low: string, high: string) =>
      `Between ${low} and ${high}, Fibonacci readers expect the rise to resume.`,
    downswingInside: (low: string, high: string) =>
      `Between ${low} and ${high}, Fibonacci readers expect the fall to resume.`,
    retracementLevel: (ratio: string, price: string) => `${ratio} at ${price}`,
    retracementLevels: (levels: string) => `Fibonacci levels: ${levels}.`,
    outsideBand: (low: string, high: string) =>
      `The reading only holds between ${low} and ${high}.`,
    figure: {
      head_and_shoulders: (date: string) =>
        `It made three tops, the middle one higher, and on ${date} closed below the line joining the troughs between them. Chart readers expect a fall.`,
      inverse_head_and_shoulders: (date: string) =>
        `It made three troughs, the middle one lower, and on ${date} closed above the line joining the tops between them. Chart readers expect a rise.`,
      double_top: (date: string, price: string) =>
        `It stopped twice near ${price} and on ${date} closed below the trough between the two tops. Chart readers expect a fall.`,
      double_bottom: (date: string, price: string) =>
        `It stopped twice near ${price} and on ${date} closed above the top between the two troughs. Chart readers expect a rise.`,
    },
    priceJump: (date: string, share: string) =>
      `On ${date} the price opened worth ${share} of the previous close, and Fetha does not have this event's adjustment. The readings only count what came after.`,
  },
  record: {
    kind: {
      support_test: "Support test",
      resistance_test: "Resistance test",
      breakout_up: "Upward breakout",
      breakout_down: "Downward breakout",
      upswing_retracement: "Retracement of a rise",
      downswing_retracement: "Retracement of a fall",
      head_and_shoulders: "Head and shoulders",
      inverse_head_and_shoulders: "Inverse head and shoulders",
      double_top: "Double top",
      double_bottom: "Double bottom",
    },
    verdict: {
      no_difference: () =>
        "Historically, it was no different from an ordinary session: chance alone explains the gap between the rates.",
      better: (comparisons: number) =>
        `Historically, it did better than an ordinary session. These are ${String(comparisons)} comparisons at once: an isolated difference may still be chance.`,
      worse: (comparisons: number) =>
        `Historically, it did worse than an ordinary session. These are ${String(comparisons)} comparisons at once: an isolated difference may still be chance.`,
      mixed: (comparisons: number) =>
        `Historically, it did better over one horizon and worse over another. These are ${String(comparisons)} comparisons at once: an isolated difference may still be chance.`,
      insufficient_sample: () => "It showed up too few times to measure.",
    },
    columns: {
      horizon: "Horizon",
      occurrences: "Times",
      rate: "Went the expected way",
      ordinary: "Ordinary session",
      verdict: "Conclusion",
    },
    horizon: (sessions: number) => `${String(sessions)} sessions`,
    insufficient: "insufficient sample",
    rowVerdict: {
      better_than_ordinary: "better",
      worse_than_ordinary: "worse",
      no_difference: "no difference",
    },
  },
  ask: {
    levels: (ticker: string) => `What do ${ticker}'s supports and resistances mean now?`,
    breakout_up: (ticker: string) =>
      `${ticker} broke its high. What does that mean, and does it usually work?`,
    breakout_down: (ticker: string) =>
      `${ticker} lost its low. What does that mean, and does it usually work?`,
    retracement: (ticker: string) =>
      `What does ${ticker}'s Fibonacci show now, and does it usually work?`,
    head_and_shoulders: (ticker: string) =>
      `${ticker}'s chart made a head and shoulders. What does that mean, and does it usually work?`,
    inverse_head_and_shoulders: (ticker: string) =>
      `${ticker}'s chart made an inverse head and shoulders. What does that mean, and does it usually work?`,
    double_top: (ticker: string) =>
      `${ticker}'s chart made a double top. What does that mean, and does it usually work?`,
    double_bottom: (ticker: string) =>
      `${ticker}'s chart made a double bottom. What does that mean, and does it usually work?`,
  },
  notices: {
    title: "Readings on your assets",
    subtitle: (session: string) => `${session} close. Not a recommendation to buy or sell.`,
    nothing: "No reading holding on your assets.",
    unread: (count: number) =>
      count === 1
        ? "1 asset of yours has not been read at this close yet. It joins the reading of the next close."
        : `${String(count)} assets of yours have not been read at this close yet. They join the reading of the next close.`,
    isNew: "new",
    history: {
      no_difference: "history: no different from an ordinary session",
      better: "history: better than an ordinary session",
      worse: "history: worse than an ordinary session",
      mixed: "history: varies with the horizon",
      insufficient_sample: "history: insufficient sample",
      not_calculated: "history: not calculated yet",
    },
    see: "See on the chart",
    ask: "Ask about this",
    more: (count: number) => `See ${String(count)} more`,
    less: "See less",
    sentence: {
      breakout_up: (sessions: number, level: string) =>
        `broke the ${String(sessions)}-session high (${level})`,
      breakout_down: (sessions: number, level: string) =>
        `lost the ${String(sessions)}-session low (${level})`,
      support_test: (low: string, high: string | null) =>
        `tested the ${high === null ? low : `${low} to ${high}`} support and did not close below it`,
      resistance_test: (low: string, high: string | null) =>
        `tested the ${high === null ? low : `${low} to ${high}`} resistance and did not close above it`,
      upswing_retracement: (share: string) =>
        `gave back ${share} of the last rise (Fibonacci band)`,
      downswing_retracement: (share: string) =>
        `recovered ${share} of the last fall (Fibonacci band)`,
      head_and_shoulders: (date: string) => `confirmed a head and shoulders on ${date}`,
      inverse_head_and_shoulders: (date: string) =>
        `confirmed an inverse head and shoulders on ${date}`,
      double_top: (date: string) => `confirmed a double top on ${date}`,
      double_bottom: (date: string) => `confirmed a double bottom on ${date}`,
    },
  },
};

const ptBR: typeof en = {
  groups: {
    levels: "Suportes e resistências",
    breakout: "Rompimento",
    retracement: "Fibonacci",
    head_and_shoulders: "Ombro-cabeça-ombro",
    double: "Topo ou fundo duplo",
    expected_range: "Faixa esperada",
  },
  valuesIn: "Os valores das linhas estão em",
  legendLabel: "Desenhos no gráfico",
  nominalNotice: "Os desenhos usam o preço ajustado.",
  seeAdjusted: "Ver ajustado",
  axis: {
    support: "Suporte",
    resistance: "Resistência",
    channelHigh: (sessions) => `Máxima ${String(sessions)}`,
    channelLow: (sessions) => `Mínima ${String(sessions)}`,
  },
  panel: {
    title: "Leituras do gráfico",
    subtitle: (session) =>
      `Regras fixas aplicadas ao fechamento de ${session}. Não é indicação de compra ou venda.`,
    loadError: "Não foi possível calcular as leituras. Tente mais tarde.",
    shortHistory: (sessions) =>
      `Ainda não há histórico suficiente: são precisos ${String(sessions)} pregões.`,
    nothing: "Nenhuma leitura no último fechamento.",
    allTechniques: "Ver todas as técnicas",
    state: { started: "Começou neste pregão", holding: "Valendo", drawn: "Só no desenho" },
    history: { show: "Ver o histórico" },
    names: {
      levels: "Suportes e resistências",
      breakout: "Rompimento",
      retracement: "Fibonacci",
      head_and_shoulders: "Ombro-cabeça-ombro",
      inverse_head_and_shoulders: "Ombro-cabeça-ombro invertido",
      double_top: "Topo duplo",
      double_bottom: "Fundo duplo",
    },
    footer: (tickers, from, to) =>
      `Medido nos ${String(tickers)} ativos mais negociados, de ${from} a ${to}, de fechamento a fechamento, sem custos nem impostos.`,
    noOutcomes: "O histórico das leituras sai na próxima rodada noturna.",
  },
  sentences: {
    levels: (turns, sessions) =>
      `O preço já parou e voltou nestes pontos pelo menos ${turns === 2 ? "duas" : String(turns)} vezes nos últimos ${String(sessions)} pregões.`,
    supports: (prices) => `Suportes: ${prices}.`,
    resistances: (prices) => `Resistências: ${prices}.`,
    supportTest: (low, high) =>
      `Caiu até ${high === null ? `o suporte de ${low} e não fechou abaixo dele` : `a faixa de suporte de ${low} a ${high} e não fechou abaixo dela`}. Quem lê gráfico espera alta.`,
    resistanceTest: (low, high) =>
      `Subiu até a ${high === null ? `resistência de ${low}` : `faixa de resistência de ${low} a ${high}`} e não fechou acima dela. Quem lê gráfico espera queda.`,
    breakoutUp: (level, sessions, volume) =>
      `Fechou acima de ${level}, a máxima dos ${String(sessions)} pregões anteriores${volume ? `, com ${volume} a quantidade média negociada` : ""}. Quem lê gráfico espera que continue subindo.`,
    breakoutDown: (level, sessions, volume) =>
      `Fechou abaixo de ${level}, a mínima dos ${String(sessions)} pregões anteriores${volume ? `, com ${volume} a quantidade média negociada` : ""}. Quem lê gráfico espera que continue caindo.`,
    volume: timesPt,
    upswing: (from, to, share) => `Subiu de ${from} a ${to} e já devolveu ${share} dessa alta.`,
    downswing: (from, to, share) => `Caiu de ${from} a ${to} e já recuperou ${share} dessa queda.`,
    upswingInside: (low, high) =>
      `Entre ${low} e ${high}, quem usa Fibonacci espera que a alta volte.`,
    downswingInside: (low, high) =>
      `Entre ${low} e ${high}, quem usa Fibonacci espera que a queda volte.`,
    retracementLevel: (ratio, price) => `${ratio} em ${price}`,
    retracementLevels: (levels) => `Níveis de Fibonacci: ${levels}.`,
    outsideBand: (low, high) => `A leitura só vale entre ${low} e ${high}.`,
    figure: {
      head_and_shoulders: (date) =>
        `Fez três topos, o do meio mais alto, e em ${date} fechou abaixo da linha que liga os fundos entre eles. Quem lê gráfico espera queda.`,
      inverse_head_and_shoulders: (date) =>
        `Fez três fundos, o do meio mais baixo, e em ${date} fechou acima da linha que liga os topos entre eles. Quem lê gráfico espera alta.`,
      double_top: (date, price) =>
        `Parou duas vezes perto de ${price} e em ${date} fechou abaixo do fundo entre os dois topos. Quem lê gráfico espera queda.`,
      double_bottom: (date, price) =>
        `Parou duas vezes perto de ${price} e em ${date} fechou acima do topo entre os dois fundos. Quem lê gráfico espera alta.`,
    },
    priceJump: (date, share) =>
      `Em ${date} o preço abriu valendo ${share} do fechamento anterior, e o Fetha não tem o ajuste desse evento. As leituras contam só o que veio depois.`,
  },
  record: {
    kind: {
      support_test: "Teste de suporte",
      resistance_test: "Teste de resistência",
      breakout_up: "Rompimento para cima",
      breakout_down: "Rompimento para baixo",
      upswing_retracement: "Retração de uma alta",
      downswing_retracement: "Retração de uma queda",
      head_and_shoulders: "Ombro-cabeça-ombro",
      inverse_head_and_shoulders: "Ombro-cabeça-ombro invertido",
      double_top: "Topo duplo",
      double_bottom: "Fundo duplo",
    },
    verdict: {
      no_difference: () =>
        "No histórico, não se distinguiu de um pregão comum: a diferença entre as taxas cabe no acaso.",
      better: (comparisons) =>
        `No histórico, foi melhor que um pregão comum. São ${String(comparisons)} comparações juntas: uma diferença isolada ainda pode ser acaso.`,
      worse: (comparisons) =>
        `No histórico, foi pior que um pregão comum. São ${String(comparisons)} comparações juntas: uma diferença isolada ainda pode ser acaso.`,
      mixed: (comparisons) =>
        `No histórico, foi melhor num prazo e pior em outro. São ${String(comparisons)} comparações juntas: uma diferença isolada ainda pode ser acaso.`,
      insufficient_sample: () => "Apareceu poucas vezes para medir.",
    },
    columns: {
      horizon: "Prazo",
      occurrences: "Vezes",
      rate: "Foi para o lado esperado",
      ordinary: "Pregão comum",
      verdict: "Conclusão",
    },
    horizon: (sessions) => `${String(sessions)} pregões`,
    insufficient: "amostra insuficiente",
    rowVerdict: {
      better_than_ordinary: "melhor",
      worse_than_ordinary: "pior",
      no_difference: "sem diferença",
    },
  },
  ask: {
    levels: (ticker) => `O que os suportes e resistências de ${ticker} querem dizer agora?`,
    breakout_up: (ticker) =>
      `${ticker} rompeu a máxima. O que isso quer dizer, e costuma funcionar?`,
    breakout_down: (ticker) =>
      `${ticker} perdeu a mínima. O que isso quer dizer, e costuma funcionar?`,
    retracement: (ticker) => `O que o Fibonacci de ${ticker} mostra agora, e costuma funcionar?`,
    head_and_shoulders: (ticker) =>
      `O gráfico de ${ticker} fez um ombro-cabeça-ombro. O que isso quer dizer, e costuma funcionar?`,
    inverse_head_and_shoulders: (ticker) =>
      `O gráfico de ${ticker} fez um ombro-cabeça-ombro invertido. O que isso quer dizer, e costuma funcionar?`,
    double_top: (ticker) =>
      `O gráfico de ${ticker} fez um topo duplo. O que isso quer dizer, e costuma funcionar?`,
    double_bottom: (ticker) =>
      `O gráfico de ${ticker} fez um fundo duplo. O que isso quer dizer, e costuma funcionar?`,
  },
  notices: {
    title: "Leituras nos seus ativos",
    subtitle: (session) => `Fechamento de ${session}. Não é indicação de compra ou venda.`,
    nothing: "Nenhuma leitura valendo nos seus ativos.",
    unread: (count) =>
      count === 1
        ? "1 ativo seu ainda não foi lido neste fechamento. Entra na leitura do próximo fechamento."
        : `${String(count)} ativos seus ainda não foram lidos neste fechamento. Entram na leitura do próximo fechamento.`,
    isNew: "nova",
    history: {
      no_difference: "histórico: não difere de um pregão comum",
      better: "histórico: melhor que um pregão comum",
      worse: "histórico: pior que um pregão comum",
      mixed: "histórico: varia com o prazo",
      insufficient_sample: "histórico: amostra insuficiente",
      not_calculated: "histórico: ainda não calculado",
    },
    see: "Ver no gráfico",
    ask: "Perguntar sobre isso",
    more: (count) => `Ver mais ${String(count)}`,
    less: "Ver menos",
    sentence: {
      breakout_up: (sessions, level) => `rompeu a máxima de ${String(sessions)} pregões (${level})`,
      breakout_down: (sessions, level) =>
        `perdeu a mínima de ${String(sessions)} pregões (${level})`,
      support_test: (low, high) =>
        `testou o suporte de ${high === null ? low : `${low} a ${high}`} e não fechou abaixo`,
      resistance_test: (low, high) =>
        `testou a resistência de ${high === null ? low : `${low} a ${high}`} e não fechou acima`,
      upswing_retracement: (share) => `devolveu ${share} da última alta (faixa de Fibonacci)`,
      downswing_retracement: (share) => `recuperou ${share} da última queda (faixa de Fibonacci)`,
      head_and_shoulders: (date) => `confirmou um ombro-cabeça-ombro em ${date}`,
      inverse_head_and_shoulders: (date) => `confirmou um ombro-cabeça-ombro invertido em ${date}`,
      double_top: (date) => `confirmou um topo duplo em ${date}`,
      double_bottom: (date) => `confirmou um fundo duplo em ${date}`,
    },
  },
};

export const chartReadingsStrings = { en, ptBR } as const;

export const t = chartReadingsStrings.ptBR;
