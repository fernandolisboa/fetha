import type { EngineErrorCode, NoteCode } from "@fetha/engine";

import { DISCARDED_RUN_ERROR, isActiveRun, isDiscardedRun } from "./run-status";

const en = {
  create: {
    overline: "New backtest",
    title: "Run a backtest",
    universe: "Universe",
    universeHint: "Only instruments already on your watchlist.",
    period: "Period",
    from: "From",
    to: "To",
    capital: "Initial capital",
    limits: "Risk limits",
    limitsEnforce: "Enforce",
    limitsWarn: "Warn only",
    costModel: "Cost model",
    costModelPresets: {
      b3_default: "B3 default (zero stock brokerage)",
      discount_broker: "Discount broker (R$ 4,90 per stock order)",
    },
    walkForward: "Result per window (walk-forward)",
    walkForwardHint:
      "The period is cut into consecutive windows and each window's metrics are shown next to the whole run's.",
    walkForwardOptions: {
      21: "21 sessions (about a month)",
      63: "63 sessions (about a quarter)",
      126: "126 sessions (about half a year)",
      252: "252 sessions (about a year)",
    },
    submit: "Run backtest",
    errors: {
      invalid: "Couldn't create the run. Reload the page and check the fields.",
      period_order: "The From date must come before the To date. Change the dates.",
      no_data: "There are no quotes for these instruments in this period. Choose other dates.",
      too_large:
        "The period and the list of instruments are too big together. Choose a shorter period or fewer instruments.",
      not_in_watchlist:
        "One of the instruments is no longer on your watchlist. Reload the page and choose again.",
      not_found: "We couldn't find this strategy or this version. Reload the page.",
      rate_limited: "You created many runs in a short time. Wait a minute and try again.",
    },
    noInstrument: "Choose at least one instrument.",
    missingDates: "Fill in the From and To dates.",
    unreachable: "Couldn't reach the server. Check your internet and try again.",
    invalidCapital: "Enter an initial capital greater than zero, e.g. 10.000,00.",
    noRiskProfile:
      "Declare a risk profile in Settings before running a backtest, so its limits can be enforced.",
    empty: "Add at least one instrument to your watchlist to run a backtest.",
    archived: "This strategy is archived. Unarchive it to run a new backtest.",
    indexInUniverse: "A market index can't be backtested: remove it from the universe.",
  },
  report: {
    overline: "Backtest",
    progress: {
      name: "Backtest progress",
      count: (done: number, total: number, percent: number) =>
        `Session ${String(done)} of ${String(total)} (${String(percent)}%)`,
      preparing: "Preparing the run…",
      calculating: "Calculating the backtest.",
      closeHint: "You can close this page. The run goes on from where it was when you come back.",
      elsewhere: "A part of this run is still being calculated… It goes on by itself.",
      rateLimited: "Too many requests in a short time. It goes on by itself in 20 seconds.",
      stop: "Stop",
      stopping: "Stopping… the current part ends first.",
      stopped: (done: number, total: number | null) =>
        total === null
          ? `Stopped at session ${String(done)}.`
          : `Stopped at session ${String(done)} of ${String(total)}.`,
      stoppedEarly: "Stopped before the first session.",
      resume: "Continue",
      finishing: "Done. The report is about to show.",
      signIn: "Sign in",
      errors: {
        unauthenticated: "Your session ended. Sign in again to continue. Your progress is saved.",
        not_found: "This run no longer exists. Start a new backtest from the strategy page.",
        server_error:
          "The server had a problem. Wait a few minutes and press Continue. Your progress is saved.",
        network:
          "The connection failed. Check your internet and press Continue. Your progress is saved.",
      },
    },
    failed: "The run failed: {error}",
    retry: "Retry",
    cannotResume: "This run cannot be resumed; start a new backtest instead.",
    metrics: {
      sessions: "Sessions",
      operations: "Operations",
      totalReturn: "Total return",
      cagr: "Return per year (CAGR)",
      maxDrawdown: "Max fall",
      sharpe: "Sharpe",
      winRate: "Win rate",
      profitFactor: "Profit factor",
      exposure: "Exposure",
      fees: "Fees and brokerage",
      taxes: "Taxes",
      slippage: "Slippage",
    },
    equityCurve: "Equity curve",
    drawdown: "Fall from the peak (drawdown)",
    drawdownBasis: "How far the equity was below its highest point so far.",
    distribution: "Distribution of returns",
    distributionBasis: "Each bar counts how many sessions had that daily return.",
    distributionFlat: "Every session's return was 0%; there is no distribution to plot.",
    histogram: {
      unchanged: (count: number) =>
        count === 1
          ? "1 session without change was left out of the chart."
          : `${String(count)} sessions without change were left out of the chart.`,
      below: (value: string) => `below ${value}`,
      above: (value: string) => `above ${value}`,
      between: (from: string, to: string) => `from ${from} to ${to}`,
      count: (count: number) => (count === 1 ? "1 session" : `${String(count)} sessions`),
      cappedBelow: (value: string) => `The first bar gathers the sessions below ${value}.`,
      cappedAbove: (value: string) => `The last bar gathers the sessions above ${value}.`,
    },
    curve: {
      equity: "Equity",
      cdi: "CDI",
      initialCapital: "Initial capital",
      keyboard: "Equity values per session. Use the arrow keys to read each one.",
      cdiMissing: "The CDI rate is missing for part of this period, so there is no CDI line.",
    },
    help: {
      totalReturn:
        "How much your money grew or shrank, after the costs and taxes paid in the period.",
      totalReturnStillOpen:
        "Operations still open count at their value on the last day, without exit cost or tax.",
      cdi: (value: string) =>
        `The CDI paid about ${value} over the same period. In this run, idle money earns nothing.`,
      cdiWarmUp:
        "This number includes the first sessions, in which the strategy could not trade yet.",
      maxDrawdown: (value: string) =>
        `At its worst, the equity was ${value} below its highest point. This is the max drawdown.`,
      noDrawdown: "The equity never fell below its highest point (max drawdown).",
      winRate: {
        value: (wins: number, closed: number) =>
          `${String(wins)} of ${String(closed)} closed operations made money. With few operations this swings a lot.`,
        noOperation: "No operation was opened, so there is no hit or miss to count.",
        oneStillOpen:
          "The only operation was still open at the end of the period, so there is no hit or miss to count.",
        allStillOpen: (count: number) =>
          `The ${String(count)} operations were still open at the end of the period, so there is no hit or miss to count.`,
      },
      profitFactor: {
        value: (won: string) =>
          `For each R$ 1,00 lost by losing operations, winning ones made ${won}. With few operations this swings a lot.`,
        noClosed: "No operation was closed, so there is nothing to compare.",
        noLoss: "No closed operation lost money, so the profit factor cannot be calculated.",
      },
      operations: "How many operations were opened. Each roll counts as a new operation.",
      cagr: "The total return turned into a yearly rate, to compare different periods.",
      sharpe:
        "Return above the CDI for each unit of swing. Negative means that on average it earned less than the CDI.",
      exposure: "Share of sessions with an operation open.",
      sessions: "Trading days that entered the calculation.",
      fees: "Paid to the exchange and the broker on the orders.",
      taxes:
        "Income tax on each month's profits, already taken from the equity. Share profits are exempt in months with sales of up to R$ 20 thousand. In this run, a month's loss does not offset later profits.",
      slippage:
        "What it cost to trade options at a worse price than the reference. For shares, the run uses the opening price and counts no slippage.",
    },
    rows: {
      showLess: "Show fewer",
      showAll: {
        operations: (total: number) => `Show all ${String(total)} operations`,
        missedEntries: (total: number) => `Show all ${String(total)} missed entries`,
        limitBreaches: (total: number) => `Show all ${String(total)} breaches`,
      },
      showing: {
        operations: (first: number, total: number, open: number) =>
          open === 0
            ? `Showing the first ${String(first)} of ${String(total)} operations.`
            : `Showing the first ${String(first)} of ${String(total)} operations and ${String(open)} still open at the end of the period.`,
        missedEntries: (first: number, total: number) =>
          `Showing the first ${String(first)} of ${String(total)} missed entries.`,
        limitBreaches: (first: number, total: number) =>
          `Showing the first ${String(first)} of ${String(total)} breaches.`,
      },
    },
    operationsTable: {
      title: "Operations",
      columns: { underlying: "Instrument", openedAt: "Opened", closedAt: "Closed", pnl: "Result" },
      empty: "No operations in this period.",
      stillOpen: "Still open at the end of the period",
      stillOpenNote:
        "For operations still open at the end, the result is the gain or loss up to the last day, at the last known price. They were not closed: the cost of leaving and the tax are not deducted.",
    },
    missedEntries: {
      title: "Missed entries",
      explanation:
        "The strategy signaled an entry, but it was not made. It is out of the result, and the reason is listed.",
      columns: { ticker: "Instrument", signalAt: "Signal", reason: "Reason" },
      empty: "No missed entries.",
    },
    limitBreaches: {
      title: "Limit breaches",
      explanationEnforce:
        "A breach is an operation beyond what your risk profile accepts. With the limits enforced, it is not made and shows up under missed entries.",
      explanationWarn:
        "A breach is an operation beyond what your risk profile accepts. In warn mode it is made anyway and noted here.",
      columns: { session: "Session", ticker: "Instrument", limit: "Limit" },
      empty: "No limit breaches.",
      declaredLimits: "Declared limits",
      modeEnforce: "Enforced",
      modeWarn: "Warn only",
    },
    provenance: {
      title: "Data provenance",
      engineVersion: "Engine version",
      dataVersion: "Data as of",
      dataVersionUnknown: "No dated row loaded",
    },
    notes: "Notes",
  },
  walkForward: {
    title: "Result per window (walk-forward)",
    subtitle:
      "The period is cut into parts to see whether the result came from one lucky stretch. Each part starts with the money the previous one left. It is not a test on unseen data: nothing was tuned.",
    unavailable:
      "This run was created before walk-forward windows existed. Run a new backtest to see them.",
    wholePeriod: "Whole period",
    windowLength: "{sessions}-session windows",
    columns: {
      window: "Window",
      sessions: "Sessions",
      operations: "Ops.",
      totalReturn: "Return",
      maxDrawdown: "Max fall",
      winRate: "Win rate",
      profitFactor: "Profit factor",
      exposure: "Exposure",
    },
  },
  compare: {
    overline: "Strategies",
    title: "Compare backtests",
    link: "Compare backtests",
    pickTitle: "Choose runs to compare",
    pickHint: "Pick two or three completed runs. Versions of one strategy or different strategies.",
    pickSubmit: "Compare",
    pickEmpty: "No completed backtest yet. Run at least two to compare them.",
    tooFew: "Pick at least two completed runs.",
    tooMany: "Only the first {max} runs are compared.",
    version: "v{number}",
    setup: {
      title: "Setup",
      period: "Period",
      universe: "Universe",
      capital: "Initial capital",
      limits: "Risk limits",
      walkForward: "Walk-forward window",
      walkForwardNone: "Not computed",
    },
    differentPeriods:
      "These runs cover different periods, so their returns are not over the same market.",
    metricsTitle: "Metrics",
    metric: "Metric",
    equityTitle: "Cumulative return",
    equitySubtitle: "Each run's equity as a return on its own initial capital.",
    windowsTitle: "Result per window (walk-forward)",
    windowsSubtitle:
      "Rows line up when the runs share a period and window length; a dash means that run has no window with those dates.",
    windowsNone: "None of these runs has a result per window.",
  },
  notes: {
    european_pricing: "Priced as a European option; early exercise is not modeled.",
    dividend_yield_defaulted:
      "No dividend yield: B3 lowers option strikes by each cash distribution, so dividends do not change these prices.",
    no_market_price: "No market price visible for this leg.",
    iv_from_average_price: "Implied volatility computed from the day's average price.",
    iv_not_converged: "The implied-volatility calculation did not converge.",
    below_intrinsic: "Price below intrinsic value.",
    stale_price: "Price carried forward from the series' last trade.",
    no_risk_profile: "No risk profile; limits were not applied.",
    limit_breach_warned: "Limit breach recorded as a warning only.",
    missed_entry: "Entry not filled: no trade in the following session.",
    intraday_option_fill_at_fair_value: "Intraday fill at fair value, not a traded price.",
    short_window_not_annualized: "Window too short to annualize this metric.",
    non_positive_equity: "Equity was non-positive at some point in the run.",
    no_thesis_claim: "No thesis recorded for this decision.",
    no_operation: "No operation was opened.",
    unbounded_max_loss: "Max loss is unbounded.",
    zero_max_loss: "Max loss computed as zero.",
    iv_index_not_bracketed:
      "No pair of expiries with a solvable at-the-money volatility brackets 30 calendar days.",
    risk_free_rate_defaulted: "Risk-free rate not given; assumed zero.",
    negative_cash: "Cash went negative at some point in the run.",
    settlement_pending: "Settlement still pending at period end.",
    settlement_costs_not_modeled: "Settlement costs are not modeled.",
    less_than_one_effective_unit: "Sizing resulted in less than one effective unit.",
    stale_price_across_corporate_action: "Price carried forward across a corporate action.",
    option_strike_unadjusted_across_corporate_action:
      "This option's strike may not reflect a corporate action on the underlying; no listing confirms it yet.",
    option_strike_derived_across_corporate_action:
      "This option's strike was derived from a corporate action ex-dated on this very session, since no listing reflected it yet.",
    candle_less_sessions_excluded: "Some sessions had no candle and were left out of the metrics.",
    warm_up_sessions_excluded:
      "The strategy's warm-up period was left out of the metrics; it never had enough history to trade.",
    roll_no_series_match:
      "This strategy's roll rule fired but no option series matched its expiry/strikes selection; the operation was held without rolling.",
    adjustment_not_applied:
      "This run predates roll execution: its roll rule was not applied, and the result reflects the operation held without rolling.",
    roll_refused_limit_breach:
      "This strategy's roll rule fired, but its successor would have breached a risk-profile limit; the operation was held without rolling.",
    spread_not_modeled:
      "Spread left out: the data has no bid and ask, and the pair has no spread set.",
    swap_not_modeled: "Swap left out: the pair has no financing rates set.",
    forex_costs_simplified:
      "Forex costs simplified: no commission or tax, and swap ignores value-date holidays.",
    intrabar_stop_assumed:
      "On some bars the price reached both the stop and the target; the stop was assumed to come first.",
    swap_rounded_to_zero: "Some swap bookings were too small to count and rounded to zero.",
    missing_bars: "Some bars were missing in the period; orders filled at the next bar available.",
  } satisfies Record<NoteCode, string>,
  engineErrors: {
    invalid_input:
      "The run got a value it cannot use. Review the strategy and create a new backtest.",
    unsupported:
      "This combination cannot be simulated yet. Change the strategy's structure or rules and create a new backtest.",
    missing_instrument:
      "One of the instruments has no data. Choose other instruments and create a new backtest.",
    insufficient_data:
      "There is not enough history for this period. Choose a longer or more recent period and create a new backtest.",
    no_series_matches:
      "No option series matches the strategy's strikes and expiry. Change them and create a new backtest.",
    degenerate_strikes:
      "Two strikes of the strategy landed on the same option. Move the strikes apart and create a new backtest.",
    unsizeable:
      "What you accept to risk does not buy one unit. Raise the capital or the strategy's fraction and create a new backtest.",
    checkpoint_mismatch: "The engine was updated and the run must start over. Press Retry.",
  } satisfies Record<EngineErrorCode, string>,
  // Web-layer error codes runBacktestChunk can also store in the run's
  // `error` column, distinct from the engine's own EngineErrorCode: not a
  // Record<> since the set is open-ended by design (see runErrorMessage).
  webErrors: {
    data_version_changed:
      "The market data changed in the middle of the run, so it stopped instead of mixing the two. Create a new backtest.",
    no_market_data:
      "There is no market data for this period. Choose other dates and create a new backtest.",
    market_view_too_large:
      "This universe and period list more option series than one run can load. Narrow the universe or shorten the period and create a new backtest.",
  },
  discard: {
    action: "Discard",
    actionAriaLabel: (runLabel: string) => `Discard run: ${runLabel}`,
    confirmTitle: "Discard this run?",
    confirmDescription:
      "The run is discarded and frees a slot for a new one. This cannot be undone.",
    cancel: "Cancel",
    confirm: "Discard",
    error: "Couldn't discard the run. Try again.",
    rateLimited: "Too many attempts in a row. Wait a minute and try again.",
    reason: "Discarded",
  },
  inProgress: {
    title: "In progress",
    link: "See runs in progress",
    empty: "No backtest is in progress.",
    columns: { strategy: "Strategy", period: "Period", status: "Status" },
    sessions: (done: number, total: number) => `${String(done)} of ${String(total)} sessions`,
    statusLabels: { pending: "Pending", running: "Running", paused: "Paused" },
    failedLabel: "Failed",
    discardedLabel: "Discarded",
  },
  tooManyActive: "You already have two backtests in progress. Finish one before starting another.",
  readingNotes: {
    title: "How to read this result",
    items: [
      "Zero operations usually means the entry conditions never happened in the period, or there was not enough history yet (volatility, for instance). It can also mean no option had the strike and expiry the rules ask for, or the operation did not fit what you accept to lose.",
      "The past does not promise the future: a backtest shows how the rules would have behaved, not how they will.",
    ],
    nextStep:
      "If the result makes sense to you, turn the strategy on: Fetha evaluates it every night and tells you in Signals when its entry conditions show up.",
    strategyLink: "Open the strategy",
  },
};

