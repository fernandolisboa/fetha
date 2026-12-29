import type { DestinationHref } from "@/modules/shell/client";

interface DestinationGuide {
  summary: string;
  steps: string[];
}

const en = {
  tour: {
    replay: "Replay the tour",
    progress: (step: number, total: number) => `Step ${String(step)} of ${String(total)}`,
    skip: "Skip tour",
    back: "Back",
    next: "Next",
    finish: "Finish",
    steps: {
      welcome: {
        title: "Welcome to Fetha",
        body: "A quick tour of the workstation: where each thing lives and where to start. Skip it whenever you like; the Como usar guide stays in the account menu.",
      },
      rail: {
        title: "Navigation",
        body: "Fetha's destinations live here. In Configurações › Aparência you choose between the side bar (Workspace layout, which the button at its end collapses), tabs in the header (Studio layout) and a floating menu that shows the names when you hover it (Dock layout).",
      },
      commandSearch: {
        title: "Search",
        body: "Press Ctrl K anywhere to search an instrument, an option series or a strategy and jump straight to its page.",
      },
      addInstrument: {
        title: "Start with the watchlist",
        body: "Click “Adicionar ativo” and search a ticker, such as PETR4. Active strategies are evaluated on the watchlist's instruments.",
      },
      strategies: {
        title: "Strategies",
        body: "Create a strategy from the catalog, run a backtest and mark it “Ativa” to have it evaluated every night.",
      },
      signals: {
        title: "Signals",
        body: "What your active strategies propose lands here after the close. Answer each signal with a decision.",
      },
      portfolio: {
        title: "Portfolio",
        body: "Your real positions, entered by hand or imported from the B3 spreadsheet. Fetha places no orders.",
      },
      journal: {
        title: "Journal",
        body: "Every decision is recorded and scored when its horizon arrives, so you see how your calls aged.",
      },
      accountMenu: {
        title: "Account menu",
        body: "The Como usar guide, settings and sign out live here. You can replay this tour from the guide.",
      },
    },
  },
  assetTour: {
    steps: {
      assetReading: {
        title: "The asset's reading",
        body: "These chips summarize trend, momentum, swing size and implied volatility, recomputed every night from B3 data. They are here whether or not you have a strategy for this asset.",
      },
      assetNextSteps: {
        title: "Next steps",
        body: "Keep following the asset, study an operation in the builder, or wait for a ready-made recipe. A strategy is optional: it only adds the nightly evaluation that can raise a signal in Sinais.",
      },
      assetChart: {
        title: "The chart",
        body: "This is the asset's history. On a stock, you can draw it as candles, bars, line or area, and switch between adjusted (splits, reverse splits and bonus shares already discounted) and nominal (the price as traded). The lines over the price come from fixed rules, and the Chart readings panel further down explains each one. Lines that reach past the last close belong to the Expected range panel.",
      },
    },
  },
  learningPointer: {
    title: "New to options?",
    body: "Aprender walks through the basics in short lessons with a quiz at the end, before you touch a real position.",
    cta: "Go to Aprender",
  },
  guide: {
    title: "How to use Fetha",
    documentTitle: "How to use",
    overline: "Help",
    intro:
      "Fetha is a lab for studying B3 instruments before risking money. It prices, backtests and evaluates your strategies on public daily data, and keeps a journal of your decisions scored against what actually happened.",
    open: (destination: string) => `Open ${destination}`,
    flow: {
      title: "The usual path",
      steps: [
        "Declare your capital and risk limits in Configurações.",
        "Add the instruments you follow to the Watchlist.",
        "Create a strategy and run a backtest on it.",
        "Mark the strategy active: it is evaluated every night after the close.",
        "Answer each signal in Sinais with a decision.",
        "Follow the Diário: each decision is scored when its horizon arrives.",
      ],
    },
    header: {
      title: "Top of the screen",
      steps: [
        "Press Ctrl K to search an instrument, an option series or a strategy and jump straight to its page.",
        "On an instrument's page, the market bar shows its last close and how recent it is, such as “fechamento de ontem”.",
        "The account menu holds this guide, settings and sign out.",
      ],
    },
    principles: {
      title: "What Fetha does not do",
      steps: [
        "It places no orders and connects to no broker or bank.",
        "Every number comes from the engine, from public B3 and Bacen data refreshed every night.",
        "Every decision is yours.",
      ],
    },
    destinations: {
      "/": {
        summary: "The instruments you follow. Active strategies are evaluated on them every night.",
        steps: [
          "Click “Adicionar ativo” and search by ticker, such as PETR4.",
          "Click a ticker to open its candle chart: the “Chart readings” panel draws supports, breakouts and figures by fixed rules, with what happened after them in the past. “Expected range” shows how far the price usually goes in the next sessions, without saying which way.",
          "Remove an instrument from its own row when you stop following it.",
        ],
      },
      "/sinais": {
        summary: "The inbox of entries, exits and adjustments your active strategies raised.",
        steps: [
          "Answer each signal with “Registrar decisão”: choose the kind, your rationale and the horizon.",
          "Answering a signal marks it read and lowers the count next to Sinais in the navigation.",
          "“Não entrar” is a decision too, and it is scored as well.",
          "The evaluation log lists every evaluation, including those that raised nothing.",
        ],
      },
      "/estrategias": {
        summary:
          "Your strategies as data: entry conditions, strikes, expiry window, sizing and exits.",
        steps: [
          "“Nova estratégia” starts from a structure in the catalog.",
          "Every save creates a new version; open a strategy to run a backtest on your watchlist.",
          "Mark it “Ativa” to have it evaluated every night.",
          "“Comparar backtests” puts up to three runs side by side.",
          "Share a strategy read-only with other users, copy one they shared, and archive what you no longer use.",
          "A strategy is optional: without one marked active, an asset's page still shows its reading; an active strategy only adds the nightly evaluation that can raise a signal in Sinais.",
        ],
      },
      "/carteira": {
        summary: "Your real positions, entered by you and marked to market at the latest close.",
        steps: [
          "“Registrar execução” records a fill by hand; “Importar planilha da B3”, under “Mais ações”, reads the trading export from the B3 investor area.",
          "Group fills into operations to follow each one's result.",
          "“Nova operação”, also under “Mais ações”, opens the builder: assemble a structure leg by leg and see payoff, greeks, break-evens and max loss.",
          "An operation's ticker opens its page, with each leg, the payoff, the result and its fills.",
          "The “Carteira-alvo” tab holds the target allocation and the rebalance history.",
          "Expired series wait for your confirmation before anything is settled.",
        ],
      },
      "/diario": {
        summary: "Every decision you recorded, scored when its horizon arrives.",
        steps: [
          "Each entry shows the decision, your rationale, the horizon and, once it passes, the score.",
          "The track record panels show how your decisions have aged; each appears once it has its first score.",
        ],
      },
      "/aprender": {
        summary: "Short lessons on options, from the basics to B3's own rules, each with a quiz.",
        steps: [
          "“Ver por” switches between Jornada (by level) and Temas (by subject), which list the same lessons, Estruturas (only the ones on option structures) and Técnicas.",
          "Técnicas lists the analysis techniques, what Fetha computes and what each one has shown.",
          "“Continuar” opens the first lesson you have not yet passed, in Jornada order.",
          "A lesson is done once its quiz scores 75% or more; retry it any time to improve the score.",
        ],
      },
      "/configuracoes": {
        summary: "Your account and how the workstation looks, one tab per group.",
        steps: [
          "Risco: declare capital and risk limits; without them pricing shows the “sem perfil de risco” chip.",
          "Aparência: pick a layout (Workspace, with the side bar, Studio, with tabs in the header, or Dock, with a floating menu) and a theme: Instrumento, Terminal, Amplo, Grafite, Ouro Negro, Fósforo or Papel (light).",
          "Conta: export your data, review the access log or delete your account.",
        ],
      },
    } satisfies Record<DestinationHref, DestinationGuide>,
  },
};

