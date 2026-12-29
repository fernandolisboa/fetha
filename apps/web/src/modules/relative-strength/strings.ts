import type { RelativeStrengthExclusion, RelativeStrengthGroup } from "@fetha/engine";

export type Movement = "rose" | "fell" | "unchanged";

function enOrdinal(value: number): string {
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][value % 10] ?? "th");
  return `${String(value)}${suffix}`;
}

const en = {
  title: "Relative strength",
  tab: {
    session: (date: string, count: number) => `Close of ${date} · ${String(count)} stocks compared`,
    lead: "B3's most traded stocks, one per company, ordered by how much the price rose over the last 12 months, leaving out the most recent one.",
    groups: {
      strongest: "Strongest",
      middle: "In the middle",
      weakest: "Weakest",
    } satisfies Record<RelativeStrengthGroup, string>,
    columns: { position: "#", ticker: "Ticker", return: "12 months, less the latest" },
    excludedTitle: (count: number) => `Outside the order (${String(count)})`,
    howTitle: "How it is calculated",
  },
  subtitle: (date: string) => `At the close of ${date}`,
  noRankingTitle: "No ranking yet",
  noRanking: "The ranking appears after the next nightly update.",
  notEnoughHistoryTitle: "Not enough history yet",
  notEnoughHistory: "Fetha does not yet hold 12 months of prices to compare the stocks.",
  moved: (subject: string, movement: Movement, percent: string, from: string, to: string) =>
    movement === "unchanged"
      ? `${subject} ended at the same price between ${from} and ${to}.`
      : `${subject} ${movement} ${percent} between ${from} and ${to}.`,
  place: (rank: number, count: number, group: RelativeStrengthGroup) =>
    `It ranks ${enOrdinal(rank)} of ${String(count)} stocks, ${
      {
        strongest: "in the strongest third",
        middle: "in the middle third",
        weakest: "in the weakest third",
      }[group]
    }.`,
  median: (movement: Movement, percent: string) =>
    movement === "unchanged"
      ? "The stock in the middle of the list ended at the same price over the same period."
      : `The stock in the middle of the list ${movement} ${percent} over the same period.`,
  latestMonthLeftOut: "The latest month is left out on purpose: that is how the technique is used.",
  sibling: (compared: string) => `Fetha compares one stock per company. Here it is ${compared}.`,
  notCompared: (ticker: string, companies: number) =>
    `Fetha compares B3's ${String(companies)} most traded companies, one stock each. ${ticker} is not among them.`,
  excluded: (ticker: string, reason: string) => `${ticker} is outside the order: ${reason}.`,
  reasons: {
    no_recent_price: "no recent trading",
    short_history: "less than 12 months of prices",
    thin_trading: "too few sessions with a trade",
    price_jump: "an unexplained price jump, probably a split or reverse split not yet reported",
  } satisfies Record<RelativeStrengthExclusion, string>,
  record: {
    title: "What this has shown so far",
    groups: (from: number, to: number, strongest: string, weakest: string) =>
      `From ${String(from)} to ${String(to)}, over the following month, the strongest third returned on average ${strongest} percentage points more than the average of the stocks compared, and the weakest, ${weakest} points less.`,
    oneStockStrongest: (share: string) =>
      `This holds for a group, not for one stock: a stock of the strongest third landed in the better-performing half the following month ${share} of the time, close to a coin toss.`,
    oneStockWeakest: (share: string) =>
      `This holds for a group, not for one stock: a stock of the weakest third landed in the better-performing half the following month ${share} of the time, close to a coin toss.`,
    failure: (first: number, second: number) =>
      `It tends to fail when the market recovers from a sharp fall: in ${String(first)} and in ${String(second)}, the weakest were the ones that rose the most.`,
    recent: (from: number) =>
      `Since ${String(from)} alone the difference is about the same size, but cannot be told from chance.`,
    measured: "Measured in Fetha on B3 prices, without dividends, costs or taxes.",
  },
  how: (formation: number, skipped: number, volume: number, companies: number) => [
    `The return between the close ${String(formation)} sessions ago and the close ${String(skipped)} sessions ago, adjusted for splits and reverse splits. Dividends are not counted.`,
    `${String(companies)} companies are compared, the most traded over the last ${String(volume)} sessions, each by its most traded share or unit.`,
    "The order is cut in thirds: the strongest, the middle and the weakest.",
  ],
  seeRanking: "See the full ranking",
};

