const en = {
  overline: "Learn",
  headline: "Learn",
  learnStructureLink: (name: string) => `Learn: ${name}`,
  openForexModule: "Open the Forex module",
  viewBy: {
    label: "View by",
    jornada: "Journey",
    temas: "Topics",
    estruturas: "Structures",
    tecnicas: "Techniques",
  },
  continueCard: {
    title: "Continue",
    cta: "Continue",
    allDone: "You passed every lesson. Come back whenever a new one ships.",
    minutes: (minutes: number) => `${String(minutes)} min`,
  },
  levelProgress: (done: number, total: number) => `${String(done)} of ${String(total)}`,
  comingSoon: "Coming soon",
  lessonDone: "Done",
  lessonMinutes: (minutes: number) => `${String(minutes)} min`,
  lessonList: {
    title: "Lessons",
  },
  techniques: {
    intro: (computed: number, total: number) =>
      `Fetha computes ${String(computed)} of the ${String(total)} techniques on this list. The ones marked “Coming soon” are next.`,
    columns: {
      technique: "Technique",
      howItWorks: "How it works",
      inFetha: "In Fetha",
      evidence: "What it has shown",
    },
    markets: {
      stocks: "Stocks",
      options: "Options",
      "exchange-rates": "Dollar and euro",
      forex: "Forex",
    },
    notComputed: "Not computed",
    seeLesson: "See the lesson",
    seeLessonOf: (technique: string) => `See the lesson: ${technique}`,
    opensAnotherSite: (source: string) => `${source} (opens another site)`,
    note: {
      title: "How to read “What it has shown”",
      paragraphs: [
        "“No difference” means that, after the signal, the price went the expected way about as often as on an ordinary day, and chance explains the gap. The signal still helps you get your bearings, choose strikes and decide where to give up on the operation.",
        "The measurements on B3 and on PTAX are Fetha's own. The others come from the studies linked on each row.",
      ],
    },
  },
  quiz: {
    title: "Quiz",
    submit: "Submit answers",
    submitting: "Submitting…",
    retry: "Try again",
    nextLesson: "Next lesson",
    backToLessons: "Back to Learn",
    score: (correct: number, total: number) => `${String(correct)} of ${String(total)} correct`,
    passed: "Passed — this lesson is marked done.",
    failed: "Not quite 75% yet. Review the explanations and try again.",
    answerEvery: "Answer every question before submitting.",
    error: "Could not submit the quiz. Try again.",
    rateLimited: "Too many attempts in a row. Wait a few seconds and try again.",
    correct: "Correct",
    incorrect: "Incorrect",
  },
};

const ptBR = {
  overline: "Aprender",
  headline: "Aprender",
  learnStructureLink: (name: string) => `Aprender: ${name}`,
  openForexModule: "Abrir o módulo Forex",
  viewBy: {
    label: "Ver por",
    jornada: "Jornada",
    temas: "Temas",
    estruturas: "Estruturas",
    tecnicas: "Técnicas",
  },
  continueCard: {
    title: "Continuar",
    cta: "Continuar",
    allDone: "Você passou em todas as lições. Volte quando sair uma nova.",
    minutes: (minutes: number) => `${String(minutes)} min`,
  },
  levelProgress: (done: number, total: number) => `${String(done)} de ${String(total)}`,
  comingSoon: "Em breve",
  lessonDone: "Concluída",
  lessonMinutes: (minutes: number) => `${String(minutes)} min`,
  lessonList: {
    title: "Lições",
  },
  techniques: {
    intro: (computed: number, total: number) =>
      `O Fetha calcula ${String(computed)} das ${String(total)} técnicas desta lista. As marcadas com “Em breve” são as próximas.`,
    columns: {
      technique: "Técnica",
      howItWorks: "Como funciona",
      inFetha: "No Fetha",
      evidence: "O que já se mostrou",
    },
    markets: {
      stocks: "Ações",
      options: "Opções",
      "exchange-rates": "Dólar e euro",
      forex: "Forex",
    },
    notComputed: "Não calcula",
    seeLesson: "Ver a lição",
    seeLessonOf: (technique: string) => `Ver a lição: ${technique}`,
    opensAnotherSite: (source: string) => `${source} (abre outro site)`,
    note: {
      title: "Como ler “O que já se mostrou”",
      paragraphs: [
        "“Sem diferença” quer dizer que, depois do sinal, o preço foi para o lado esperado quase tantas vezes quanto em um dia comum, e o acaso explica a diferença. O sinal ainda serve para se situar, escolher strikes e definir onde desistir da operação.",
        "As medições na B3 e na PTAX são do próprio Fetha. As outras vêm dos estudos ligados em cada linha.",
      ],
    },
  },
  quiz: {
    title: "Quiz",
    submit: "Enviar respostas",
    submitting: "Enviando…",
    retry: "Tentar de novo",
    nextLesson: "Próxima lição",
    backToLessons: "Voltar para Aprender",
    score: (correct: number, total: number) => `${String(correct)} de ${String(total)} corretas`,
    passed: "Aprovado — esta lição está marcada como concluída.",
    failed: "Ainda não chegou a 75%. Revise as explicações e tente de novo.",
    answerEvery: "Responda todas as perguntas antes de enviar.",
    error: "Não foi possível enviar o quiz. Tente novamente.",
    rateLimited: "Muitas tentativas seguidas. Espere alguns segundos e tente de novo.",
    correct: "Correta",
    incorrect: "Incorreta",
  },
} satisfies typeof en;

export const learningStrings = { en, ptBR } as const;

export const t = learningStrings.ptBR;