const ptBR = {
  create: {
    overline: "Nova simulação",
    title: "Rodar um backtest",
    universe: "Universo",
    universeHint: "Só ativos que já estão na sua watchlist.",
    period: "Período",
    from: "De",
    to: "Até",
    capital: "Capital inicial",
    limits: "Limites de risco",
    limitsEnforce: "Aplicar",
    limitsWarn: "Só avisar",
    costModel: "Modelo de custos",
    costModelPresets: {
      b3_default: "Padrão B3 (ações sem corretagem)",
      discount_broker: "Corretora desconto (R$ 4,90 por ordem de ação)",
    },
    walkForward: "Resultado por janela (walk-forward)",
    walkForwardHint:
      "O período é dividido em janelas consecutivas, e as métricas de cada uma aparecem ao lado das do período inteiro.",
    walkForwardOptions: {
      21: "21 pregões (cerca de um mês)",
      63: "63 pregões (cerca de um trimestre)",
      126: "126 pregões (cerca de um semestre)",
      252: "252 pregões (cerca de um ano)",
    },
    submit: "Rodar backtest",
    errors: {
      invalid: "Não foi possível criar a simulação. Recarregue a página e confira os campos.",
      period_order: "A data em De precisa vir antes da data em Até. Troque as datas.",
      no_data: "Não há cotações desses ativos nesse período. Escolha outras datas.",
      too_large:
        "O período e a lista de ativos são grandes demais juntos. Escolha um período menor ou menos ativos.",
      not_in_watchlist:
        "Um dos ativos não está mais na sua watchlist. Recarregue a página e escolha de novo.",
      not_found: "Não encontramos esta estratégia ou esta versão. Recarregue a página.",
      rate_limited:
        "Você criou muitas simulações em pouco tempo. Espere um minuto e tente de novo.",
    },
    noInstrument: "Escolha pelo menos um ativo.",
    missingDates: "Preencha as datas em De e em Até.",
    unreachable: "Não conseguimos falar com o servidor. Confira sua internet e tente de novo.",
    invalidCapital: "Informe um valor maior que zero como capital inicial, por exemplo 10.000,00.",
    noRiskProfile:
      "Declare um perfil de risco em Configurações antes de rodar um backtest, para que os limites possam ser aplicados.",
    empty: "Adicione ao menos um ativo à sua watchlist para rodar um backtest.",
    archived: "Esta estratégia está arquivada. Desarquive para rodar um novo backtest.",
    indexInUniverse: "Um índice de mercado não entra no backtest: remova-o do universo.",
  },
  report: {
    overline: "Backtest",
    progress: {
      name: "Andamento da simulação",
      count: (done: number, total: number, percent: number) =>
        `Pregão ${String(done)} de ${String(total)} (${String(percent)}%)`,
      preparing: "Preparando a simulação…",
      calculating: "Calculando a simulação.",
      closeHint: "Você pode fechar esta página. Quando voltar, a simulação continua de onde parou.",
      elsewhere:
        "Uma parte desta simulação ainda está sendo calculada… Espere, ela continua sozinha.",
      rateLimited:
        "Foram muitos pedidos em pouco tempo. Espere, a simulação continua sozinha em 20 segundos.",
      stop: "Parar",
      stopping: "Parando… a parte atual termina antes.",
      stopped: (done: number, total: number | null) =>
        total === null
          ? `Parada no pregão ${String(done)}.`
          : `Parada no pregão ${String(done)} de ${String(total)}.`,
      stoppedEarly: "Parada antes do primeiro pregão.",
      resume: "Continuar",
      finishing: "Pronto. O relatório já vai aparecer.",
      signIn: "Entrar de novo",
      errors: {
        unauthenticated:
          "Sua sessão terminou. Entre de novo para continuar. O que já foi calculado está salvo.",
        not_found: "Esta simulação não existe mais. Crie uma nova na página da estratégia.",
        server_error:
          "O servidor teve um problema. Espere alguns minutos e clique em Continuar. O que já foi calculado está salvo.",
        network:
          "A conexão falhou. Confira sua internet e clique em Continuar. O que já foi calculado está salvo.",
      },
    },
    failed: "A simulação falhou: {error}",
    retry: "Tentar novamente",
    cannotResume: "Essa simulação não pode ser retomada; rode um novo backtest.",
    metrics: {
      sessions: "Pregões",
      operations: "Operações",
      totalReturn: "Retorno total",
      cagr: "Retorno por ano (CAGR)",
      maxDrawdown: "Queda máxima",
      sharpe: "Sharpe",
      winRate: "Taxa de acerto",
      profitFactor: "Fator de lucro",
      exposure: "Exposição",
      fees: "Taxas e corretagem",
      taxes: "Impostos",
      slippage: "Deslizamento",
    },
    equityCurve: "Curva de patrimônio",
    drawdown: "Queda desde o pico (drawdown)",
    drawdownBasis: "Quanto o patrimônio estava abaixo do ponto mais alto até ali.",
    distribution: "Distribuição de retornos",
    distributionBasis: "Cada barra conta quantos pregões tiveram aquele retorno no dia.",
    distributionFlat: "O retorno de todos os pregões foi 0%; não há distribuição para exibir.",
    histogram: {
      unchanged: (count: number) =>
        count === 1
          ? "1 pregão sem variação ficou fora do gráfico."
          : `${String(count)} pregões sem variação ficaram fora do gráfico.`,
      below: (value: string) => `menos de ${value}`,
      above: (value: string) => `mais de ${value}`,
      between: (from: string, to: string) => `de ${from} a ${to}`,
      count: (count: number) => (count === 1 ? "1 pregão" : `${String(count)} pregões`),
      cappedBelow: (value: string) => `A primeira barra junta os pregões com menos de ${value}.`,
      cappedAbove: (value: string) => `A última barra junta os pregões com mais de ${value}.`,
    },
    curve: {
      equity: "Patrimônio",
      cdi: "CDI",
      initialCapital: "Capital inicial",
      keyboard: "Valores do patrimônio em cada pregão. Use as setas para ler um por um.",
      cdiMissing: "Falta a taxa do CDI em parte do período, então a linha do CDI não aparece.",
    },
    help: {
      totalReturn:
        "Quanto o seu dinheiro cresceu ou encolheu, já descontados os custos e impostos pagos no período.",
      totalReturnStillOpen:
        "As operações ainda abertas entram pelo valor do último dia, sem custo de saída nem imposto.",
      cdi: (value: string) =>
        `O CDI rendeu cerca de ${value} no mesmo período. Nesta simulação, o dinheiro parado não rende nada.`,
      cdiWarmUp:
        "Esse número inclui os primeiros pregões, em que a estratégia ainda não podia operar.",
      maxDrawdown: (value: string) =>
        `No pior momento, o patrimônio ficou ${value} abaixo do ponto mais alto. É o drawdown máximo.`,
      noDrawdown: "O patrimônio nunca caiu abaixo do ponto mais alto (drawdown máximo).",
      winRate: {
        value: (wins: number, closed: number) =>
          `${String(wins)} de ${String(closed)} ${closed === 1 ? "operação fechada" : "operações fechadas"} ${wins === 1 ? "deu" : "deram"} lucro. Com poucas operações, esse número muda muito.`,
        noOperation: "Nenhuma operação foi aberta, então não há acerto nem erro para contar.",
        oneStillOpen:
          "A única operação ainda estava aberta no fim do período, então não há acerto nem erro para contar.",
        allStillOpen: (count: number) =>
          `As ${String(count)} operações ainda estavam abertas no fim do período, então não há acerto nem erro para contar.`,
      },
      profitFactor: {
        value: (won: string) =>
          `Para cada R$ 1,00 perdido nas operações com prejuízo, as com lucro ganharam ${won}. Com poucas operações, esse número muda muito.`,
        noClosed: "Nenhuma operação foi fechada, então não há o que comparar.",
        noLoss:
          "Nenhuma operação fechada deu prejuízo, então não dá para calcular o fator de lucro.",
      },
      operations: "Quantas operações foram abertas. Cada rolagem conta como uma nova operação.",
      cagr: "O retorno total transformado em uma taxa por ano, para comparar períodos diferentes.",
      sharpe:
        "Quanto rendeu acima do CDI para cada unidade de oscilação. Negativo quer dizer que, na média, rendeu menos que o CDI.",
      exposure: "Parte dos pregões em que havia uma operação aberta.",
      sessions: "Dias de bolsa que entraram na conta.",
      fees: "O que foi pago à bolsa e à corretora nas ordens.",
      taxes:
        "Imposto de renda sobre os lucros de cada mês, já tirado do patrimônio. O lucro com ações fica isento nos meses em que as vendas somam até R$ 20 mil. O prejuízo de um mês não abate o lucro dos seguintes nesta simulação.",
      slippage:
        "Quanto custou negociar opções a um preço pior que o de referência. Em ações, a simulação usa o preço de abertura e não conta deslizamento.",
    },
    rows: {
      showLess: "Mostrar menos",
      showAll: {
        operations: (total: number) => `Mostrar todas as ${String(total)} operações`,
        missedEntries: (total: number) => `Mostrar todas as ${String(total)} entradas perdidas`,
        limitBreaches: (total: number) => `Mostrar todos os ${String(total)} estouros`,
      },
      showing: {
        operations: (first: number, total: number, open: number) => {
          const shown = `Mostrando as ${String(first)} primeiras de ${String(total)} operações`;
          if (open === 0) return `${shown}.`;
          return open === 1
            ? `${shown} e mais 1 em aberto no fim do período.`
            : `${shown} e mais ${String(open)} em aberto no fim do período.`;
        },
        missedEntries: (first: number, total: number) =>
          `Mostrando as ${String(first)} primeiras de ${String(total)} entradas perdidas.`,
        limitBreaches: (first: number, total: number) =>
          `Mostrando os ${String(first)} primeiros de ${String(total)} estouros.`,
      },
    },
    operationsTable: {
      title: "Operações",
      columns: {
        underlying: "Ativo",
        openedAt: "Aberta em",
        closedAt: "Fechada em",
        pnl: "Resultado",
      },
      empty: "Nenhuma operação nesse período.",
      stillOpen: "Em aberto no fim do período",
      stillOpenNote:
        "Nas operações ainda abertas no fim, o resultado é o ganho ou a perda até o último dia, pelo último preço conhecido. Elas não foram encerradas: o custo de saída e o imposto não estão descontados.",
    },
    missedEntries: {
      title: "Entradas perdidas",
      explanation:
        "A estratégia deu sinal de entrada, mas a operação não foi feita. Ela fica fora do resultado, e o motivo aparece aqui.",
      columns: { ticker: "Ativo", signalAt: "Sinal", reason: "Motivo" },
      empty: "Nenhuma entrada perdida.",
    },
    limitBreaches: {
      title: "Estouros de limite",
      explanationEnforce:
        "Estouro é uma operação que passa do que o seu perfil de risco aceita. Com os limites aplicados, ela não é feita e aparece em Entradas perdidas.",
      explanationWarn:
        "Estouro é uma operação que passa do que o seu perfil de risco aceita. No modo de aviso, ela é feita mesmo assim e fica anotada aqui.",
      columns: { session: "Pregão", ticker: "Ativo", limit: "Limite" },
      empty: "Nenhum estouro de limite.",
      declaredLimits: "Limites declarados",
      modeEnforce: "Aplicado",
      modeWarn: "Só aviso",
    },
    provenance: {
      title: "Procedência dos dados",
      engineVersion: "Versão do motor",
      dataVersion: "Dados até",
      dataVersionUnknown: "Nenhuma linha datada carregada",
    },
    notes: "Notas",
  },
  walkForward: {
    title: "Resultado por janela (walk-forward)",
    subtitle:
      "O período foi cortado em partes para ver se o resultado veio de um único trecho de sorte. Cada parte começa com o dinheiro que a anterior deixou. Não é um teste com dados novos: nada foi ajustado.",
    unavailable:
      "Esta simulação foi criada antes das janelas de walk-forward. Rode um novo backtest para vê-las.",
    wholePeriod: "Período inteiro",
    windowLength: "Janelas de {sessions} pregões",
    columns: {
      window: "Janela",
      sessions: "Pregões",
      operations: "Oper.",
      totalReturn: "Retorno",
      maxDrawdown: "Queda máx.",
      winRate: "Acerto",
      profitFactor: "Fator de lucro",
      exposure: "Exposição",
    },
  },
  compare: {
    overline: "Estratégias",
    title: "Comparar backtests",
    link: "Comparar backtests",
    pickTitle: "Escolha as simulações",
    pickHint:
      "Marque duas ou três simulações concluídas, sejam versões de uma estratégia ou estratégias diferentes.",
    pickSubmit: "Comparar",
    pickEmpty: "Nenhum backtest concluído ainda. Rode pelo menos dois para compará-los.",
    tooFew: "Marque pelo menos duas simulações concluídas.",
    tooMany: "Só as {max} primeiras simulações entram na comparação.",
    version: "v{number}",
    setup: {
      title: "Configuração",
      period: "Período",
      universe: "Universo",
      capital: "Capital inicial",
      limits: "Limites de risco",
      walkForward: "Janela (walk-forward)",
      walkForwardNone: "Não calculado",
    },
    differentPeriods:
      "Essas simulações cobrem períodos diferentes; os retornos não vêm do mesmo mercado.",
    metricsTitle: "Métricas",
    metric: "Métrica",
    equityTitle: "Retorno acumulado",
    equitySubtitle: "O patrimônio de cada simulação como retorno sobre o próprio capital inicial.",
    windowsTitle: "Resultado por janela (walk-forward)",
    windowsSubtitle:
      "As linhas se alinham quando as simulações têm o mesmo período e o mesmo tamanho de janela; o traço indica que a simulação não tem janela com essas datas.",
    windowsNone: "Nenhuma dessas simulações tem resultado por janela.",
  },
  // Every engine NoteCode (ADR-0013), translated once here so a report never
  // shows the engine's own English developer-facing message
  // (DESIGN.md "Approximation notes").
  notes: {
    european_pricing: "Precificado como opção europeia; o exercício antecipado não é modelado.",
    dividend_yield_defaulted:
      "Sem dividend yield: a B3 desconta cada provento do strike das opções, então os dividendos não mudam estes preços.",
    no_market_price: "Sem preço de mercado visível para esta perna.",
    iv_from_average_price: "Volatilidade implícita calculada a partir do preço médio do dia.",
    iv_not_converged: "O cálculo da volatilidade implícita não convergiu.",
    below_intrinsic: "Preço abaixo do valor intrínseco.",
    stale_price: "Preço carregado do último negócio da série.",
    no_risk_profile: "Sem perfil de risco; os limites não foram aplicados.",
    limit_breach_warned: "Estouro de limite registrado apenas como aviso.",
    missed_entry: "Entrada não executada: sem negócio na sessão seguinte.",
    intraday_option_fill_at_fair_value:
      "Execução intradiária a valor justo, não a preço negociado.",
    short_window_not_annualized: "Janela curta demais para anualizar a métrica.",
    non_positive_equity: "Patrimônio não positivo em algum ponto da simulação.",
    no_thesis_claim: "Sem tese registrada para esta decisão.",
    no_operation: "Nenhuma operação foi aberta.",
    unbounded_max_loss: "Perda máxima não é limitada.",
    zero_max_loss: "Perda máxima calculada como zero.",
    iv_index_not_bracketed:
      "Nenhum par de vencimentos com volatilidade no dinheiro calculável cobre os 30 dias corridos.",
    risk_free_rate_defaulted: "Taxa livre de risco não informada; assumida como zero.",
    negative_cash: "Caixa ficou negativo em algum ponto da simulação.",
    settlement_pending: "Liquidação ainda pendente no fim do período.",
    settlement_costs_not_modeled: "Custos de liquidação não modelados.",
    less_than_one_effective_unit: "Dimensionamento resultou em menos de uma unidade.",
    stale_price_across_corporate_action: "Preço carregado através de um evento societário.",
    option_strike_unadjusted_across_corporate_action:
      "O strike desta opção pode não refletir um evento societário do ativo-objeto; ainda não há listagem que confirme isso.",
    option_strike_derived_across_corporate_action:
      "O strike desta opção foi recalculado a partir de um evento societário anunciado na própria sessão, já que a série ajustada ainda não existia.",
    candle_less_sessions_excluded:
      "Alguns pregões não tinham candle e ficaram de fora das métricas.",
    warm_up_sessions_excluded:
      "O período de aquecimento da estratégia ficou de fora das métricas; ela ainda não tinha histórico suficiente para operar.",
    roll_no_series_match:
      "A regra de rolagem desta estratégia foi acionada, mas nenhuma série correspondeu ao vencimento e aos strikes selecionados pela regra; a operação foi mantida sem rolar.",
    adjustment_not_applied:
      "Este backtest é anterior à execução de rolagens: a regra de rolagem não foi aplicada, e o resultado considera a operação mantida sem rolar.",
    roll_refused_limit_breach:
      "A regra de rolagem desta estratégia foi acionada, mas a nova operação violaria um limite do perfil de risco; a operação foi mantida sem rolar.",
    spread_not_modeled:
      "Spread fora da conta: os dados não trazem compra e venda, e o par não tem spread configurado.",
    swap_not_modeled: "Swap fora da conta: o par não tem taxas de financiamento configuradas.",
    forex_costs_simplified:
      "Custos de forex simplificados: sem comissão nem imposto, e o swap ignora feriados de liquidação.",
    intrabar_stop_assumed:
      "Em alguns candles o preço tocou o stop e o alvo; considerou-se que o stop foi atingido primeiro.",
    swap_rounded_to_zero:
      "Alguns lançamentos de swap eram pequenos demais e foram arredondados para zero.",
    missing_bars:
      "Faltaram candles no período; as ordens foram executadas no candle seguinte disponível.",
  } satisfies Record<NoteCode, string>,
  engineErrors: {
    invalid_input:
      "A simulação recebeu um valor que não consegue usar. Revise a estratégia e crie um novo backtest.",
    unsupported:
      "Ainda não dá para simular essa combinação. Mude a estrutura ou as regras da estratégia e crie um novo backtest.",
    missing_instrument:
      "Um dos ativos não tem dados. Escolha outros ativos e crie um novo backtest.",
    insufficient_data:
      "Não há histórico suficiente para esse período. Escolha um período maior ou mais recente e crie um novo backtest.",
    no_series_matches:
      "Nenhuma opção corresponde aos strikes e ao vencimento da estratégia. Mude esses valores e crie um novo backtest.",
    degenerate_strikes:
      "Dois strikes da estratégia caíram na mesma opção. Afaste os strikes e crie um novo backtest.",
    unsizeable:
      "O valor que você aceita arriscar não compra nem uma unidade. Aumente o capital ou a fração da estratégia e crie um novo backtest.",
    checkpoint_mismatch:
      "O sistema foi atualizado e a simulação precisa recomeçar. Clique em Tentar novamente.",
  } satisfies Record<EngineErrorCode, string>,
  webErrors: {
    data_version_changed:
      "Os dados de mercado mudaram no meio da simulação, e ela parou para não misturar os dois. Crie um novo backtest.",
    no_market_data:
      "Não há dados de mercado para esse período. Escolha outras datas e crie um novo backtest.",
    market_view_too_large:
      "Esses ativos e esse período têm mais opções do que uma simulação consegue carregar. Escolha menos ativos ou um período menor e crie um novo backtest.",
  },
  discard: {
    action: "Descartar",
    actionAriaLabel: (runLabel: string) => `Descartar simulação: ${runLabel}`,
    confirmTitle: "Descartar esta simulação?",
    confirmDescription:
      "A simulação é descartada e libera uma vaga para uma nova. Não dá para desfazer.",
    cancel: "Cancelar",
    confirm: "Descartar",
    error: "Não foi possível descartar a simulação. Tente novamente.",
    rateLimited: "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.",
    reason: "Descartado",
  },
  inProgress: {
    title: "Em andamento",
    link: "Ver simulações em andamento",
    empty: "Nenhuma simulação em andamento.",
    columns: { strategy: "Estratégia", period: "Período", status: "Status" },
    sessions: (done: number, total: number) => `${String(done)} de ${String(total)} pregões`,
    statusLabels: { pending: "Pendente", running: "Rodando", paused: "Pausado" },
    failedLabel: "Falhou",
    discardedLabel: "Descartada",
  },
  tooManyActive:
    "Você já tem dois backtests em andamento. Conclua ou descarte um deles antes de começar outro.",
  readingNotes: {
    title: "Como ler este resultado",
    items: [
      "Nenhuma operação costuma querer dizer que as condições de entrada não aconteceram no período ou que ainda faltava histórico (de volatilidade, por exemplo). Também pode ser que não houvesse opção com o strike e o vencimento das regras, ou que a operação não coubesse no valor que você aceita perder.",
      "O passado não garante o futuro: o backtest mostra como as regras teriam se comportado, não como vão se comportar.",
    ],
    nextStep:
      "Se o resultado fizer sentido para você, ative a estratégia: o Fetha passa a avaliá-la toda noite e avisa em Sinais quando as condições de entrada aparecerem.",
    strategyLink: "Abrir a estratégia",
  },
} satisfies typeof en;

