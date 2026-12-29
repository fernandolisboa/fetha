const en = {
  panel: {
    title: "Sentiment",
    subtitle: "Experimental. Updated every night for the assets on a watchlist.",
    notWatched:
      "Sentiment is gathered every night for the assets on a watchlist. Add this asset to yours to follow it.",
  },
  filings: {
    title: "CVM filings, last 90 days",
    explainer:
      "An AI (Claude Haiku) reads each material fact, notice and meeting document and labels its subject and what it means for shareholders. It writes no numbers and can be wrong: open the document before acting on it.",
    off: "AI labels are off for now; the filings themselves are listed under Recent events.",
    notACompany:
      "This code isn't a listed company (ETFs, real-estate funds and BDRs don't file with the CVM), so there are no filings to read.",
    none: "No filing labelled in the last 90 days.",
    waiting: (count: number) =>
      count === 1
        ? "1 filing is waiting to be read tonight."
        : `${String(count)} filings are waiting to be read tonight.`,
    unlabelled: (count: number) =>
      count === 1
        ? "1 filing couldn't be labelled (unreadable file or discarded answer) and isn't counted above."
        : `${String(count)} filings couldn't be labelled (unreadable file or discarded answer) and aren't counted above.`,
    count: {
      positive: (count: number): string => (count === 1 ? "positive filing" : "positive filings"),
      neutral: (count: number): string => (count === 1 ? "neutral filing" : "neutral filings"),
      negative: (count: number): string => (count === 1 ? "negative filing" : "negative filings"),
    },
    countsLabel: "Filings by tone",
    tone: { positive: "positive", neutral: "neutral", negative: "negative" },
    topic: {
      results: "Results",
      dividends: "Dividends",
      guidance: "Guidance",
      m_and_a: "M&A",
      debt: "Debt",
      litigation: "Litigation",
      management: "Management",
      buyback: "Buyback",
      offering: "Offering",
      other: "Other",
    },
    openDocument: (topic: string) => `Open the ${topic} filing on the CVM site`,
  },
  provider: {
    title: "News with sentiment",
    attribution: "Source: Marketaux. Score from −1 to 1 computed by Marketaux for this ticker.",
    neverAsked:
      "We haven't searched for news on this asset yet. The search runs every night for the assets on a watchlist.",
    noArticle: (date: string) => `We searched on ${date} and found no recent news on this asset.`,
    collected: (date: string) => `Last collection on ${date}.`,
    failed: (date: string) => `The last search, on ${date}, failed; we'll try again next night.`,
    earlier: {
      withArticles: (date: string) => `What you see is from the ${date} collection.`,
      withoutArticles: (date: string) => `The ${date} collection found no recent news.`,
      undated: "What you see is from before the failure.",
      none: "There has been no successful collection yet.",
    },
    sentiment: { positive: "positive", neutral: "neutral", negative: "negative" },
    openArticle: (title: string) => `${title} (opens the article on the source's site)`,
  },
};

const ptBR = {
  panel: {
    title: "Sentimento",
    subtitle: "Experimental. Atualizado toda noite para os ativos que estão em alguma watchlist.",
    notWatched:
      "O sentimento é coletado toda noite para os ativos que estão em alguma watchlist. Adicione este ativo à sua para acompanhar.",
  },
  filings: {
    title: "Documentos da CVM, últimos 90 dias",
    explainer:
      "Uma IA (Claude Haiku) lê cada fato relevante, comunicado e documento de assembleia e indica o assunto e o que ele significa para o acionista. Ela não escreve números e pode errar: abra o documento antes de agir.",
    off: "Os rótulos de IA estão desligados por enquanto; os documentos em si aparecem em Eventos recentes.",
    notACompany:
      "Este código não é de uma companhia aberta (ETFs, fundos imobiliários e BDRs não entregam documentos à CVM), então não há documentos para ler.",
    none: "Nenhum documento rotulado nos últimos 90 dias.",
    waiting: (count: number) =>
      count === 1
        ? "1 documento aguarda leitura na próxima atualização noturna."
        : `${String(count)} documentos aguardam leitura na próxima atualização noturna.`,
    unlabelled: (count: number) =>
      count === 1
        ? "1 documento não pôde ser rotulado (arquivo ilegível ou resposta descartada) e não entra na contagem acima."
        : `${String(count)} documentos não puderam ser rotulados (arquivo ilegível ou resposta descartada) e não entram na contagem acima.`,
    count: {
      positive: (count: number): string => (count === 1 ? "positivo" : "positivos"),
      neutral: (count: number): string => (count === 1 ? "neutro" : "neutros"),
      negative: (count: number): string => (count === 1 ? "negativo" : "negativos"),
    },
    countsLabel: "Documentos por tom",
    tone: { positive: "positivo", neutral: "neutro", negative: "negativo" },
    topic: {
      results: "Resultados",
      dividends: "Proventos",
      guidance: "Projeções",
      m_and_a: "Fusões e aquisições",
      debt: "Dívida",
      litigation: "Processos",
      management: "Gestão",
      buyback: "Recompra",
      offering: "Oferta de ações",
      other: "Outros",
    },
    openDocument: (topic: string) => `Abrir o documento de ${topic} no site da CVM`,
  },
  provider: {
    title: "Notícias com sentimento",
    attribution: "Fonte: Marketaux. Nota de −1 a 1 calculada pela Marketaux para este código.",
    neverAsked:
      "Ainda não buscamos notícias deste ativo. A busca roda toda noite para os ativos que estão em alguma watchlist.",
    noArticle: (date: string) => `Buscamos em ${date} e não havia notícia recente deste ativo.`,
    collected: (date: string) => `Última coleta em ${date}.`,
    failed: (date: string) =>
      `A última busca, em ${date}, falhou; tentamos de novo na próxima noite.`,
    earlier: {
      withArticles: (date: string) => `O que aparece aqui é da coleta de ${date}.`,
      withoutArticles: (date: string) => `Na coleta de ${date}, não havia notícia recente.`,
      undated: "O que aparece aqui é de antes da falha.",
      none: "Ainda não houve nenhuma coleta que desse certo.",
    },
    sentiment: { positive: "positiva", neutral: "neutra", negative: "negativa" },
    openArticle: (title: string) => `${title} (abre a notícia no site de origem)`,
  },
} satisfies typeof en;

export const sentimentStrings = { en, ptBR } as const;

export const t = sentimentStrings.ptBR;
