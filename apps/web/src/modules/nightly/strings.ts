const countFormatterEn = new Intl.NumberFormat("en-US");
const countFormatterPtBR = new Intl.NumberFormat("pt-BR");

const en = {
  panel: {
    title: "Manual ingestion trigger",
    subtitle: "Owner-only: runs the same nightly job Vercel Cron runs, on demand.",
    sessionLabel: "Session (optional)",
    sessionPlaceholder: "Leave empty for the latest open session",
    submit: "Run ingestion now",
    running: "Running…",
    runningHint: "This can take about 5 minutes. The result shows up here when it ends.",
    resultTitle: "Last run",
    ok: "Completed",
    failed: "Failed",
    forbidden: "You are not allowed to run this.",
    invalidInput: "That session date is not valid.",
    busy: "A run is already in progress; wait for it to finish.",
    unexpectedError: "Something went wrong; try again.",
    session: "Session",
    sources: "Sources",
    sourceOk: "ok",
    sourceSkipped: "skipped",
    sourcePending: "pending; the next run continues",
    sourceFailed: "failed",
    evaluationSkipped: "not run",
    signalsWritten: (count: number) => `${String(count)} signals written`,
    decisionsScored: (count: number) => `${String(count)} decisions scored`,
    analysesScored: (count: number) => `${String(count)} AI analyses scored`,
    radar: (read: number, universe: number, matches: number) =>
      `Radar: ${String(read)} of ${String(universe)} underlyings read, ${String(matches)} recipe entries`,
    radarSkipped: "Radar: not run",
    chartReadings: (read: number, pending: number, outcomes: string) =>
      `Chart readings: ${String(read)} read in this run, ${String(pending)} pending; track record ${outcomes}`,
    chartReadingsSkipped: "Chart readings: not run",
    chartOutcomesStored: "computed",
    chartOutcomesKept: "already computed",
    chartOutcomesPending: "left for the next run",
    chartOutcomesFailed: "failed",
    fundamentals: (computed: number, companies: number) =>
      `Fundamentals: ${String(computed)} of ${String(companies)} companies computed`,
    fundamentalsKept: "Fundamentals: not computed, last snapshot kept",
    fundamentalsSuperseded: "Fundamentals: the stored snapshot is from a newer close and was kept",
    fundamentalsSkipped: "Fundamentals: not run",
    relativeStrength: (ranked: number, compared: number) =>
      `Relative strength: ${String(ranked)} of ${String(compared)} stocks ranked`,
    relativeStrengthSuperseded:
      "Relative strength: the stored ranking is from a newer close and was kept",
    relativeStrengthNotComputed: "Relative strength: not computed, last ranking kept",
    relativeStrengthSkipped: "Relative strength: not run",
    evaluationErrors: (count: number) => `${countFormatterEn.format(count)} evaluation errors`,
    scoringErrors: (count: number) => `${countFormatterEn.format(count)} scoring errors`,
  },
};

const ptBR = {
  panel: {
    title: "Disparo manual da ingestão",
    subtitle: "Só o dono: roda o mesmo job noturno do Vercel Cron, sob demanda.",
    sessionLabel: "Sessão (opcional)",
    sessionPlaceholder: "Deixe em branco para a última sessão aberta",
    submit: "Rodar ingestão agora",
    running: "Rodando…",
    runningHint: "Pode levar cerca de 5 minutos. O resultado aparece aqui quando terminar.",
    resultTitle: "Última execução",
    ok: "Concluída",
    failed: "Falhou",
    forbidden: "Você não tem permissão para rodar isso.",
    invalidInput: "Essa data de sessão não é válida.",
    busy: "Já tem uma execução em andamento; aguarde ela terminar.",
    unexpectedError: "Algo deu errado; tente de novo.",
    session: "Sessão",
    sources: "Fontes",
    sourceOk: "ok",
    sourceSkipped: "pulada",
    sourcePending: "pendente; a próxima execução continua",
    sourceFailed: "falhou",
    evaluationSkipped: "não rodou",
    signalsWritten: (count: number) => `${String(count)} sinais gerados`,
    decisionsScored: (count: number) => `${String(count)} decisões pontuadas`,
    analysesScored: (count: number) => `${String(count)} análises de IA pontuadas`,
    radar: (read: number, universe: number, matches: number) =>
      `Radar: ${String(read)} de ${String(universe)} ativos lidos, ${String(matches)} entradas de receitas`,
    radarSkipped: "Radar: não rodou",
    chartReadings: (read: number, pending: number, outcomes: string) =>
      `Leituras de gráfico: ${String(read)} lidas nesta execução, ${String(pending)} pendentes; histórico ${outcomes}`,
    chartReadingsSkipped: "Leituras de gráfico: não rodou",
    chartOutcomesStored: "calculado",
    chartOutcomesKept: "já estava calculado",
    chartOutcomesPending: "fica para a próxima execução",
    chartOutcomesFailed: "com falha",
    fundamentals: (computed: number, companies: number) =>
      `Fundamentos: ${String(computed)} de ${String(companies)} empresas calculadas`,
    fundamentalsKept: "Fundamentos: não calculados, segue valendo o retrato anterior",
    fundamentalsSuperseded:
      "Fundamentos: o retrato guardado é de um fechamento mais recente e foi mantido",
    fundamentalsSkipped: "Fundamentos: não rodou",
    relativeStrength: (ranked: number, compared: number) =>
      `Força relativa: ${String(ranked)} de ${String(compared)} ações ordenadas`,
    relativeStrengthSuperseded:
      "Força relativa: o ranking guardado é de um fechamento mais recente e foi mantido",
    relativeStrengthNotComputed: "Força relativa: não calculada, segue valendo o ranking anterior",
    relativeStrengthSkipped: "Força relativa: não rodou",
    evaluationErrors: (count: number) => `${countFormatterPtBR.format(count)} erros na avaliação`,
    scoringErrors: (count: number) => `${countFormatterPtBR.format(count)} erros na pontuação`,
  },
} satisfies typeof en;

export const nightlyStrings = { en, ptBR } as const;

export const t = nightlyStrings.ptBR;
