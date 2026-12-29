const en = {
  kind: {
    enter: "Enter",
    do_not_enter: "Do not enter",
    hold: "Hold",
    adjust: "Adjust",
    exit: "Exit",
  },
  claim: {
    label: "Thesis claim",
    none: "None (scored on P&L only)",
    close_above: "Closes above a level",
    close_below: "Closes below a level",
    operation_pnl_positive: "Operation's P&L is positive",
    instrument: "Instrument",
    level: "Level",
  },
  form: {
    trigger: "Record decision",
    title: "Record a decision",
    rationale: "Rationale",
    rationalePlaceholder: "Why this decision, in your own words",
    confidence: "Confidence (%)",
    horizon: "Horizon",
    submit: "Save decision",
    cancel: "Cancel",
    invalidLevel: "Enter a valid, positive level",
    invalidConfidence: "Enter a confidence between 0 and 100",
    invalidInstrument: "Enter a valid ticker (4-12 letters or digits)",
    invalidHorizon: "The horizon cannot be before today",
  },
  errors: {
    invalid: "Some fields are invalid. Review the values before saving.",
    not_found: "This signal or operation no longer exists or is no longer open.",
    not_allowed: "This decision kind is not allowed here.",
    duplicate: "This signal already has a decision recorded.",
    archived: "This suggestion has been archived and no longer takes decisions.",
    horizon_in_past: "The horizon cannot be before today.",
    horizon_session_closed: "Today's session has already closed. Pick another date.",
    backdated_study:
      "A backdated simulation is a study: its outcome is already known, so it takes no decisions.",
    rate_limited: "Too many decisions recorded recently. Try again in a moment.",
    unavailable: "Couldn't save right now. Try again in a moment.",
  },
  answered: "Decision recorded",
  journal: {
    overline: "Journal",
    title: "Journal",
    score: {
      pending: "not yet scored",
      pnlLabel: "P&L",
      normalizedPnlLabel: "Normalized P&L",
      thesisHeld: "Thesis confirmed",
      thesisNotHeld: "Thesis not confirmed",
      thesisNone: "No verifiable thesis",
      brierLabel: "Brier score",
      counterfactualLabel: "Had you entered",
      unscorable: "Not scorable",
      // Every reason a real run can insert: a code
      // missing here — a new engine error, `scoring_failed`, or anything
      // this map falls behind on — falls back to `unscorableReasonGeneric`,
      // never the raw storage code, which is an internal detail, not a
      // sentence in the user's own language.
      unscorableReasons: {
        "build_failed:missing_entry_price": "no entry price recorded",
        "build_failed:missing_strategy_version": "the strategy version no longer exists",
        "build_failed:unknown_structure": "the structure is no longer in the catalog",
        "build_failed:unresolvable_horizon_session":
          "the horizon date is not on the trading calendar",
        "build_failed:unknown_decision_kind": "unknown decision kind",
        "build_failed:mismatched_expiry": "legs do not share a single expiry",
        "build_failed:invalid_inputs": "the recorded decision could not be read back",
        "build_failed:operation_not_found": "the portfolio operation no longer exists",
        "build_failed:no_position_at_decision":
          "the operation held nothing when the decision was made",
        "build_failed:unknown_series": "an option series is unknown to the reference data",
        "build_failed:unresolvable_fill_session": "a fill's date is not on the trading calendar",
        "build_failed:corporate_action_normalization_skipped":
          "a corporate action could not be applied to this operation's fills",
        "engine_error:invalid_input": "invalid input",
        "engine_error:missing_instrument": "missing instrument data",
        "engine_error:unsupported": "unsupported by the engine",
        "engine_error:no_series_matches": "no matching option series",
        "engine_error:degenerate_strikes": "degenerate option strikes",
        "engine_error:unsizeable": "operation could not be sized",
        "engine_error:checkpoint_mismatch": "checkpoint mismatch",
        insufficient_data: "market data never arrived",
      } as Record<string, string>,
      unscorableReasonGeneric: "could not be scored",
    },
    originSignal: (strategyName: string, ticker: string) => `${strategyName} · ${ticker}`,
    originOperation: (structureName: string, underlying: string) =>
      `${structureName} · ${underlying}`,
    originHeldOperation: (underlying: string) => `Portfolio operation · ${underlying}`,
    originPaperOperation: (underlying: string) => `Simulated operation · ${underlying}`,
    originSuggestion: (structureName: string, underlying: string) =>
      `Fetha's suggestion · ${structureName} · ${underlying}`,
    originResearchIdea: (structureName: string, underlying: string) =>
      `Fetha's research · ${structureName} · ${underlying}`,
    confidenceLabel: "Confidence",
    horizonLabel: "Horizon",
    claimLabel: "Thesis",
    claimNone: "No claim; scored on P&L only",
    claimCloseAbove: (instrument: string, level: string) => `${instrument} closes above ${level}`,
    claimCloseBelow: (instrument: string, level: string) => `${instrument} closes below ${level}`,
    claimOperationPnlPositive: "Operation's P&L is positive",
    points: (value: string) => `${value} points`,
    analysis: {
      badge: "AI analysis",
      informedLabel: "Analyses before this decision",
      originSignal: (ticker: string) => `Signal · ${ticker}`,
      originBacktest: (from: string, to: string) => `Backtest · ${from} to ${to}`,
      outlookLabel: "Outlook",
      outlookNone: "No verifiable outlook",
      outlookUndated: "The outlook could not be placed on the trading calendar",
      likelihoodLabel: "Likelihood",
      outlookHeld: "Outlook confirmed",
      outlookNotHeld: "Outlook not confirmed",
      originSuggestion: (structure: string, underlying: string) =>
        `Suggestion · ${structure} · ${underlying}`,
      originResearch: "Fetha's research",
      originForexResearch: "Fetha's forex opinion",
      verdictLabel: "Verdict",
    },
  },
  trackRecord: {
    title: "Track record",
    waitingForFirst:
      "Your hit rate and calibration appear here once the first decision reaches its horizon.",
    stillWaiting: (panels: string) => `Still waiting for a score: ${panels}.`,
    paperTitle: "Simulated portfolios",
    paperSubtitle: "Decisions on simulated operations, kept apart from the real record",
    hitRateLabel: "Hit rate",
    hitRateSentence: (held: number, total: number) =>
      `${String(held)}/${String(total)} claims held`,
    hitRateEmpty: "No scored claims yet",
    calibrationTitle: "Calibration",
    meanBrierLabel: "Mean Brier score",
    calibrationBucketHeader: "Stated confidence",
    calibrationHitRateHeader: "Realized hit rate",
    calibrationCountHeader: "Decisions",
    calibrationEmpty: "No scored claims yet",
    pnlOverTimeTitle: "Normalized P&L over time",
    pnlOverTimeEmpty: "No scored decisions yet",
    aiCalibrationTitle: "AI calibration",
    aiCalibrationEmpty: "No scored AI outlooks yet",
    aiHitRateSentence: (held: number, total: number) =>
      `${String(held)}/${String(total)} outlooks confirmed`,
    aiLikelihoodHeader: "Stated likelihood",
    aiNominalHeader: "Nominal probability",
    aiCountHeader: "Analyses",
  },
  research: {
    hint: (sessions: number) =>
      `Re-checks what the radar found over its last ${String(sessions)} sessions against the latest close and your risk limits. With your Anthropic key, Fetha also gives a verdict on each idea and the research is saved.`,
    pending: "Researching… this takes up to a minute and a half.",
    again: "Research again",
    overviewTitle: "Fetha's overview",
    groups: { enter: "Worth it", wait: "With reservations", do_not_enter: "Discarded" },
    discarded: (count: number) =>
      `${String(count)} ${count === 1 ? "idea discarded" : "ideas discarded"}, see why`,
    headline: {
      enter: (structure: string, ticker: string) => `I would enter: ${structure} on ${ticker}.`,
      wait: (structure: string, ticker: string) => `I would wait: ${structure} on ${ticker}.`,
      do_not_enter: (structure: string, ticker: string) =>
        `I would not enter: ${structure} on ${ticker}.`,
    },
    noneWorthIt: (ideas: number, sessions: number) =>
      `I looked at ${String(ideas)} ${ideas === 1 ? "idea" : "ideas"} from ${String(sessions)} ${sessions === 1 ? "session" : "sessions"} and none is worth it today.`,
    researchedAt: (date: string, time: string, model: string) =>
      `Research of ${date} at ${time} · ${model}`,
    unsent: (count: number) =>
      `${String(count)} ${count === 1 ? "idea was" : "ideas were"} not sent to Fetha`,
    unsentTitle: "Not sent to Fetha",
    aiAlertsLabel: "Fetha's alerts",
    aiAlerts: {
      negative_news: "Negative news",
      recent_filing: "Recent filing",
      rule_no_longer_holds: "The rule no longer holds",
      limit_breach: "Breaks one of your limits",
      near_expiry: "Close to expiry",
      low_liquidity: "Low liquidity",
      weak_track_record: "Weak track record",
      iv_regime_mismatch: "Volatility does not fit the recipe",
      trend_against: "Trend against it",
    },
    citedToggle: "Facts behind this opinion",
    archived: (session: string) =>
      `Archived since the close of ${session}: the radar read a newer close.`,
    notices: {
      noKeyBefore: "For Fetha to give an opinion on the ideas, save your Anthropic key in ",
      noKeyLink: "Settings › AI",
      keyUnreadableBefore:
        "I could not read your Anthropic key, so I show only the numbers. Save it again in ",
      cap: (cap: number) =>
        `You have used all ${String(cap)} analyses of this month, so I show only the numbers.`,
      rate_limited:
        "Too many requests in a short time, so I show only the numbers. Try again in a minute.",
      failed: "I could not get Fetha's opinion right now; I show only the numbers.",
    },
    calibration: {
      title: "Fetha's researches",
      subtitle:
        "How the verdicts of the researches you asked for aged at each idea's expiry, as if you had entered each lot at the close of the research: how many of those entries would have worked, and the average result of one lot after B3 costs. For a discarded idea, a high number means the discard was wrong. Every idea counts, the discarded ones too; asking again at the same close counts only the latest research. Only yours.",
      empty: "No idea from your researches has reached its expiry yet.",
      columns: {
        verdict: "Verdict",
        scored: "Scored",
        held: "Would have worked",
        pnl: "Average result per lot",
      },
      noData: (count: number) => `${String(count)} no data`,
      held: (held: number, claimed: number) => `${String(held)} of ${String(claimed)}`,
      discardedSentence: (count: number, amount: string, sign: "gain" | "loss" | "flat") => {
        const verb = sign === "gain" ? "made" : "lost";
        if (sign === "flat") {
          return count === 1
            ? "The idea Fetha discarded would have broken even."
            : `The ${String(count)} ideas Fetha discarded would have broken even.`;
        }
        return count === 1
          ? `The idea Fetha discarded would have ${verb} ${amount} per lot.`
          : `The ${String(count)} ideas Fetha discarded would have ${verb} ${amount} per lot on average.`;
      },
    },
  },
  forexResearch: {
    trigger: "Ask Fetha's opinion",
    pending: "Asking Fetha's opinion… this takes up to a minute and a half.",
    overviewTitle: "Fetha's overview",
    groups: { enter: "I would enter", wait: "I would wait", do_not_enter: "I would not enter" },
    verdict: {
      enter: "I would enter",
      wait: "I would wait",
      do_not_enter: "I would not enter",
    },
    alertsLabel: "Fetha's alerts",
    alerts: {
      against_reading_trend: "Against the pair's reading",
      weak_evidence: "Weak evidence",
      few_backtest_operations: "Few backtest operations",
      high_leverage: "High leverage",
      swap_cost: "Swap cost",
      correlated_ideas: "Correlated ideas",
      wide_stop: "Wide stop",
      stale_conversion: "Stale conversion",
    },
    notices: {
      noKeyBefore: "For Fetha to give an opinion on the ideas, save your Anthropic key in ",
      noKeyLink: "Settings › AI",
      keyUnreadableBefore:
        "I could not read your Anthropic key, so I could not ask for an opinion. Save it again in Settings › AI.",
      capReached: (cap: number) => `You have used all ${String(cap)} analyses of this month.`,
      rateLimited: "Too many requests in a short time. Try again in a minute.",
      rejected:
        "The reply did not pass Fetha's checks and was discarded. It still counted toward the monthly limit.",
      failed: "I could not get Fetha's opinion right now.",
      nothingToJudge: "There is nothing new for Fetha to judge.",
    },
  },
  analysis: {
    dialog: {
      trigger: "Analysis",
      title: "AI analysis",
    },
    panel: {
      thesis: "Thesis",
      counterThesis: "Counter-thesis",
      keyRisks: "Key risks",
      maxLoss: "Max loss",
      breakEvens: "Break-evens",
      invalidation: "Invalidation conditions",
      confidence: "Confidence",
      inputsCited: "Inputs cited",
      metadata: (requestedAt: string, promptVersion: string, model: string) =>
        `Requested ${requestedAt} · prompt ${promptVersion} · ${model}`,
      verdict: "Verdict",
      disclaimer:
        "This is a model's reading of the engine's computed numbers. It can be wrong; the decision and the order at your broker are yours.",
    },
    verdict: {
      enter: "Enter",
      wait: "Wait",
      do_not_enter: "Do not enter",
    },
    confidenceLevel: {
      low: "Low",
      medium: "Medium",
      high: "High",
    },
    likelihood: {
      somewhat_likely: "More likely than not",
      likely: "Likely",
      very_likely: "Very likely",
    },
    horizon: {
      one_week: "in one week",
      one_month: "in one month",
      three_months: "in three months",
      expiry: "at expiry",
    },
    outlook: (instrument: string, direction: "above" | "below", level: string, horizon: string) =>
      `${instrument} closes ${direction} ${level} ${horizon}`,
    request: {
      trigger: "Request analysis",
      triggerAgain: "Request new analysis",
      pending: "Analyzing…",
      usage: (used: number, cap: number) => `${String(used)} of ${String(cap)} analyses this month`,
      ownKeyRequired: "Analyses need a working Anthropic key, saved in",
      ownKeyRequiredLink: "Settings",
    },
    report: {
      title: "Analysis",
      empty: "Request an analysis to see this strategy's thesis, counter-thesis and risks.",
    },
    errors: {
      invalid: "Some fields are invalid.",
      not_found: "This signal, operation, backtest run or suggestion no longer exists.",
      not_ready: "There is not enough data to analyze this yet.",
      backdated_study:
        "A backdated simulation is a study: its outcome is already known, so it is not analyzed.",
      unavailable: "AI analysis is not available in this environment.",
      own_key_missing: "The analysis needs your Anthropic key. Save it in Settings.",
      own_key_unreadable: "Your Anthropic API key could not be read. Save it again in Settings.",
      rate_limited: "Too many requests recently. Try again in a moment.",
      rejected:
        "The reply did not pass Fetha's checks and was discarded. It still counted toward the monthly limit.",
      failed: "The AI didn't answer. Try again — this attempt did not count toward the limit.",
      cap_reached: (cap: number) => `This month's limit of ${String(cap)} analyses is used up.`,
    },
  },
} as const;

