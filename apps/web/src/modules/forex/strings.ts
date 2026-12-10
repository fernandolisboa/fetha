import type { ForexCatalogId } from "./strategy-catalog";

const en = {
  panel: {
    title: "Forex",
    subtitle:
      "Currency data for study, fetched with your own keys. The module stays off until you save one.",
    notice:
      "Study and decision support only: Fetha never sends orders. The CVM authorizes no forex offer to residents of Brazil, including foreign brokers over the internet.",
  },
  twelveData: {
    title: "Twelve Data key",
    help: "Free on the Basic plan (8 credits a minute, 800 a day). The free license is for internal use: its data feeds the calculations but is never drawn on a chart.",
    link: "Create a key at Twelve Data",
    placeholder: "Your Twelve Data key",
  },
  oanda: {
    title: "OANDA token (optional)",
    help: "With a token, bars come from OANDA with both bid and ask (the real spread), each pair's rules (pip, margin, swap), and can be drawn on charts. A demo account is enough, and safer: an OANDA token is not read-only, it can also trade on its account. Opening it is your call: the CVM has warned that OANDA is not authorized to solicit clients in Brazil; here it is only a data source.",
    link: "How to get an OANDA token",
    placeholder: "Your OANDA token",
    environment: "Account",
    environments: { practice: "Demo (practice)", live: "Real (live)" },
  },
  key: {
    saved: (last4: string) => `Saved, ending ••••${last4}`,
    unreadable: "The saved key could not be read; save it again",
    none: "No key saved",
    save: "Save",
    test: "Test",
    remove: "Remove",
    saving: "Saving…",
    testing: "Testing…",
    removing: "Removing…",
    savedMessage: "Key saved.",
    removedMessage: "Key removed, along with the data fetched with it.",
    testOk: "The key works.",
    errors: {
      invalid: "That does not look like a key for this provider.",
      key_invalid: "The provider rejected this key.",
      key_unreachable: "Could not reach the provider right now. Try again in a moment.",
      no_account: "This token has no account on the chosen environment.",
      rate_limited: "Too many attempts recently. Try again in a moment.",
      no_key: "No key is saved.",
      unavailable: "Couldn't do that right now. Try again in a moment.",
    },
  },
  pairs: {
    title: "Pairs",
    help: "Up to 20 pairs, written like EUR/USD.",
    add: "Add",
    placeholder: "EUR/USD",
    remove: (pair: string) => `Remove ${pair}`,
    errors: {
      invalid: "Write the pair as two currency codes, like EUR/USD.",
      empty: "Keep at least one pair.",
      too_many: "Up to 20 pairs.",
      rate_limited: "Too many changes recently. Try again in a moment.",
      unavailable: "Couldn't save the pairs right now. Try again in a moment.",
    },
  },
  data: {
    title: "Stored data",
    subtitle: "Fetched only when you ask, with your key, and kept for you alone.",
    off: "Save a key to turn the module on.",
    source: { twelve_data: "Source in use: Twelve Data", oanda: "Source in use: OANDA" },
    credits: (used: number) => `Twelve Data credits used today: ${String(used)} of 800`,
    empty: "Nothing fetched yet.",
    refresh: "Update now",
    refreshing: "Updating…",
    columns: { pair: "Pair", bars: "1h bars", since: "Since", last: "Last bar" },
    outcome: {
      updated: (n: number) => `Updated: ${String(n)} ${n === 1 ? "pair" : "pairs"}.`,
      fresh: (n: number) => `Already current: ${String(n)}.`,
      failed: (pairs: string) => `Failed: ${pairs}.`,
      specs: "Pair rules (pip, margin, swap) updated from OANDA.",
    },
    reasons: {
      key_invalid: "key refused",
      not_found: "pair not offered",
      unexpected_shape: "unexpected answer",
      no_response: "no answer",
      provider_error: "provider error",
    },
    keyUnreadable: "The saved key could not be read; save it again.",
    errors: {
      rate_limited: "Too many updates recently. Try again in a moment.",
      unavailable: "Couldn't update right now. Try again in a moment.",
    },
  },
  screen: {
    overline: "Study",
    headline: "Forex",
    source: {
      twelve_data: "Twelve Data · calculations only",
      oanda: (environment: string) => `OANDA · ${environment}`,
    },
    account: (currency: string, capital: string | null) =>
      `${currency} account · ${capital ?? "no capital set"}`,
    refresh: "Update data",
    refreshing: "Updating…",
    keysLink: "Keys and pairs",
    riskNotice:
      "Leveraged forex loses money for most retail traders: ESMA found 74% to 89% of retail CFD accounts lose money (2018). No forex or CFD offer is registered with the CVM, so no broker may offer it to retail investors in Brazil. Fetha sends no order: this is a study.",
    riskLesson: "Read the lesson on forex regulation in Brazil",
    noKey: {
      title: "The desk starts with a key",
      body: "A study desk for currency pairs: Fetha fetches hourly bars with your own key, reads each pair's trend, RSI and ATR, and shows reference strategies with their sources. No order goes to any broker.",
      twelveData:
        "Twelve Data: a free key on the Basic plan. Its data feeds the calculations and is never drawn on a chart.",
      oanda:
        "OANDA: a practice account token brings bid and ask (the real spread) and each pair's rules.",
      save: "Save a key",
      lessons: "Start with the lessons",
      lessonWhatIsForex: "What is forex",
      lessonEvidence: "Forex strategy families and their evidence",
    },
    keyUnreadable: {
      title: "The saved key can no longer be read",
      body: "The key is stored encrypted and no longer opens, so nothing is fetched with it. Save it again to bring the desk back.",
      save: "Save the key again",
    },
    setupIncomplete: (missing: string) =>
      `Missing from the study account: ${missing}. Sizing and risk need them.`,
    missingCapital: "the capital",
    missingSpread: (pairs: string) => `the spread for ${pairs}`,
    firstFetch:
      "Nothing fetched yet: the first update brings about ten months of hourly bars per pair.",
    firstBackfill:
      "Building the history: each update also brings older bars, up to 24 months per pair.",
    running: "Updating data…",
    stopped: {
      quota_minute: (pairs: string, count: number, minutes: number | null) =>
        `Stopped at Twelve Data's limit (8 a minute): ${pairs} ${count === 1 ? "waits" : "wait"} for the next update${minutes === null ? "" : `, in ${String(minutes)} min`}.`,
      quota_day: (pairs: string, count: number) =>
        `Twelve Data's daily limit (800) is used up: ${pairs} ${count === 1 ? "waits" : "wait"} until tomorrow.`,
      provider_rate_limited: (pairs: string, count: number) =>
        `The provider asked to slow down: ${pairs} ${count === 1 ? "waits" : "wait"} for the next update.`,
      history_restarted: (pairs: string, count: number) =>
        `The provider no longer holds the hours between the stored history and today: the history of ${pairs} ${count === 1 ? "starts" : "start"} again from what it has.`,
    },
    failedPair: (pair: string, reason: string) => `${pair} was not updated: ${reason}.`,
    and: "and",
  },
  recommendations: {
    start: "Find recommendations",
    stop: "Stop",
    findingIdeas: "Reading signals…",
    summarizing: (index: number, total: number) =>
      `Backtests (${String(index)} of ${String(total)})`,
    stoppedByUser: "Stopped.",
    rateLimited: "Too many requests recently. Try again in a moment.",
    summariesRateLimited: (items: string) =>
      `Reached the summaries' own limit (24 per 10 minutes): ${items} are left for up to 10 min from now.`,
    timeCap: "Stopped after 10 minutes of retries.",
    error: "Couldn't do that right now. Try again in a moment.",
  },
  pairList: {
    title: "Pairs",
    empty: "No bar for this pair yet.",
    columns: {
      pair: "Pair",
      close: "Close",
      change: "Day",
      trend: "Trend",
      rsi: "RSI",
      atr: "ATR (14)",
      age: "Data",
    },
    trend: { up: "Up", down: "Down", sideways: "Sideways" },
    momentum: { oversold: "oversold", overbought: "overbought", neutral: "neutral" },
    noReading: "short history",
    history: (months: number) => `History: ${String(months)} of 24 months`,
  },
  study: {
    title: "Study account",
    edit: "Edit",
    rows: {
      currency: "Currency",
      capital: "Capital",
      risk: "Risk per operation",
      leverage: "Leverage",
      slippage: "Slippage",
      spread: "Spread",
    },
    notSet: "not set",
    strategyRisk: "the strategy's (2%)",
    defaultLeverage: "OANDA's or ESMA's",
    defaultSlippage: "0.5 pip (default)",
    pairSpreads: (count: number) =>
      `${String(count)} ${count === 1 ? "pair has" : "pairs have"} a spread of its own`,
    dialog: {
      title: "Study account",
      description:
        "The figures that size study operations. None of them reaches a broker; leave a field empty for its default.",
      currency: "Account currency",
      currencyChange: "Changing the currency clears the capital: enter it in the new currency.",
      capital: "Capital",
      risk: "Risk per operation (%)",
      leverage: "Leverage (1 to 50)",
      slippage: "Slippage (pips)",
      spread: "Spread for every pair (pips)",
      spreadHelp: "Use the spread your broker shows for the pair.",
      pairSpreads: "Spread per pair (pips)",
      pairDefault: "same as above",
      oandaHint: (pips: string, when: string) => `OANDA spread now: ${pips} (${when})`,
      useHint: "Use",
      save: "Save",
      saving: "Saving…",
      cancel: "Cancel",
      errors: {
        capital: (digits: number): string =>
          digits === 0
            ? "Enter a positive whole amount, like 1.000.000."
            : "Enter a positive amount with up to two decimals, like 10.000,00.",
        risk: "Risk per operation goes from 0.1% to 5%.",
        leverage: "Leverage goes from 1 to 50.",
        slippage: "Slippage goes from 0 to 10 pips.",
        spread: "A spread is above 0 and up to 100 pips.",
        invalid: "A value is out of its range. Check the fields and save again.",
        unknown_pair: "A pair left your list meanwhile. Reload the page.",
        rate_limited: "Too many changes recently. Try again in a moment.",
        unavailable: "Couldn't save right now. Try again in a moment.",
      },
    },
  },
  keyStatus: {
    title: "Data source",
    twelve_data: "Twelve Data key",
    oanda: "OANDA token",
  },
  strategies: {
    title: "Strategies",
    toggle: (name: string) => `Use ${name}`,
    saveError: "Couldn't change the strategies right now. Try again in a moment.",
  },
  strategyPage: {
    overline: "Reference strategy · Forex",
    back: "Back to Forex",
    timeframe: { "60m": "1-hour bars", "240m": "4-hour bars", D1: "Daily bars" },
    evidence: { documented: "documented evidence", weak: "weak evidence" },
    summary: "What it does",
    rules: "Rules",
    sources: "Sources",
    readOn: (date: string) => `read on ${date}`,
    departures: "Where it departs from the source",
    rollTitle: "Entry time",
    roll: "Daily entries happen at 17:00 New York, when retail spreads widen: use the spread your broker shows at that hour.",
  },
  strategyProse: {
    "fx-trend-sma-50-200": {
      summary:
        "Long while the 50-bar average is above the 200-bar average on daily bars, short while it is below. Always positioned: after a stop it enters again at the next open if the averages still agree. Trend in currencies is documented (Moskowitz, Ooi and Pedersen, 2012); 50/200 is ChartSchool's medium- to long-term crossover, which warns of many whipsaws when there is no trend.",
      departures: [
        "The paper's rule (the sign of the past 12-month excess return) needs a lagged price, which the strategy language cannot write; the 50/200 crossover stands in for it.",
        "The 2 × ATR(20) stop and the 2% risk per operation come from the Turtle rules, not from either source.",
      ],
    },
    "fx-donchian-20-10": {
      summary:
        "Turtle System 1 on daily bars: enters on a close beyond the 20-bar Donchian channel, exits on the opposite 10-bar breakout, stops at 2 × ATR(20) and risks 2% per operation.",
      departures: [
        "Entries and exits happen on a close beyond the channel and fill at the next open; the Turtles bought the moment price crossed the channel.",
        "No skip-after-a-winner filter, no 55-day failsafe and no adding units every ½N.",
        "The opposite signal comes before the 10-bar exit on purpose: a close beyond the opposite 20-bar channel is also beyond the 10-bar one, and listed first it reverses into the new breakout instead of only closing.",
        "System 2 (55/20) is not in the catalog.",
      ],
    },
    "fx-bollinger-rsi-revert": {
      summary:
        "Mean reversion on 4-hour bars: enters when the bar's low touches the lower Bollinger band (20 periods, 2 standard deviations) and its close is back at or above it, with RSI(14) below 30 and ADX(14) below 20 (no trend, in Wilder's reading); the short mirrors it. Target at the middle band as read at the signal bar, stop at 2 × ATR(20), 2% risk per operation. A close outside the band never enters: Bollinger reads it as continuation, not reversal.",
      departures: [
        "Four conditions at once are rare: the strategy trades little and its tests say little, which is why its evidence is weak.",
        "The 2 × ATR(20) stop is the Turtles' daily rule applied to 4-hour bars, an extrapolation no source tested.",
      ],
    },
  } satisfies Record<ForexCatalogId, { summary: string; departures: string[] }>,
  card: {
    title: (side: "buy" | "sell", pairLabel: string) =>
      `${side === "buy" ? "Buy" : "Sell"} ${pairLabel}`,
    sentenceWithTarget: (
      title: string,
      risk: string,
      brl: string | null,
      reward: string,
      target: string,
      stop: string,
    ) =>
      `${title}: risk ${risk}${brl === null ? "" : ` (${brl})`} to make up to ${reward} if the price reaches ${target} before ${stop}.`,
    sentenceNoTarget: (
      title: string,
      risk: string,
      brl: string | null,
      stop: string,
      stopVerb: string,
      bars: number,
      timeframeWord: string,
    ) =>
      `${title}: risk ${risk}${brl === null ? "" : ` (${brl})`} if the price ${stopVerb} ${stop}; no target, exits by the strategy's rule or in up to ${String(bars)} ${timeframeWord} bars.`,
    stopVerb: { buy: "falls to", sell: "rises to" },
    timeframeWord: { "60m": "hourly", "240m": "4-hour", D1: "daily" },
    figures: {
      risk: "Risk",
      reward: "Gain up to",
      noTarget: "no target",
      rewardToRisk: "Gain ÷ risk",
    },
    levels: {
      entryLabel: "Entry",
      entry: (date: string) => `Close of ${date}; the strategy enters at the next open`,
      stop: "Stop",
      target: "Target",
      noTargetExits: "No target: exits by the strategy's rule or its time limit",
    },
    size: {
      units: "Size",
      lots: "Lots",
      margin: "Margin",
      marginSource: { leverage: "leverage", rate: "broker's rate", esma_default: "ESMA default" },
      marginHint: (leverage: string, source: string) => `leverage ${leverage}, ${source}`,
    },
    costs: {
      spread: "Spread",
      spreadSource: { quote: "from the broker's current quote", settings: "from your setting" },
      slippage: "Slippage",
      swapPerNight: "Swap per night",
      swapNotModeled: "swap not included: Twelve Data does not report rates",
      timeLimitLabel: "Time limit: closes by",
    },
    brl: {
      ptaxLabel: "PTAX",
      ptaxOf: "of",
      stale: "outdated",
      missing: "R$ —, no PTAX",
    },
    details: { title: "Details", indicators: "Indicator readings at the signal bar" },
  },
  rule: {
    side: { long: "Buy", short: "Sell" },
    entry: "Enters when, at the bar's close:",
    exits: "Exits on whichever comes first, in this order:",
    sizing: "Size",
    and: "all of these",
    or: "any of these",
    not: "not",
    operand: {
      open: "Open",
      high: "High",
      low: "Low",
      close: "Close",
      tradedQuantity: "Volume",
      sma: (length: number) => `${String(length)}-bar average`,
      ema: (length: number) => `${String(length)}-bar exponential average`,
      rsi: (length: number) => `RSI ${String(length)}`,
      atr: (length: number) => `ATR ${String(length)}`,
      adx: (length: number) => `ADX ${String(length)}`,
      donchian_high: (length: number) => `Donchian channel high (${String(length)} bars)`,
      donchian_low: (length: number) => `Donchian channel low (${String(length)} bars)`,
      bollinger_upper: (length: number, deviations: string) =>
        `Upper Bollinger band (${String(length)} bars, ${deviations} deviations)`,
      bollinger_lower: (length: number, deviations: string) =>
        `Lower Bollinger band (${String(length)} bars, ${deviations} deviations)`,
      iv_rank: (sessions: number) => `IV rank (${String(sessions)} sessions)`,
    },
    comparators: { ">": ">", ">=": "≥", "<": "<", "<=": "≤", "==": "=", "!=": "≠" },
    oppositeSignal: "Opposite signal: the other side's entry appears",
    condition: "Closes when:",
    level: {
      stop: "Stop",
      target: "Target",
      atr: (kind: string, multiple: string, length: number) =>
        `${kind} at ${multiple} × ATR ${String(length)} from the entry`,
      pips: (kind: string, pips: string) => `${kind} at ${pips} from the entry`,
      indicator: (kind: string, indicator: string) =>
        `${kind} at the ${indicator}, read at the signal bar`,
    },
    time: (bars: number) => `Exits after ${String(bars)} ${bars === 1 ? "bar" : "bars"}`,
    fixedRisk: (percent: string) =>
      `Risks ${percent} of the capital per operation, or the risk you set in the study account`,
  },
  // docs/adr/0090 section 11: fixed copy for a strategy×pair with no idea, never an engine
  // message (`engineErrorCopy` covers `engine_error`'s own code/path mapping).
  outcomes: {
    no_signal: "No signal at the close of this pair.",
    awaiting_data: "Waiting for fresher data for this pair.",
    spread_missing: "Set a spread for this pair in the study account to get ideas.",
    no_room: "No room: the target is already behind the entry.",
    insufficientData: (pairs: string[]) =>
      `To convert into the account currency, add ${pairs.join(", ")} to the pair list.`,
  },
  ideas: {
    openTitle: "Open ideas",
    newTitle: "New ideas",
    outcomesTitle: "No idea this time",
    openedBadge: (bars: number) =>
      bars === 0 ? "Open this bar" : `Open ${String(bars)} ${bars === 1 ? "bar" : "bars"}`,
    continuesBadge: (at: string) => `Signal continues (${at})`,
    newBadge: "New",
  },
  record: {
    title: "How the ideas aged",
    scored: "Scored",
    notFilled: "Not executed",
    unscorable: "No data",
    pnlSum: "Summed result",
    pnlAverage: "Average per closed idea",
    reason: {
      target: "Target",
      stop: "Stop",
      condition: "Exit rule",
      time: "Time",
      stop_out: "Stop-out",
    },
  },
  // docs/adr/0090 section 14: a verdict ("Pedir a opinião do Fetha") is Fetha's own study aid on
  // an idea, computed from the engine's facts and nothing else; strings here mirror
  // `decisions/strings.ts`'s `forexResearch` because `forex` may not import `decisions`
  // (ARCHITECTURE.md), not because the copy is meant to drift between the two.
  opinion: {
    trigger: "Ask Fetha's opinion",
    pending: "Asking Fetha's opinion…",
    overviewTitle: "Fetha's overview",
    groups: { enter: "I would enter", wait: "I would wait", do_not_enter: "I would not enter" },
    alertsLabel: "Fetha's alerts",
    recordTitle: "How Fetha's opinions aged",
    noKeyBefore: "For Fetha to give an opinion on the ideas, save your Anthropic key in ",
    noKeyLink: "Settings › AI",
  },
  // docs/adr/0090 section 11: `/api/forex/summaries`'s own fixed copy for the statuses that
  // are not an engine error (`engineErrorCopy` covers `engine_error`).
  summaries: {
    notReady: "Finish setting up the study account before computing a summary for this pair.",
    spreadMissing: "Set a spread for this pair in the study account to get a summary.",
    historyIncomplete: "This pair's history is not complete yet; try again after the next sync.",
    title: "Backtest summary",
    periodJoin: "to",
    basisLine: "marked at mid price · no commission or tax · zero risk-free rate",
    annualizedBasis: "260-session year",
    timeExitNote:
      "Ideas from this history exit within 20 bars; the backtest follows the strategy's own exits.",
    dataThrough: "Data through",
    figures: {
      totalReturn: "Total return",
      cagr: "CAGR",
      maxDrawdown: "Max drawdown",
      sharpe: "Sharpe",
      winRate: "Win rate",
      operations: "Operations",
      stopOuts: "Stop-outs",
      costsPaid: "Costs paid",
      spread: "Spread",
      slippage: "Slippage",
      swap: "Swap",
      swapNotModeled: "swap not included: no swap rates for this instrument",
    },
    notes: {
      missing_bars:
        "Some bars are missing in this period; an order waiting on one filled at the next bar present.",
      intrabar_stop_assumed:
        "On some bars both the stop and the target were reached; the stop was assumed to come first.",
      negative_cash: "Cash went below zero after an exit at least once; the run went on with it.",
      short_window_not_annualized: "Too few sessions to annualize CAGR and Sharpe.",
    },
    windows: {
      title: "Walk-forward windows",
      columns: {
        period: "Window",
        totalReturn: "Return",
        maxDrawdown: "Drawdown",
        operations: "Operations",
      },
    },
    pending: {
      awaitingHistory: "awaiting full history",
      queued: "queued",
      computing: "computing…",
    },
    stale: "recomputing…",
    recalcFailed: "Recompute failed; showing the last summary.",
    failed: "Couldn't compute this summary. Try again in a moment.",
    sessionExpired: "Your session expired; sign in again to compute this summary.",
    rateLimited: "Summary limit reached (24 every 10 minutes); try again in up to 10 min.",
    testButton: (pair: string) => `Test on ${pair}`,
    noHistoryYet: "This pair's history is not complete yet.",
  },
};