const ptBR = {
  tour: {
    replay: "Refazer o tour",
    progress: (step: number, total: number) => `Passo ${String(step)} de ${String(total)}`,
    skip: "Pular tour",
    back: "Voltar",
    next: "Próximo",
    finish: "Concluir",
    steps: {
      welcome: {
        title: "Boas-vindas ao Fetha",
        body: "Um tour rápido pela estação: onde fica cada coisa e por onde começar. Pule quando quiser; o guia Como usar continua no menu da conta.",
      },
      rail: {
        title: "Navegação",
        body: "Os destinos do Fetha ficam aqui. Em Configurações › Aparência você escolhe entre a barra lateral (layout Workspace, que o botão no fim dela recolhe), abas no cabeçalho (layout Studio) e um menu flutuante que mostra os nomes quando você passa o mouse (layout Dock).",
      },
      commandSearch: {
        title: "Busca",
        body: "Aperte Ctrl K em qualquer tela para buscar um ativo, uma série de opção ou uma estratégia e ir direto para a página.",
      },
      addInstrument: {
        title: "Comece pela watchlist",
        body: "Clique em “Adicionar ativo” e busque um código, como PETR4. As estratégias ativas são avaliadas nos ativos da watchlist.",
      },
      strategies: {
        title: "Estratégias",
        body: "Crie uma estratégia a partir do catálogo, rode um backtest e marque como “Ativa” para ela ser avaliada toda noite.",
      },
      signals: {
        title: "Sinais",
        body: "O que suas estratégias ativas propõem chega aqui depois do fechamento. Responda cada sinal com uma decisão.",
      },
      portfolio: {
        title: "Carteira",
        body: "Suas posições reais, lançadas à mão ou importadas da planilha da B3. O Fetha não envia ordens.",
      },
      journal: {
        title: "Diário",
        body: "Cada decisão fica registrada e é pontuada quando chega o horizonte, para você ver como suas escolhas envelheceram.",
      },
      accountMenu: {
        title: "Menu da conta",
        body: "O guia Como usar, as configurações e o botão de sair ficam aqui. Pelo guia, dá para refazer este tour.",
      },
    },
  },
  assetTour: {
    steps: {
      assetReading: {
        title: "A leitura do ativo",
        body: "Essas etiquetas resumem tendência, força do movimento, tamanho das oscilações e volatilidade implícita, recalculadas toda noite com dados da B3. Elas aparecem aqui mesmo sem nenhuma estratégia para este ativo.",
      },
      assetNextSteps: {
        title: "Próximos passos",
        body: "Continue acompanhando o ativo, estude uma operação no montador, ou espere por uma receita pronta. Uma estratégia é opcional: ela só soma a avaliação noturna, que pode gerar um sinal em Sinais.",
      },
      assetChart: {
        title: "O gráfico",
        body: "Aqui fica o histórico do ativo. Em uma ação, você pode vê-lo em candles, barras, linha ou área e alternar entre ajustada (com desdobramentos, grupamentos e bonificações já descontados) e nominal (o preço como foi negociado). As linhas sobre o preço saem de regras fixas: o painel Leituras do gráfico, mais abaixo, explica as de leitura, e o painel Faixa esperada explica as que avançam além do último fechamento.",
      },
    },
  },
  learningPointer: {
    title: "Nunca operou opções?",
    body: "Em Aprender tem lições curtas, com um quiz no final de cada uma, antes de você montar uma posição de verdade.",
    cta: "Ir para Aprender",
  },
  guide: {
    title: "Como usar o Fetha",
    documentTitle: "Como usar",
    overline: "Ajuda",
    intro:
      "O Fetha é um laboratório para estudar ativos da B3 antes de arriscar dinheiro. Ele precifica, faz backtests e avalia suas estratégias com dados diários públicos, e guarda um diário das suas decisões, pontuadas contra o que de fato aconteceu.",
    open: (destination: string) => `Abrir ${destination}`,
    flow: {
      title: "O caminho de sempre",
      steps: [
        "Declare seu capital e seus limites de risco em Configurações.",
        "Adicione à Watchlist os ativos que você acompanha.",
        "Crie uma estratégia e rode um backtest dela.",
        "Marque a estratégia como ativa: ela é avaliada toda noite, depois do fechamento.",
        "Responda cada sinal em Sinais com uma decisão.",
        "Acompanhe o Diário: cada decisão é pontuada quando chega o horizonte dela.",
      ],
    },
    header: {
      title: "No topo da tela",
      steps: [
        "Aperte Ctrl K para buscar um ativo, uma série de opção ou uma estratégia e ir direto para a página.",
        "Na página de um ativo, a barra de mercado mostra o último fechamento e de quando ele é, como “fechamento de ontem”.",
        "O menu da conta tem este guia, as configurações e o botão de sair.",
      ],
    },
    principles: {
      title: "O que o Fetha não faz",
      steps: [
        "Não envia ordens nem se conecta a corretora ou banco.",
        "Todo número vem do motor de cálculo, com dados públicos da B3 e do Bacen atualizados toda noite.",
        "Toda decisão é sua.",
      ],
    },
    destinations: {
      "/": {
        summary:
          "Os ativos que você acompanha. As estratégias ativas são avaliadas neles toda noite.",
        steps: [
          "Clique em “Adicionar ativo” e busque pelo código, como PETR4.",
          "Clique em um código para abrir o gráfico de candles: o painel “Leituras do gráfico” mostra suportes, rompimentos e figuras por regras fixas, com o que aconteceu depois deles no passado. “Faixa esperada” mostra até onde o preço costuma ir nas próximas sessões, sem dizer para que lado.",
          "Quando deixar de acompanhar um ativo, remova-o na própria linha.",
        ],
      },
      "/sinais": {
        summary:
          "A caixa de entrada das entradas, saídas e ajustes que suas estratégias ativas propuseram.",
        steps: [
          "Responda cada sinal em “Registrar decisão”: escolha o tipo, escreva sua justificativa e defina o horizonte.",
          "Responder um sinal o marca como lido e diminui o contador ao lado de Sinais na navegação.",
          "“Não entrar” também é uma decisão, e também é pontuada.",
          "O log de avaliações lista todas as avaliações, inclusive as que não geraram sinal.",
        ],
      },
      "/estrategias": {
        summary:
          "Suas estratégias como dados: condições de entrada, strikes, janela de vencimento, dimensionamento e saídas.",
        steps: [
          "“Nova estratégia” parte de uma estrutura do catálogo.",
          "Cada vez que você salva, nasce uma nova versão; abra a estratégia para rodar um backtest na sua watchlist.",
          "Marque como “Ativa” para ela ser avaliada toda noite.",
          "“Comparar backtests” coloca até três simulações lado a lado.",
          "Compartilhe uma estratégia em somente leitura, copie as que outros compartilharam e arquive as que não usa mais.",
          "Ter uma estratégia é opcional: mesmo sem nenhuma ativa, a página do ativo já mostra sua leitura; uma estratégia ativa só soma a avaliação noturna, que pode gerar um sinal em Sinais.",
        ],
      },
      "/carteira": {
        summary:
          "Suas posições reais, lançadas por você e marcadas a mercado pelo último fechamento.",
        steps: [
          "“Registrar execução” lança uma execução à mão; “Importar planilha da B3”, em “Mais ações”, lê o extrato de Negociação da Área do Investidor.",
          "Agrupe as execuções em operações para acompanhar o resultado de cada uma.",
          "“Nova operação”, também em “Mais ações”, abre o montador: monte a estrutura perna a perna e veja payoff, gregas, pontos de equilíbrio e perda máxima.",
          "O ticker de uma operação abre a página dela, com cada perna, o payoff, o resultado e as execuções.",
          "Na aba “Carteira-alvo” ficam a alocação-alvo e o histórico de rebalanceamentos.",
          "Séries vencidas esperam a sua confirmação antes de qualquer liquidação.",
        ],
      },
      "/diario": {
        summary: "Todas as decisões que você registrou, pontuadas quando chega o horizonte.",
        steps: [
          "Cada registro mostra a decisão, sua justificativa, o horizonte e, depois dele, a pontuação.",
          "Os painéis de acertos mostram como suas decisões envelheceram; cada um aparece assim que tem a primeira pontuação.",
        ],
      },
      "/aprender": {
        summary:
          "Lições curtas sobre opções, do básico às regras da própria B3, cada uma com um quiz.",
        steps: [
          "“Ver por” alterna entre Jornada (por nível) e Temas (por assunto), que listam as mesmas lições, Estruturas (só as de estruturas de opções) e Técnicas.",
          "Técnicas lista as técnicas de análise, o que o Fetha calcula e o que cada uma já mostrou.",
          "“Continuar” abre a primeira lição que você ainda não passou, na ordem da Jornada.",
          "Uma lição fica concluída quando o quiz acerta 75% ou mais; refaça quando quiser para melhorar a nota.",
        ],
      },
      "/configuracoes": {
        summary: "Sua conta e a aparência da estação, separadas em abas.",
        steps: [
          "Risco: declare capital e limites de risco; sem eles, a precificação mostra a etiqueta “sem perfil de risco”.",
          "Aparência: escolha o layout (Workspace, com a barra lateral, Studio, com abas no cabeçalho, ou Dock, com um menu flutuante) e o tema: Instrumento, Terminal, Amplo, Grafite, Ouro Negro, Fósforo ou Papel (claro).",
          "Conta: exporte seus dados, confira o registro de acesso ou exclua sua conta.",
        ],
      },
    } satisfies Record<DestinationHref, DestinationGuide>,
  },
} satisfies typeof en;

export const helpStrings = { en, ptBR } as const;

export const t = helpStrings.ptBR;