export const backtestsStrings = { en, ptBR } as const;

export const t = backtestsStrings.ptBR;

export function noteMessage(code: NoteCode): string {
  return t.notes[code];
}

// `claim` clears `error` but never `dataVersion` (backtest-run-repository.ts):
// retrying a run that failed on `data_version_changed` compares the same
// stale `dataVersion` against the same current view and is guaranteed to
// fail with the identical code again, so the retry control is withheld for
// it instead of inviting a click that can only churn the row.
const NON_RESUMABLE_RUN_ERRORS = new Set<string>(["data_version_changed", DISCARDED_RUN_ERROR]);

export function isResumableRunError(code: string | null): boolean {
  return code === null || !NON_RESUMABLE_RUN_ERRORS.has(code);
}

// Where the "Você já tem dois backtests em andamento" refusal links to, so
// a user does not have to hunt through strategies to find the slot to free.
export const IN_PROGRESS_RUNS_HREF = "/estrategias#em-andamento";

export function runErrorMessage(code: string): string {
  if (code === DISCARDED_RUN_ERROR) return t.discard.reason;
  if (code in t.engineErrors) return t.engineErrors[code as EngineErrorCode];
  if (code in t.webErrors) return t.webErrors[code as keyof typeof t.webErrors];
  return code;
}

export function runStatusLabel(run: { status: string; error: string | null }): string | null {
  if (isActiveRun(run)) return t.inProgress.statusLabels[run.status];
  if (run.status !== "failed") return null;
  return isDiscardedRun(run) ? t.inProgress.discardedLabel : t.inProgress.failedLabel;
}