const ptBR = {
  kind: {
    enter: "Entrar",
    do_not_enter: "Não entrar",
    hold: "Manter",
    adjust: "Ajustar",
    exit: "Sair",
  },
  claim: {
    label: "Tese verificável",
    none: "Nenhuma (pontuada só pelo resultado)",
    close_above: "Fecha acima de um nível",
    close_below: "Fecha abaixo de um nível",
    operation_pnl_positive: "Resultado da operação é positivo",
    instrument: "Ativo",
    level: "Nível",
  },
  form: {
    trigger: "Registrar decisão",
    title: "Registrar decisão",
    rationale: "Justificativa",
    rationalePlaceholder: "Por que essa decisão, com suas próprias palavras",
    confidence: "Confiança (%)",
    horizon: "Horizonte",
    submit: "Salvar decisão",
    cancel: "Cancelar",
    invalidLevel: "Informe um nível válido e positivo",
    invalidConfidence: "Informe uma confiança entre 0 e 100",
    invalidInstrument: "Informe um código válido (4 a 12 letras ou números)",
    invalidHorizon: "O horizonte não pode ser anterior a hoje",
  },
  errors: {
    invalid: "Alguns campos estão inválidos. Revise os valores antes de salvar.",
    not_found: "Esse sinal ou operação não existe mais ou já não está aberta.",
    not_allowed: "Esse tipo de decisão não é permitido aqui.",
    duplicate: "Esse sinal já tem uma decisão registrada.",
    archived: "Essa sugestão foi arquivada e não recebe mais decisões.",
    horizon_in_past: "O horizonte não pode ser anterior a hoje.",
    horizon_session_closed: "O pregão de hoje já fechou. Escolha outra data.",
    backdated_study:
      "Uma simulação retroativa é só um estudo: o resultado já é conhecido, por isso não recebe decisões.",
    rate_limited: "Muitas decisões registradas em pouco tempo. Tente novamente em instantes.",
    unavailable: "Não foi possível salvar agora. Tente novamente em instantes.",
  },
  answered: "Decisão registrada",
  journal: {
    overline: "Diário",
    title: "Diário",
    score: {
      pending: "sem pontuação ainda",
      pnlLabel: "Resultado",
      normalizedPnlLabel: "Resultado normalizado",
      thesisHeld: "Tese confirmada",
      thesisNotHeld: "Tese não confirmada",
      thesisNone: "Sem tese verificável",
      brierLabel: "Escore de Brier",
      counterfactualLabel: "Se tivesse entrado",
      unscorable: "Não pontuável",
      unscorableReasons: {
        "build_failed:missing_entry_price": "sem preço de entrada registrado",
        "build_failed:missing_strategy_version": "a versão da estratégia não existe mais",
        "build_failed:unknown_structure": "a estrutura não está mais no catálogo",
        "build_failed:unresolvable_horizon_session":
          "a data do horizonte não está no calendário de pregões",
        "build_failed:unknown_decision_kind": "tipo de decisão desconhecido",
        "build_failed:mismatched_expiry": "as pernas não compartilham um único vencimento",
        "build_failed:invalid_inputs": "não foi possível reler a decisão registrada",
        "build_failed:operation_not_found": "a operação da carteira não existe mais",
        "build_failed:no_position_at_decision":
          "a operação não tinha posição quando a decisão foi tomada",
        "build_failed:unknown_series": "uma série de opção não está nos dados de referência",
        "build_failed:unresolvable_fill_session":
          "a data de uma execução não está no calendário de pregões",
        "build_failed:corporate_action_normalization_skipped":
          "não foi possível aplicar um evento societário às execuções desta operação",
        "engine_error:invalid_input": "entrada inválida",
        "engine_error:missing_instrument": "dados do instrumento ausentes",
        "engine_error:unsupported": "não suportado pelo motor",
        "engine_error:no_series_matches": "nenhuma série de opção correspondente",
        "engine_error:degenerate_strikes": "strikes de opção degenerados",
        "engine_error:unsizeable": "não foi possível dimensionar a operação",
        "engine_error:checkpoint_mismatch": "checkpoint incompatível",
        insufficient_data: "os dados de mercado nunca chegaram",
      } as Record<string, string>,
      unscorableReasonGeneric: "não foi possível pontuar",
    },
    originSignal: (strategyName: string, ticker: string) => `${strategyName} · ${ticker}`,
    originOperation: (structureName: string, underlying: string) =>
      `${structureName} · ${underlying}`,
    originHeldOperation: (underlying: string) => `Operação em carteira · ${underlying}`,
    originPaperOperation: (underlying: string) => `Operação simulada · ${underlying}`,
    originSuggestion: (structureName: string, underlying: string) =>
      `Sugestão do Fetha · ${structureName} · ${underlying}`,
    originResearchIdea: (structureName: string, underlying: string) =>
      `Pesquisa do Fetha · ${structureName} · ${underlying}`,
    confidenceLabel: "Confiança",
    horizonLabel: "Horizonte",
    claimLabel: "Tese",
    claimNone: "Sem tese verificável; pontuada só pelo resultado",
    claimCloseAbove: (instrument: string, level: string) => `${instrument} fecha acima de ${level}`,
    claimCloseBelow: (instrument: string, level: string) =>
      `${instrument} fecha abaixo de ${level}`,
    claimOperationPnlPositive: "Resultado da operação é positivo",
    points: (value: string) => `${value} pontos`,
    analysis: {
      badge: "Análise de IA",
      informedLabel: "Análises antes desta decisão",
      originSignal: (ticker: string) => `Sinal · ${ticker}`,
      originBacktest: (from: string, to: string) => `Backtest · ${from} a ${to}`,
      outlookLabel: "Previsão",
      outlookNone: "Sem previsão verificável",
      outlookUndated: "A previsão não coube no calendário de pregões",
      likelihoodLabel: "Probabilidade",
      outlookHeld: "Previsão confirmada",
      outlookNotHeld: "Previsão não confirmada",
      originSuggestion: (structure: string, underlying: string) =>
        `Sugestão · ${structure} · ${underlying}`,
      originResearch: "Pesquisa do Fetha",
      originForexResearch: "Opinião do Fetha sobre forex",
      verdictLabel: "Veredito",
    },
  },
  trackRecord: {
    title: "Histórico de acertos",
    waitingForFirst:
      "Seus acertos e a calibração aparecem aqui quando a primeira decisão chegar ao horizonte.",
    stillWaiting: (panels: string) => `Ainda sem pontuação: ${panels}.`,
    paperTitle: "Carteiras simuladas",
    paperSubtitle: "Decisões sobre operações simuladas, à parte do histórico real",
    hitRateLabel: "Taxa de acerto",
    hitRateSentence: (held: number, total: number) =>
      `${String(held)} de ${String(total)} teses confirmadas`,
    hitRateEmpty: "Nenhuma tese pontuada ainda",
    calibrationTitle: "Calibração",
    meanBrierLabel: "Escore de Brier médio",
    calibrationBucketHeader: "Confiança declarada",
    calibrationHitRateHeader: "Taxa de acerto real",
    calibrationCountHeader: "Decisões",
    calibrationEmpty: "Nenhuma tese pontuada ainda",
    pnlOverTimeTitle: "Resultado normalizado ao longo do tempo",
    pnlOverTimeEmpty: "Nenhuma decisão pontuada ainda",
    aiCalibrationTitle: "Calibração da IA",
    aiCalibrationEmpty: "Nenhuma previsão da IA pontuada ainda",
    aiHitRateSentence: (held: number, total: number) =>
      `${String(held)} de ${String(total)} previsões confirmadas`,
    aiLikelihoodHeader: "Probabilidade declarada",
    aiNominalHeader: "Equivale a",
    aiCountHeader: "Análises",
  },
  research: {
    hint: (sessions: number) =>
      `Confere o que o radar encontrou nos últimos ${String(sessions)} pregões com o fechamento mais recente e com os seus limites de risco. Com a sua chave da Anthropic, o Fetha também dá um veredito sobre cada ideia, e a pesquisa fica salva.`,
    pending: "Pesquisando… isso leva até um minuto e meio.",
    again: "Pesquisar de novo",
    overviewTitle: "Visão geral do Fetha",
    groups: { enter: "Vale a pena", wait: "Com ressalva", do_not_enter: "Descartadas" },
    discarded: (count: number) =>
      `${String(count)} ${count === 1 ? "ideia descartada" : "ideias descartadas"}, ver por quê`,
    headline: {
      enter: (structure: string, ticker: string) => `Eu entraria: ${structure} em ${ticker}.`,
      wait: (structure: string, ticker: string) => `Eu esperaria: ${structure} em ${ticker}.`,
      do_not_enter: (structure: string, ticker: string) =>
        `Eu não entraria: ${structure} em ${ticker}.`,
    },
    noneWorthIt: (ideas: number, sessions: number) =>
      `Olhei ${String(ideas)} ${ideas === 1 ? "ideia" : "ideias"} de ${String(sessions)} ${sessions === 1 ? "pregão" : "pregões"} e nenhuma vale a pena hoje.`,
    researchedAt: (date: string, time: string, model: string) =>
      `Pesquisa de ${date} às ${time} · ${model}`,
    unsent: (count: number) =>
      `${String(count)} ${count === 1 ? "ideia não foi enviada" : "ideias não foram enviadas"} ao Fetha`,
    unsentTitle: "Não enviadas ao Fetha",
    aiAlertsLabel: "Alertas do Fetha",
    aiAlerts: {
      negative_news: "Notícias negativas",
      recent_filing: "Comunicado recente",
      rule_no_longer_holds: "A regra deixou de valer",
      limit_breach: "Estoura um dos seus limites",
      near_expiry: "Perto do vencimento",
      low_liquidity: "Pouca liquidez",
      weak_track_record: "Histórico fraco",
      iv_regime_mismatch: "Volatilidade não combina com a receita",
      trend_against: "Tendência contrária",
    },
    citedToggle: "Fatos por trás desta opinião",
    archived: (session: string) =>
      `Arquivada desde o fechamento de ${session}: o radar leu um fechamento mais novo.`,
    notices: {
      noKeyBefore: "Para o Fetha opinar sobre as ideias, cadastre a sua chave da Anthropic em ",
      noKeyLink: "Configurações › IA",
      keyUnreadableBefore:
        "Não consegui ler a sua chave da Anthropic, então mostro só os números. Cadastre-a de novo em ",
      cap: (cap: number) =>
        `Você já usou as ${String(cap)} análises deste mês, então mostro só os números.`,
      rate_limited:
        "Muitos pedidos em pouco tempo, então mostro só os números. Tente de novo daqui a um minuto.",
      failed: "Não consegui a opinião do Fetha agora; mostro só os números.",
    },
    calibration: {
      title: "Pesquisas do Fetha",
      subtitle:
        "Como os vereditos das pesquisas que você pediu se saíram no vencimento de cada ideia, como se você tivesse aberto cada lote no fechamento da pesquisa: em quantas a entrada teria dado certo e o resultado médio de um lote, já com os custos da B3. Numa ideia descartada, número alto quer dizer que descartar foi um erro. Todas as ideias entram, as descartadas também; se você pesquisou de novo no mesmo fechamento, vale só a pesquisa mais recente. Só as suas.",
      empty: "Nenhuma ideia das suas pesquisas chegou ao vencimento ainda.",
      columns: {
        verdict: "Veredito",
        scored: "Avaliadas",
        held: "Teria dado certo",
        pnl: "Resultado médio por lote",
      },
      noData: (count: number) => `${String(count)} sem dados`,
      held: (held: number, claimed: number) => `${String(held)} de ${String(claimed)}`,
      discardedSentence: (count: number, amount: string, sign: "gain" | "loss" | "flat") => {
        const verb = sign === "gain" ? "rendido" : "perdido";
        if (sign === "flat") {
          return count === 1
            ? "A ideia que o Fetha descartou teria ficado no zero a zero."
            : `As ${String(count)} ideias que o Fetha descartou teriam ficado no zero a zero, em média.`;
        }
        return count === 1
          ? `A ideia que o Fetha descartou teria ${verb} ${amount} por lote.`
          : `As ${String(count)} ideias que o Fetha descartou teriam ${verb}, em média, ${amount} por lote.`;
      },
    },
  },
  forexResearch: {
    trigger: "Pedir a opinião do Fetha",
    pending: "Pedindo a opinião do Fetha… isso leva até um minuto e meio.",
    overviewTitle: "Visão geral do Fetha",
    groups: { enter: "Eu entraria", wait: "Eu esperaria", do_not_enter: "Eu não entraria" },
    verdict: {
      enter: "Eu entraria",
      wait: "Eu esperaria",
      do_not_enter: "Eu não entraria",
    },
    alertsLabel: "Alertas do Fetha",
    alerts: {
      against_reading_trend: "Contra a leitura do par",
      weak_evidence: "Evidência fraca",
      few_backtest_operations: "Poucas operações no backtest",
      high_leverage: "Alavancagem alta",
      swap_cost: "Custo de swap",
      correlated_ideas: "Ideias correlacionadas",
      wide_stop: "Stop largo",
      stale_conversion: "Conversão desatualizada",
    },
    notices: {
      noKeyBefore: "Para o Fetha opinar sobre as ideias, cadastre a sua chave da Anthropic em ",
      noKeyLink: "Configurações › IA",
      keyUnreadableBefore:
        "Não consegui ler a sua chave da Anthropic, então não pude pedir uma opinião. Cadastre-a de novo em Configurações › IA.",
      capReached: (cap: number) => `Você já usou as ${String(cap)} análises deste mês.`,
      rateLimited: "Muitos pedidos em pouco tempo. Tente de novo daqui a um minuto.",
      rejected:
        "A resposta não passou nas verificações do Fetha e foi descartada. Ainda assim, contou no limite mensal.",
      failed: "Não consegui a opinião do Fetha agora.",
      nothingToJudge: "Não há nada novo para o Fetha opinar.",
    },
  },
  analysis: {
    dialog: {
      trigger: "Análise",
      title: "Análise de IA",
    },
    panel: {
      thesis: "Tese",
      counterThesis: "Contratese",
      keyRisks: "Principais riscos",
      maxLoss: "Perda máxima",
      breakEvens: "Pontos de equilíbrio",
      invalidation: "Condições de invalidação",
      confidence: "Confiança",
      inputsCited: "Dados citados",
      metadata: (requestedAt: string, promptVersion: string, model: string) =>
        `Pedida em ${requestedAt} · prompt ${promptVersion} · ${model}`,
      verdict: "Veredito",
      disclaimer:
        "Esta é a leitura de um modelo sobre os números já calculados pelo motor. Pode errar; a decisão e a ordem na corretora são suas.",
    },
    verdict: {
      enter: "Entrar",
      wait: "Esperar",
      do_not_enter: "Não entrar",
    },
    confidenceLevel: {
      low: "Baixa",
      medium: "Média",
      high: "Alta",
    },
    likelihood: {
      somewhat_likely: "Mais provável que não",
      likely: "Provável",
      very_likely: "Muito provável",
    },
    horizon: {
      one_week: "em uma semana",
      one_month: "em um mês",
      three_months: "em três meses",
      expiry: "no vencimento",
    },
    outlook: (instrument: string, direction: "above" | "below", level: string, horizon: string) =>
      `${instrument} fecha ${direction === "above" ? "acima de" : "abaixo de"} ${level} ${horizon}`,
    request: {
      trigger: "Pedir análise",
      triggerAgain: "Pedir nova análise",
      pending: "Analisando…",
      usage: (used: number, cap: number) => `${String(used)} de ${String(cap)} análises este mês`,
      ownKeyRequired: "As análises precisam de uma chave da Anthropic válida, salva em",
      ownKeyRequiredLink: "Configurações",
    },
    report: {
      title: "Análise",
      empty: "Peça uma análise para ver tese, contratese e riscos desta estratégia.",
    },
    errors: {
      invalid: "Alguns campos estão inválidos.",
      not_found: "Esse sinal, operação, backtest ou sugestão não existe mais.",
      not_ready: "Ainda não há dados suficientes para analisar isso.",
      backdated_study:
        "Uma simulação retroativa é só um estudo: o resultado já é conhecido, por isso não passa por análise.",
      unavailable: "A análise de IA não está disponível neste ambiente.",
      own_key_missing: "A análise precisa da sua chave da Anthropic. Salve-a em Configurações.",
      own_key_unreadable:
        "Não foi possível ler sua chave de API da Anthropic. Salve-a novamente em Configurações.",
      rate_limited: "Muitos pedidos em pouco tempo. Tente novamente em instantes.",
      rejected:
        "A resposta não passou nas verificações do Fetha e foi descartada. Ainda assim, contou no limite mensal.",
      failed: "A IA não respondeu. Tente novamente — essa tentativa não contou no limite.",
      cap_reached: (cap: number) => `Você já usou as ${String(cap)} análises deste mês.`,
    },
  },
};

export const decisionsStrings = { en, ptBR } as const;
export const t = decisionsStrings.ptBR;