const ptBR: typeof en = {
  panel: {
    title: "Forex",
    subtitle:
      "Dados de câmbio para estudo, buscados com as suas próprias chaves. O módulo fica desligado até você salvar uma.",
    notice:
      "Só estudo e apoio à decisão: o Fetha não envia ordens. A CVM não autoriza nenhuma oferta de forex a residentes no Brasil, nem de corretoras estrangeiras pela internet.",
  },
  twelveData: {
    title: "Chave da Twelve Data",
    help: "Grátis no plano Basic (8 créditos por minuto, 800 por dia). A licença gratuita é para uso interno: os dados entram nos cálculos, mas nunca aparecem em gráfico.",
    link: "Criar uma chave na Twelve Data",
    placeholder: "Sua chave da Twelve Data",
  },
  oanda: {
    title: "Token da OANDA (opcional)",
    help: "Com o token, os candles vêm da OANDA com compra e venda (o spread real), as regras de cada par (pip, margem, swap) e podem aparecer em gráficos. Uma conta demo basta e é mais segura: o token da OANDA não é só de leitura, ele também pode operar na conta. Abrir a conta é decisão sua: a CVM já alertou que a OANDA não está autorizada a captar clientes no Brasil; aqui ela é só fonte de dados.",
    link: "Como conseguir um token da OANDA",
    placeholder: "Seu token da OANDA",
    environment: "Conta",
    environments: { practice: "Demo (practice)", live: "Real (live)" },
  },
  key: {
    saved: (last4: string) => `Salva, terminada em ••••${last4}`,
    unreadable: "A chave salva não pôde ser lida; salve de novo",
    none: "Nenhuma chave salva",
    save: "Salvar",
    test: "Testar",
    remove: "Remover",
    saving: "Salvando…",
    testing: "Testando…",
    removing: "Removendo…",
    savedMessage: "Chave salva.",
    removedMessage: "Chave removida, junto com os dados buscados com ela.",
    testOk: "A chave funciona.",
    errors: {
      invalid: "Isso não parece uma chave deste provedor.",
      key_invalid: "O provedor recusou essa chave.",
      key_unreachable: "Não foi possível falar com o provedor agora. Tente de novo em instantes.",
      no_account: "Esse token não tem conta no ambiente escolhido.",
      rate_limited: "Muitas tentativas em pouco tempo. Tente de novo em instantes.",
      no_key: "Nenhuma chave está salva.",
      unavailable: "Não deu para fazer isso agora. Tente de novo em instantes.",
    },
  },
  pairs: {
    title: "Pares",
    help: "Até 20 pares, escritos como EUR/USD.",
    add: "Adicionar",
    placeholder: "EUR/USD",
    remove: (pair: string) => `Remover ${pair}`,
    errors: {
      invalid: "Escreva o par como dois códigos de moeda, como EUR/USD.",
      empty: "Mantenha pelo menos um par.",
      too_many: "No máximo 20 pares.",
      rate_limited: "Muitas mudanças em pouco tempo. Tente de novo em instantes.",
      unavailable: "Não deu para salvar os pares agora. Tente de novo em instantes.",
    },
  },
  data: {
    title: "Dados guardados",
    subtitle: "Buscados só quando você pede, com a sua chave, e guardados só para você.",
    off: "Salve uma chave para ligar o módulo.",
    source: { twelve_data: "Fonte em uso: Twelve Data", oanda: "Fonte em uso: OANDA" },
    credits: (used: number) => `Créditos da Twelve Data usados hoje: ${String(used)} de 800`,
    empty: "Nada buscado ainda.",
    refresh: "Atualizar agora",
    refreshing: "Atualizando…",
    columns: { pair: "Par", bars: "Candles de 1h", since: "Desde", last: "Último candle" },
    outcome: {
      updated: (n: number) => `Atualizados: ${String(n)} ${n === 1 ? "par" : "pares"}.`,
      fresh: (n: number) => `Já em dia: ${String(n)}.`,
      failed: (pairs: string) => `Falharam: ${pairs}.`,
      specs: "Regras dos pares (pip, margem, swap) atualizadas pela OANDA.",
    },
    reasons: {
      key_invalid: "chave recusada",
      not_found: "par não oferecido",
      unexpected_shape: "resposta inesperada",
      no_response: "sem resposta",
      provider_error: "erro do provedor",
    },
    keyUnreadable: "A chave salva não pôde ser lida; salve de novo.",
    errors: {
      rate_limited: "Muitas atualizações em pouco tempo. Tente de novo em instantes.",
      unavailable: "Não deu para atualizar agora. Tente de novo em instantes.",
    },
  },
  screen: {
    overline: "Estudo",
    headline: "Forex",
    source: {
      twelve_data: "Twelve Data · só cálculos",
      oanda: (environment: string) => `OANDA · ${environment}`,
    },
    account: (currency: string, capital: string | null) =>
      `Conta em ${currency} · ${capital ?? "sem capital"}`,
    refresh: "Atualizar dados",
    refreshing: "Atualizando…",
    keysLink: "Chaves e pares",
    riskNotice:
      "O forex alavancado faz a maioria dos investidores de varejo perder dinheiro: segundo a ESMA (2018), de 74% a 89% das contas de varejo em CFDs têm prejuízo. Nenhuma oferta de forex ou CFD está registrada na CVM, então nenhuma corretora pode oferecê-lo ao varejo no Brasil. O Fetha não envia ordens: isto é estudo.",
    riskLesson: "Leia a lição sobre a regulação do forex no Brasil",
    noKey: {
      title: "A mesa começa com uma chave",
      body: "Uma mesa de estudo de pares de moedas: o Fetha busca candles de uma hora com a sua própria chave, lê a tendência, o RSI e o ATR de cada par e mostra estratégias de referência com as suas fontes. Nenhuma ordem vai para corretora alguma.",
      twelveData:
        "Twelve Data: chave grátis no plano Basic. Os dados entram nos cálculos e nunca aparecem em gráfico.",
      oanda:
        "OANDA: o token de uma conta demo traz compra e venda (o spread real) e as regras de cada par.",
      save: "Salvar uma chave",
      lessons: "Comece pelas lições",
      lessonWhatIsForex: "O que é o mercado forex",
      lessonEvidence: "Famílias de estratégias de forex e suas evidências",
    },
    keyUnreadable: {
      title: "Não dá mais para ler a chave salva",
      body: "A chave está guardada criptografada e não abre mais, então nada é buscado com ela. Salve de novo para a mesa voltar.",
      save: "Salvar a chave de novo",
    },
    setupIncomplete: (missing: string) =>
      `Falta na conta de estudo: ${missing}. O tamanho e o risco das operações dependem disso.`,
    missingCapital: "o capital",
    missingSpread: (pairs: string) => `o spread de ${pairs}`,
    firstFetch:
      "Nada buscado ainda: a primeira atualização traz uns dez meses de candles de uma hora por par.",
    firstBackfill:
      "Montando o histórico: cada atualização também traz candles mais antigos, até 24 meses por par.",
    running: "Atualizando dados…",
    stopped: {
      quota_minute: (pairs: string, count: number, minutes: number | null) =>
        `Parei no limite da Twelve Data (8 por minuto): ${pairs} ${count === 1 ? "fica" : "ficam"} para a próxima atualização${minutes === null ? "" : `, daqui a ${String(minutes)} min`}.`,
      quota_day: (pairs: string, count: number) =>
        `O limite diário da Twelve Data (800) acabou: ${pairs} ${count === 1 ? "fica" : "ficam"} para amanhã.`,
      provider_rate_limited: (pairs: string, count: number) =>
        `O provedor pediu para ir mais devagar: ${pairs} ${count === 1 ? "fica" : "ficam"} para a próxima atualização.`,
      history_restarted: (pairs: string, count: number) =>
        `O provedor não tem mais as horas entre o histórico guardado e hoje: o histórico de ${pairs} ${count === 1 ? "recomeça" : "recomeçam"} a partir do que o provedor tem.`,
    },
    failedPair: (pair: string, reason: string) => `${pair} não foi atualizado: ${reason}.`,
    and: "e",
  },
  recommendations: {
    start: "Buscar recomendações",
    stop: "Parar",
    findingIdeas: "Lendo sinais…",
    summarizing: (index: number, total: number) =>
      `Backtests (${String(index)} de ${String(total)})`,
    stoppedByUser: "Busca interrompida.",
    rateLimited: "Muitas tentativas em pouco tempo. Tente de novo em instantes.",
    summariesRateLimited: (items: string) =>
      `Cheguei ao limite de 24 resumos a cada 10 minutos: ${items} ficam para daqui a até 10 min.`,
    timeCap: "Parei depois de 10 minutos tentando.",
    error: "Não deu para fazer isso agora. Tente de novo em instantes.",
  },
  pairList: {
    title: "Pares",
    empty: "Nenhum candle deste par ainda.",
    columns: {
      pair: "Par",
      close: "Fechamento",
      change: "Dia",
      trend: "Tendência",
      rsi: "RSI",
      atr: "ATR (14)",
      age: "Dados",
    },
    trend: { up: "Alta", down: "Baixa", sideways: "Lateral" },
    momentum: { oversold: "sobrevendido", overbought: "sobrecomprado", neutral: "neutro" },
    noReading: "histórico curto",
    history: (months: number) => `Histórico: ${String(months)} de 24 meses`,
  },
  study: {
    title: "Conta de estudo",
    edit: "Editar",
    rows: {
      currency: "Moeda",
      capital: "Capital",
      risk: "Risco por operação",
      leverage: "Alavancagem",
      slippage: "Deslizamento",
      spread: "Spread",
    },
    notSet: "não definido",
    strategyRisk: "padrão da estratégia (2%)",
    defaultLeverage: "padrão da OANDA ou da ESMA",
    defaultSlippage: "0,5 pip (padrão)",
    pairSpreads: (count: number) =>
      `${String(count)} ${count === 1 ? "par tem spread próprio" : "pares têm spread próprio"}`,
    dialog: {
      title: "Conta de estudo",
      description:
        "Os números que dimensionam as operações de estudo. Nenhum deles chega a uma corretora; deixe um campo vazio para usar o padrão.",
      currency: "Moeda da conta",
      currencyChange: "Trocar a moeda apaga o capital: informe o valor na moeda nova.",
      capital: "Capital",
      risk: "Risco por operação (%)",
      leverage: "Alavancagem (de 1 a 50)",
      slippage: "Deslizamento (pips)",
      spread: "Spread para todos os pares (pips)",
      spreadHelp: "Use o spread que a sua corretora mostra para o par.",
      pairSpreads: "Spread por par (pips)",
      pairDefault: "igual ao geral",
      oandaHint: (pips: string, when: string) => `Spread na OANDA agora: ${pips} (${when})`,
      useHint: "Usar",
      save: "Salvar",
      saving: "Salvando…",
      cancel: "Cancelar",
      errors: {
        capital: (digits: number) =>
          digits === 0
            ? "Informe um valor positivo e inteiro, como 1.000.000."
            : "Informe um valor positivo com até duas casas decimais, como 10.000,00.",
        risk: "O risco por operação vai de 0,1% a 5%.",
        leverage: "A alavancagem vai de 1 a 50.",
        slippage: "O deslizamento vai de 0 a 10 pips.",
        spread: "O spread precisa ser maior que 0 e de no máximo 100 pips.",
        invalid: "Algum valor está fora do limite. Confira os campos e salve de novo.",
        unknown_pair: "Um dos pares saiu da sua lista nesse meio-tempo. Recarregue a página.",
        rate_limited: "Muitas mudanças em pouco tempo. Tente de novo em instantes.",
        unavailable: "Não deu para salvar agora. Tente de novo em instantes.",
      },
    },
  },
  keyStatus: {
    title: "Fonte dos dados",
    twelve_data: "Chave da Twelve Data",
    oanda: "Token da OANDA",
  },
  strategies: {
    title: "Estratégias",
    toggle: (name: string) => `Usar ${name}`,
    saveError: "Não deu para mudar as estratégias agora. Tente de novo em instantes.",
  },
  strategyPage: {
    overline: "Estratégia de referência · Forex",
    back: "Voltar ao Forex",
    timeframe: { "60m": "Candles de 1 hora", "240m": "Candles de 4 horas", D1: "Candles diários" },
    evidence: { documented: "evidência documentada", weak: "evidência fraca" },
    summary: "O que ela faz",
    rules: "Regras",
    sources: "Fontes",
    readOn: (date: string) => `lido em ${date}`,
    departures: "Onde ela se afasta da fonte",
    rollTitle: "Horário das entradas",
    roll: "As entradas diárias acontecem às 17:00, horário de Nova York, quando o spread do varejo abre: use o spread que a sua corretora mostra nesse horário.",
  },
  strategyProse: {
    "fx-trend-sma-50-200": {
      summary:
        "Comprado enquanto a média de 50 candles diários está acima da de 200, vendido enquanto está abaixo. Sempre posicionado: depois de um stop, entra de novo na abertura seguinte se as médias continuarem concordando. A tendência em moedas é documentada (Moskowitz, Ooi e Pedersen, 2012); o 50/200 é o cruzamento de médio a longo prazo da ChartSchool, que avisa: sem tendência, o cruzamento dá muito sinal falso.",
      departures: [
        "A regra do artigo (o sinal do retorno excedente dos últimos 12 meses) precisa de um preço defasado, que a linguagem de estratégias não consegue escrever; o cruzamento 50/200 entra no lugar dela.",
        "O stop a 2 × ATR(20) e o risco de 2% por operação vêm das regras das Tartarugas, não de nenhuma das duas fontes.",
      ],
    },
    "fx-donchian-20-10": {
      summary:
        "O Sistema 1 das Tartarugas em candles diários: entra num fechamento além do canal de Donchian de 20 candles, sai no rompimento contrário de 10 candles, põe o stop a 2 × ATR(20) e arrisca 2% por operação.",
      departures: [
        "Entradas e saídas acontecem num fechamento além do canal e são executadas na abertura seguinte; as Tartarugas compravam no instante em que o preço cruzava o canal.",
        "Sem o filtro que pula o sinal depois de um ganho, sem a saída de segurança de 55 dias e sem acrescentar unidades a cada ½N.",
        "O sinal contrário vem antes da saída de 10 candles de propósito: um fechamento além do canal oposto de 20 candles também está além do de 10 e, listado primeiro, vira a posição para o novo rompimento em vez de só fechar.",
        "O Sistema 2 (55/20) não está no catálogo.",
      ],
    },
    "fx-bollinger-rsi-revert": {
      summary:
        "Reversão à média em candles de 4 horas: entra quando a mínima do candle toca a banda de Bollinger inferior (20 períodos, 2 desvios-padrão) e o fechamento volta para a banda ou acima dela, com RSI(14) abaixo de 30 e ADX(14) abaixo de 20 (sem tendência, na leitura de Wilder); a venda é o inverso. Alvo na banda do meio, lida no candle do sinal; stop a 2 × ATR(20); risco de 2% por operação. Fechamento fora da banda nunca entra: para Bollinger, isso é continuação, não reversão.",
      departures: [
        "Quatro condições ao mesmo tempo são raras: a estratégia opera pouco e os testes dizem pouco, por isso a evidência é fraca.",
        "O stop a 2 × ATR(20) é a regra diária das Tartarugas aplicada a candles de 4 horas, uma extrapolação que nenhuma fonte testou.",
      ],
    },
  },
  card: {
    title: (side: "buy" | "sell", pairLabel: string) =>
      `${side === "buy" ? "Compra" : "Venda"} ${pairLabel}`,
    sentenceWithTarget: (
      title: string,
      risk: string,
      brl: string | null,
      reward: string,
      target: string,
      stop: string,
    ) =>
      `${title}: arrisca ${risk}${brl === null ? "" : ` (${brl})`} para ganhar até ${reward} se o preço chegar a ${target} antes de ${stop}.`,
    sentenceNoTarget: (
      title: string,
      risk: string,
      brl: string | null,
      stop: string,
      stopVerb: string,
      bars: number,
      timeframeWord: string,
    ) =>
      `${title}: arrisca ${risk}${brl === null ? "" : ` (${brl})`} se o preço ${stopVerb} ${stop}; sem alvo, sai pela regra da estratégia ou em até ${String(bars)} candles ${timeframeWord}.`,
    stopVerb: { buy: "cair a", sell: "subir a" },
    timeframeWord: { "60m": "de 1 hora", "240m": "de 4 horas", D1: "diários" },
    figures: {
      risk: "Arrisca",
      reward: "Ganha até",
      noTarget: "sem alvo",
      rewardToRisk: "Ganho ÷ risco",
    },
    levels: {
      entryLabel: "Entrada",
      entry: (date: string) => `Fechamento de ${date}; a estratégia entra na abertura seguinte`,
      stop: "Stop",
      target: "Alvo",
      noTargetExits: "Sem alvo: sai pela regra da estratégia ou pelo limite de tempo",
    },
    size: {
      units: "Tamanho",
      lots: "Lotes",
      margin: "Margem",
      marginSource: {
        leverage: "alavancagem",
        rate: "taxa da corretora",
        esma_default: "padrão ESMA",
      },
      marginHint: (leverage: string, source: string) => `alavancagem ${leverage}, ${source}`,
    },
    costs: {
      spread: "Spread",
      spreadSource: { quote: "da cotação atual da corretora", settings: "da sua configuração" },
      slippage: "Deslizamento",
      swapPerNight: "Swap por noite",
      swapNotModeled: "swap não incluído: a Twelve Data não informa as taxas",
      timeLimitLabel: "Limite de tempo: encerra até",
    },
    brl: {
      ptaxLabel: "PTAX",
      ptaxOf: "de",
      stale: "desatualizada",
      missing: "R$ —, sem PTAX",
    },
    details: { title: "Detalhes", indicators: "Leituras dos indicadores no candle do sinal" },
  },
  rule: {
    side: { long: "Compra", short: "Venda" },
    entry: "Entra quando, no fechamento do candle:",
    exits: "Sai no que vier primeiro, nesta ordem:",
    sizing: "Tamanho",
    and: "todas estas",
    or: "qualquer uma destas",
    not: "não",
    operand: {
      open: "Abertura",
      high: "Máxima",
      low: "Mínima",
      close: "Fechamento",
      tradedQuantity: "Volume",
      sma: (length: number) => `Média de ${String(length)} candles`,
      ema: (length: number) => `Média exponencial de ${String(length)} candles`,
      rsi: (length: number) => `RSI ${String(length)}`,
      atr: (length: number) => `ATR ${String(length)}`,
      adx: (length: number) => `ADX ${String(length)}`,
      donchian_high: (length: number) => `Máxima do canal de Donchian (${String(length)} candles)`,
      donchian_low: (length: number) => `Mínima do canal de Donchian (${String(length)} candles)`,
      bollinger_upper: (length: number, deviations: string) =>
        `Banda de Bollinger superior (${String(length)} candles, ${deviations} desvios)`,
      bollinger_lower: (length: number, deviations: string) =>
        `Banda de Bollinger inferior (${String(length)} candles, ${deviations} desvios)`,
      iv_rank: (sessions: number) => `Ranking de IV (${String(sessions)} sessões)`,
    },
    comparators: { ">": ">", ">=": "≥", "<": "<", "<=": "≤", "==": "=", "!=": "≠" },
    oppositeSignal: "Sinal contrário: aparece a entrada do outro lado",
    condition: "Fecha quando:",
    level: {
      stop: "Stop",
      target: "Alvo",
      atr: (kind: string, multiple: string, length: number) =>
        `${kind} a ${multiple} × ATR ${String(length)} da entrada`,
      pips: (kind: string, pips: string) => `${kind} a ${pips} da entrada`,
      indicator: (kind: string, indicator: string) =>
        `${kind} na ${indicator}, lida no candle do sinal`,
    },
    time: (bars: number) => `Sai depois de ${String(bars)} ${bars === 1 ? "candle" : "candles"}`,
    fixedRisk: (percent: string) =>
      `Arrisca ${percent} do capital por operação, ou o risco que você definir na conta de estudo`,
  },
  outcomes: {
    no_signal: "Sem sinal no fechamento deste par.",
    awaiting_data: "Esperando dados mais novos para este par.",
    spread_missing: "Defina um spread para este par na conta de estudo para ter ideias.",
    no_room: "Sem espaço: o alvo já está atrás da entrada.",
    insufficientData: (pairs: string[]) =>
      `Para converter para a moeda da conta, adicione ${pairs.join(", ")} à lista de pares.`,
  },
  ideas: {
    openTitle: "Ideias em aberto",
    newTitle: "Novas ideias",
    outcomesTitle: "Sem ideia desta vez",
    openedBadge: (bars: number) =>
      bars === 0
        ? "Aberta neste candle"
        : `Aberta há ${String(bars)} ${bars === 1 ? "candle" : "candles"}`,
    continuesBadge: (at: string) => `Sinal continua (${at})`,
    newBadge: "Nova",
  },
  record: {
    title: "Como as ideias envelheceram",
    scored: "Avaliadas",
    notFilled: "Não executadas",
    unscorable: "Sem dados",
    pnlSum: "Resultado somado",
    pnlAverage: "Média por ideia encerrada",
    reason: {
      target: "Alvo",
      stop: "Stop",
      condition: "Regra de saída",
      time: "Tempo",
      stop_out: "Stop-out",
    },
  },
  opinion: {
    trigger: "Pedir a opinião do Fetha",
    pending: "Pedindo a opinião do Fetha…",
    overviewTitle: "Visão geral do Fetha",
    groups: { enter: "Eu entraria", wait: "Eu esperaria", do_not_enter: "Eu não entraria" },
    alertsLabel: "Alertas do Fetha",
    recordTitle: "Como as opiniões do Fetha envelheceram",
    noKeyBefore: "Para o Fetha opinar sobre as ideias, cadastre a sua chave da Anthropic em ",
    noKeyLink: "Configurações › IA",
  },
  summaries: {
    notReady: "Complete a conta de estudo antes de calcular o resumo deste par.",
    spreadMissing: "Defina um spread para este par na conta de estudo para ter um resumo.",
    historyIncomplete:
      "O histórico deste par ainda não está completo; tente de novo depois da próxima atualização.",
    title: "Resumo do backtest",
    periodJoin: "a",
    basisLine: "marcas no preço médio (mid) · sem comissão nem imposto · taxa livre de risco zero",
    annualizedBasis: "base de 260 sessões por ano",
    timeExitNote:
      "As ideias deste histórico saem em até 20 candles; o backtest segue as saídas da estratégia.",
    dataThrough: "Dados até",
    figures: {
      totalReturn: "Retorno total",
      cagr: "CAGR",
      maxDrawdown: "Drawdown máximo",
      sharpe: "Sharpe",
      winRate: "Taxa de acerto",
      operations: "Operações",
      stopOuts: "Stop-outs",
      costsPaid: "Custos pagos",
      spread: "Spread",
      slippage: "Deslizamento",
      swap: "Swap",
      swapNotModeled: "swap não incluído: não há taxas de swap para este par",
    },
    notes: {
      missing_bars:
        "Faltam candles neste período; uma ordem que esperava por um deles foi executada no candle seguinte.",
      intrabar_stop_assumed:
        "Em alguns candles o preço tocou o stop e o alvo; o teste considera que o stop veio primeiro.",
      negative_cash:
        "O caixa ficou negativo ao menos uma vez depois de uma saída; a simulação seguiu mesmo assim.",
      short_window_not_annualized: "Poucas sessões para anualizar o CAGR e o Sharpe.",
    },
    windows: {
      title: "Janelas de walk-forward",
      columns: {
        period: "Janela",
        totalReturn: "Retorno",
        maxDrawdown: "Drawdown",
        operations: "Operações",
      },
    },
    pending: {
      awaitingHistory: "aguardando histórico completo",
      queued: "na fila",
      computing: "calculando…",
    },
    stale: "recalculando…",
    recalcFailed: "Não deu para recalcular; este é o último resumo calculado.",
    failed: "Não deu para calcular este resumo. Tente de novo em instantes.",
    sessionExpired: "Sua sessão expirou; entre de novo para calcular este resumo.",
    rateLimited:
      "Chegou ao limite de 24 resumos a cada 10 minutos; tente de novo daqui a até 10 min.",
    testButton: (pair: string) => `Testar em ${pair}`,
    noHistoryYet: "O histórico deste par ainda está incompleto.",
  },
};

export const forexStrings = { en, ptBR } as const;
export const t = forexStrings.ptBR;