const ptBR = {
  title: "Força relativa",
  tab: {
    session: (date: string, count: number) =>
      `Fechamento de ${date} · ${String(count)} ações comparadas`,
    lead: "As ações mais negociadas da B3, uma por empresa, na ordem de quanto o preço subiu nos últimos 12 meses, sem contar o mais recente.",
    groups: { strongest: "Mais fortes", middle: "No meio", weakest: "Mais fracas" },
    columns: { position: "#", ticker: "Ativo", return: "12 meses, sem o último" },
    excludedTitle: (count: number) => `Fora da ordem (${String(count)})`,
    howTitle: "Como se calcula",
  },
  subtitle: (date: string) => `Pelo fechamento de ${date}`,
  noRankingTitle: "Ainda não há ranking",
  noRanking: "O ranking aparece depois da próxima atualização da noite.",
  notEnoughHistoryTitle: "O histórico ainda é curto",
  notEnoughHistory: "O Fetha ainda não tem 12 meses de preços guardados para comparar as ações.",
  moved: (subject, movement, percent, from, to) =>
    movement === "unchanged"
      ? `${subject} ficou no mesmo preço entre ${from} e ${to}.`
      : `${subject} ${movement === "rose" ? "subiu" : "caiu"} ${percent} entre ${from} e ${to}.`,
  place: (rank, count, group) =>
    `Está em ${String(rank)}º lugar entre ${String(count)} ações, ${
      {
        strongest: "no terço das mais fortes",
        middle: "no terço do meio",
        weakest: "no terço das mais fracas",
      }[group]
    }.`,
  median: (movement, percent) =>
    movement === "unchanged"
      ? "A ação do meio da lista ficou no mesmo preço no mesmo período."
      : `A ação do meio da lista ${movement === "rose" ? "subiu" : "caiu"} ${percent} no mesmo período.`,
  latestMonthLeftOut: "O último mês fica de fora de propósito: é assim que a técnica é usada.",
  sibling: (compared) => `O Fetha compara uma ação por empresa. Aqui, a comparada é ${compared}.`,
  notCompared: (ticker, companies) =>
    `O Fetha compara as ${String(companies)} empresas mais negociadas da B3, uma ação de cada. ${ticker} não está entre elas.`,
  excluded: (ticker, reason) => `${ticker} está fora da ordem: ${reason}.`,
  reasons: {
    no_recent_price: "sem negociação recente",
    short_history: "menos de 12 meses de preços",
    thin_trading: "poucos pregões com negócio",
    price_jump:
      "salto de preço sem explicação, provavelmente um desdobramento ou grupamento que ainda não foi informado",
  },
  record: {
    title: "O que isso já mostrou",
    groups: (from, to, strongest, weakest) =>
      `De ${String(from)} a ${String(to)}, no mês seguinte, o terço das mais fortes rendeu em média ${strongest} ponto percentual a mais que a média das ações comparadas, e o das mais fracas, ${weakest} ponto a menos.`,
    oneStockStrongest: (share) =>
      `Isso vale para um grupo, não para uma ação: uma ação do terço das mais fortes ficou na metade que mais rendeu no mês seguinte em ${share} das vezes, quase cara ou coroa.`,
    oneStockWeakest: (share) =>
      `Isso vale para um grupo, não para uma ação: uma ação do terço das mais fracas ficou na metade que mais rendeu no mês seguinte em ${share} das vezes, quase cara ou coroa.`,
    failure: (first, second) =>
      `Costuma falhar quando a bolsa se recupera de uma queda forte: em ${String(first)} e em ${String(second)}, as mais fracas foram as que mais subiram.`,
    recent: (from) =>
      `Olhando só de ${String(from)} para cá, a diferença entre os grupos é parecida, mas não dá para separá-la do acaso.`,
    measured: "Medido no Fetha com preços da B3, sem dividendos, custos nem impostos.",
  },
  how: (formation, skipped, volume, companies) => [
    `É o retorno entre o fechamento de ${String(formation)} pregões atrás e o de ${String(skipped)} pregões atrás, ajustado por desdobramentos e grupamentos. Os dividendos não entram.`,
    `São escolhidas ${String(companies)} empresas, as mais negociadas nos últimos ${String(volume)} pregões, cada uma pela sua ação ou unit mais negociada.`,
    "A ordem é dividida em terços: as mais fortes, as do meio e as mais fracas.",
  ],
  seeRanking: "Ver o ranking completo",
} satisfies typeof en;

export const relativeStrengthStrings = { en, ptBR } as const;
export const t = relativeStrengthStrings.ptBR;
