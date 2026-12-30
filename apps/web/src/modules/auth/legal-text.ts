export interface LegalSection {
  heading: string;
  paragraphs: readonly string[];
}

export interface LegalDocument {
  title: string;
  updated: string;
  sections: readonly LegalSection[];
}

// The text states what the code does (docs/adr/0027 item 4): a change to
// retention, processors or rights must change it too, and bump
// CURRENT_TERMS_VERSION (terms.ts).
const en: { terms: LegalDocument; privacy: LegalDocument } = {
  terms: {
    title: "Terms of use",
    updated: "Version of 30/12/2026, revision 3",
    sections: [
      {
        heading: "What Fetha is",
        paragraphs: [
          "Fetha is a free, personal lab for studying investments on the Brazilian market (B3). It computes indicators, option prices and greeks, payoffs of structures and backtests, and keeps a journal of the decisions you record. There are no fees and no plans.",
        ],
      },
      {
        heading: "Every decision is your own",
        paragraphs: [
          "Fetha suggests operations from its own rules, its models and past data, and analyses the ones you ask about. A suggestion or an analysis can be wrong. Fetha is not a broker, does not place or automate orders and does not connect to any broker.",
          "Every figure is an estimate from models and past data (for example, Black-Scholes prices and closing quotes) and can differ from the market. A backtest shows how a rule would have behaved in the past and promises nothing about the future. An AI analysis is a model's reading of those figures and can be wrong too. Every decision you take, in Fetha or outside it, and every order you place at your broker, is yours alone, and so are its results.",
        ],
      },
      {
        heading: "Chat with Fetha",
        paragraphs: [
          "You can talk to Fetha on the page of an asset or an option, and about an operation: one you hold, one you are studying, one Fetha suggested or one you are still putting together. Your questions go to Anthropic, the AI provider, and are billed to your own Anthropic API key. Fetha reads its own closing data to answer and checks the figures of each reply, but a reply can still be wrong, and the decision is yours. Do not type personal data of anyone, yourself included, into the chat.",
          "You can also type prices of the moment, which Fetha uses for that conversation and shows under the reply beside the last close. Fetha does not check them against the market, and where you give the price of the asset but not of an option, it estimates the option's price. The chat places no order and records no decision: opening the simulator or recording a decision is a button you press.",
          "If you turn web search on, a short query written by the AI goes to Anthropic's search. Fetha refuses a query with amounts, option series or the name or e-mail of your account; it can still name the assets and people the conversation is about. What comes back from the web was written by third parties and can be wrong.",
        ],
      },
      {
        heading: "Market data",
        paragraphs: [
          "Reference data comes from public sources (B3, the Central Bank's SGS series, the ANBIMA calendar, the filings and financial statements companies submit to the CVM, and the Federal Reserve Bank of New York's overnight rate), and news comes from Marketaux. It may be late, incomplete or wrong. Fetha gives no guarantee about it.",
        ],
      },
      {
        heading: "Data provider tokens",
        paragraphs: [
          "If you enter a token from a market data provider (such as Twelve Data or OANDA), you are responsible for holding a valid subscription and for following that provider's terms. Fetha uses the token only to fetch data for you, and what it fetches stays in your account alone.",
        ],
      },
      {
        heading: "Your account",
        paragraphs: [
          "One account per person. Keep your password to yourself: you answer for what is done with your account. Do not use Fetha for anything unlawful, do not try to reach other people's data and do not overload the service.",
          "A strategy you mark as shared becomes visible, read-only, to every other user, with its name and every version of its definition, but without your name or your backtests, and they can copy it into their own space. Nothing else you record is ever shared.",
        ],
      },
      {
        heading: "Availability and liability",
        paragraphs: [
          "Fetha is offered as is, with no promise of availability, and may change or end. To the extent the law allows, its maintainer is not liable for losses arising from decisions taken with or without it.",
        ],
      },
      {
        heading: "Ending and changes",
        paragraphs: [
          "You can delete your account at any time under Configurações; everything tied to it is deleted at once.",
          "A new version of these terms carries a new date at the top. These terms are governed by Brazilian law.",
        ],
      },
    ],
  },
  privacy: {
    title: "Privacy policy",
    updated: "Version of 30/12/2026, revision 3",
    sections: [
      {
        heading: "Who handles your data",
        paragraphs: [
          "Fetha is a personal project kept by its developer, who is the controller of the personal data described here under the LGPD (Law 13,709/2018). Requests about your data can be sent to fetha@filx.app; most of them you can also carry out yourself under Configurações.",
        ],
      },
      {
        heading: "What is collected",
        paragraphs: [
          "Registration: your name, your email and the password you create after confirming your email, stored only as a one-way hash, plus which version of these terms you accepted and when.",
          "Sessions: when you signed in, the IP address and the browser. Sign-in attempt limits: the IP address of each call to sign-in, sign-up and the other account actions.",
          "What you enter: your watchlist, your strategies and their versions, your risk profile with the capital and the limits you declare, the operations you study, the operation plans you save with their exit and roll rules, your backtests and your decisions with their theses. What you type in the chat is described under Chat with Fetha.",
          "Your portfolios: the fills you enter by hand or import from the B3 spreadsheet and the operations they form; the dividends, interest on equity, fund income and fraction auction money you import from B3's Movimentação statement, with the asset, the date, the amount and the institution; the paper portfolios you create, with their name, starting cash and simulated fills; and the target portfolio you set for any of them, with its assets, weights and rebalancing rules. For each row of the B3 spreadsheet Fetha keeps a code computed from its data (a SHA-256 hash), so as not to import the same row twice; if you delete the fill, the code stays until you delete your account.",
          "Forex, if you use it: the pairs you follow, the strategies you turned on and the study account, with its currency, capital, risk per operation, leverage and costs, and whether your OANDA token is for a practice or a live account. With them Fetha keeps the prices and trading conditions fetched with your key, how many calls were made to each provider and how many backtest summaries you asked for recently, so as to stay within the limits.",
          "Your keys, all optional: your own Anthropic API key, used only for the analyses you request and your chat with Fetha, to test that it works and to list the Claude models available to it; and your own Twelve Data key and OANDA token, used only to fetch currency prices for you and to test that they work. They are stored encrypted, used only on the server and never shown to you again in full.",
          "Preferences: your theme, layout and suggestion format, whether the sidebar is collapsed, which tours you have dismissed and whether you dismissed the first steps panel, the Claude model you chose for each kind of analysis, and whether and after how long to archive suggestions you have already seen.",
          "Lessons: for each lesson whose quiz you answered, your best score, when you first passed and when it was last updated. The answers you picked are not kept.",
          "Suggestions you have seen: while automatic archiving of seen suggestions is on, when each suggestion first showed on your screen, so that it can leave your Sugestões de hoje after the time you chose. Nothing is recorded while it is off, and turning it off erases what was recorded.",
          "Invitation: when sign-up is by invitation only, the invited email is recorded, and it is deleted when the account created with it is deleted. If that account is deleted because its email was never confirmed, the invitation stays open for a new registration.",
          "What Fetha computes for you: signals, their re-evaluations and when you read each one, strategy evaluations, the alerts of your operation plans, rebalancing proposals and whether you applied them, decision scores, and your forex ideas, with how each one turned out and the backtest summaries behind them.",
          "What the AI writes for you: the AI analyses you request, with how each one turned out, Fetha's opinions on your forex ideas and the researches you ask for in Sugestões de hoje, each saved with its ideas, the verdict Fetha gave each one and, once an idea reaches its expiry, how it turned out.",
          "Access log: each time Fetha reads your portfolio, your decisions or your forex ideas for you, whether you open a page, ask for an action on them, ask about one of your operations in the chat or reopen that chat; each data export; and, for whoever administers Fetha, each data collection started and each corporate action recorded by hand. Each entry has the date, the IP address and the browser.",
        ],
      },
      {
        heading: "Why, and on what legal basis",
        paragraphs: [
          "Your account data and what you enter are processed to provide the service you signed up for (LGPD art. 7, V). Sessions, the access log and sign-in attempt limits exist to keep your account secure and to show you who reached your data (art. 7, IX).",
          "Fetha has no advertising, sells no data and runs no third-party analytics or tracking.",
        ],
      },
      {
        heading: "Who else processes it",
        paragraphs: [
          "Four providers run the service on Fetha's behalf: Vercel (hosting), Neon (the Postgres database), Resend (sending email) and Anthropic (the AI model behind the analyses you request and the chat). All four process data in the United States, so your data is transferred abroad under LGPD art. 33. No one else receives it.",
          "For an analysis you request, Anthropic receives only what it needs: the market figures, prices, greeks and backtest results the engine computed for that one object. For a research, the object is the set of up to twenty ideas the radar found, each with its lot's legs, prices, greeks and payoff, plus public context for the same assets: recent company filings and news, and how Fetha's recipes have fared. Each idea also names which of your risk limits its lot would break, never the limit's value. For an operation you hold or are studying, it also receives each leg's quantity and entry price; for a backtest, its starting capital. For a forex idea you ask Fetha's opinion on, it receives the strategy's catalog id, name and evidence level, the pair, the side, the strategy's rules, the indicator readings at the signal and the pair's reading, the card's prices, size and costs, and the backtest summary and record behind that idea, never your capital, your risk setting, any BRL figure, or any of your own identifiers (no idea id, analysis request id or account id). Outside the chat, described below, it never receives your name, your email, your declared capital or any text you wrote, such as a strategy's name or a decision's rationale. If you supply your own Anthropic API key, the requests you make with it are billed and processed under your own account with Anthropic instead of Fetha's.",
          "If you save a Twelve Data key or an OANDA token, Fetha's server calls that provider with it to fetch currency prices for the pairs you chose. The request carries only your key and those pairs, never your name, your email or anything else about you, and it is made under your own account with that provider. The prices fetched are kept in your own space, only for you, and are deleted when you remove the key or your account. The forex ideas already produced, with the prices each one used, stay until you delete your account.",
        ],
      },
      {
        heading: "Chat with Fetha",
        paragraphs: [
          "When you ask Fetha something in the chat, Anthropic receives the text of your question, the earlier questions and answers of the same conversation, the market figures, filings and news Fetha read to answer, and the names, never the values, of the risk limits a priced structure would break. Fetha adds no name, email, declared capital or account identifier, and the requests are billed and processed under your own Anthropic account. What you type goes as you wrote it, so do not type personal data of anyone.",
          "When the conversation is about an operation, Anthropic also receives that operation's legs, quantities, entry prices, dates, exit and roll rules, result so far and roll history month by month, and the prices you typed. It does not receive the rest of your portfolio, your declared capital, the value of any risk limit or the identifier of any record.",
          "With web search on, a short query written by the AI goes to Anthropic's search too. Fetha refuses a query with amounts, option series or the name or e-mail of your account; it can still name the assets and people the conversation is about. The queries and the pages found are kept with the conversation.",
          "Each conversation, with its questions, answers, the figures read, the prices you typed and, for an operation you have not saved, its legs, is kept until you delete it or your account. For each question Fetha also keeps a usage record (date, model, token counts and estimated cost, with no text) until your account is deleted, so that the monthly limit still counts deleted conversations.",
        ],
      },
      {
        heading: "How long it is kept",
        paragraphs: [
          "Your data is kept while your account exists. An account whose email is not confirmed within 24 hours is deleted, along with the name and email given at registration. Access log entries are deleted after 180 days. A session ends when you sign out or after at most 7 days without use. The nightly cleanup deletes ended sessions, along with the IP address and browser recorded in them. Each email typed into sign-up, sign-in, magic link, password reset or verification resend, and your account's email in every action with an attempt limit (such as exporting your data, deleting your account or recording operations, decisions and backtests), is kept only as a SHA-256 hash, to limit repeated tries. The IP addresses kept for the same purpose are stored without a hash. Both are erased by the first attempt anyone makes on Fetha once a minute has passed since the last one. Verification, magic link and password reset links expire within five minutes to one hour.",
          "When you delete your account, everything tied to it is deleted at once. The database provider's backups expire on their own within its retention window, and emails already sent remain in your inbox and in Resend's delivery records. Copies other users made of a strategy you shared stay with them, with no link to your account.",
        ],
      },
      {
        heading: "Your rights",
        paragraphs: [
          "Under LGPD art. 18 you can confirm and access your data, take a copy of it, have it corrected, and have it deleted. Under Configurações you can export everything as one JSON file, see the access log and delete your account yourself. For anything else, such as correcting your name or email, use the contact above.",
        ],
      },
      {
        heading: "Security, cookies and the installed app",
        paragraphs: [
          "Traffic is encrypted, passwords are hashed, every query is limited to your own data, and sign-in attempts are rate limited.",
          "Fetha sets only the cookies needed to keep you signed in. The installed app caches its own files so it opens offline; it never stores your data in that cache.",
        ],
      },
      {
        heading: "Age and changes",
        paragraphs: [
          "Fetha is not meant for people under 18.",
          "A new version of this policy carries a new date at the top.",
        ],
      },
    ],
  },
};

const ptBR: typeof en = {
  terms: {
    title: "Termos de uso",
    updated: "Versão de 30/12/2026, revisão 3",
    sections: [
      {
        heading: "O que é o Fetha",
        paragraphs: [
          "O Fetha é um laboratório pessoal e gratuito para estudar investimentos no mercado brasileiro (B3). Ele calcula indicadores, preços e gregas de opções, payoffs de estruturas e backtests, e mantém um diário das decisões que você registra. Não há taxas nem planos.",
        ],
      },
      {
        heading: "Toda decisão é sua",
        paragraphs: [
          "O Fetha sugere operações a partir das próprias regras, dos seus modelos e de dados passados, e analisa as que você pedir. Uma sugestão ou uma análise pode estar errada. O Fetha não é corretora, não envia nem automatiza ordens e não se conecta a nenhuma corretora.",
          "Todo número exibido é uma estimativa feita com modelos e dados passados (por exemplo, preços pelo modelo de Black-Scholes e cotações de fechamento) e pode ser diferente do mercado. Um backtest mostra como uma regra teria se comportado no passado e não garante nada sobre o futuro. Uma análise por IA é a leitura que um modelo faz desses números e também pode errar. Toda decisão que você tomar, dentro ou fora do Fetha, e toda ordem que você enviar à sua corretora são só suas, assim como os resultados delas.",
        ],
      },
      {
        heading: "Conversa com o Fetha",
        paragraphs: [
          "Você pode conversar com o Fetha na página de um ativo ou de uma opção e também sobre uma operação: uma que você mantém, uma que está estudando, uma que o Fetha sugeriu ou uma que ainda está montando. Suas perguntas vão para a Anthropic, o provedor de IA, e são cobradas na sua própria chave de API da Anthropic. O Fetha lê os próprios dados de fechamento para responder e confere os números de cada resposta, mas uma resposta ainda pode estar errada, e a decisão é sua. Não digite na conversa dados pessoais de ninguém, nem os seus.",
          "Você também pode digitar preços de agora, que o Fetha usa naquela conversa e mostra embaixo da resposta, ao lado do último fechamento. O Fetha não confere esses preços com o mercado e, quando você informa o preço do ativo mas não o de uma opção, ele estima o preço da opção. A conversa não envia ordens e não grava decisões: abrir o simulador ou registrar uma decisão é um botão que você aperta.",
          "Se você ligar a busca na web, uma consulta curta escrita pela IA vai para a busca da Anthropic. O Fetha recusa consultas com valores, séries de opção ou o nome ou o e-mail da sua conta; a consulta ainda pode citar os ativos e as pessoas de que a conversa trata. O que vem da web foi escrito por terceiros e pode estar errado.",
        ],
      },
      {
        heading: "Dados de mercado",
        paragraphs: [
          "Os dados de referência vêm de fontes públicas (B3, séries do SGS do Banco Central, calendário da ANBIMA, comunicados e demonstrações financeiras que as empresas entregam à CVM e a taxa de juros de um dia do Federal Reserve de Nova York), e as notícias vêm da Marketaux. Eles podem chegar atrasados, incompletos ou com erros. O Fetha não dá garantia sobre eles.",
        ],
      },
      {
        heading: "Tokens de provedores de dados",
        paragraphs: [
          "Se você informar um token de um provedor de dados de mercado (como a Twelve Data ou a OANDA), é sua a responsabilidade de manter uma assinatura válida e seguir os termos desse provedor. O Fetha usa o token só para buscar dados para você, e o que ele busca fica apenas na sua conta.",
        ],
      },
      {
        heading: "Sua conta",
        paragraphs: [
          "Uma conta por pessoa. Não compartilhe sua senha: você responde pelo que for feito com a sua conta. Não use o Fetha para nada ilícito, não tente acessar dados de outras pessoas e não sobrecarregue o serviço.",
          "Uma estratégia que você marcar como compartilhada fica visível, só para leitura, a todos os outros usuários, com o nome e todas as versões da definição, mas sem o seu nome nem os seus backtests, e eles podem copiá-la para o próprio espaço. Nenhum outro dado que você registra é compartilhado.",
        ],
      },
      {
        heading: "Disponibilidade e responsabilidade",
        paragraphs: [
          "O Fetha é oferecido como está, sem promessa de disponibilidade, e pode mudar ou ser encerrado. Na medida permitida pela lei, quem o mantém não responde por perdas decorrentes de decisões tomadas com ou sem ele.",
        ],
      },
      {
        heading: "Encerramento e mudanças",
        paragraphs: [
          "Você pode excluir sua conta a qualquer momento em Configurações; tudo o que está ligado a ela é apagado na hora.",
          "Uma nova versão destes termos traz uma nova data no topo. Estes termos seguem a lei brasileira.",
        ],
      },
    ],
  },
  privacy: {
    title: "Política de privacidade",
    updated: "Versão de 30/12/2026, revisão 3",
    sections: [
      {
        heading: "Quem cuida dos seus dados",
        paragraphs: [
          "O Fetha é um projeto pessoal mantido pelo seu desenvolvedor, que é o controlador dos dados pessoais descritos aqui nos termos da LGPD (Lei 13.709/2018). Pedidos sobre seus dados podem ser enviados para fetha@filx.app; a maioria deles você também resolve sozinho em Configurações.",
        ],
      },
      {
        heading: "O que é coletado",
        paragraphs: [
          "Cadastro: seu nome, seu e-mail e a senha que você cria depois de confirmar o e-mail, guardada apenas como hash irreversível, além de qual versão destes termos você aceitou e quando.",
          "Sessões: quando você entrou, o endereço IP e o navegador. Limite de tentativas: o endereço IP de cada chamada de login, cadastro e demais ações da conta.",
          "O que você informa: sua watchlist, suas estratégias e versões, seu perfil de risco, com o capital e os limites que você declara, as operações em estudo, os planos de operação que você salva, com as regras de saída e de rolagem, seus backtests e suas decisões, com as teses. O que você digita na conversa está descrito em Conversa com o Fetha.",
          "Suas carteiras: as execuções lançadas manualmente ou importadas da planilha da B3 e as operações que elas formam; os dividendos, JCP, rendimentos de fundos e valores de leilão de fração que você importa do extrato de Movimentação da B3, com o ativo, a data, o valor e a instituição; as carteiras simuladas que você cria, com nome, caixa inicial e execuções simuladas; e a carteira-alvo que você define para qualquer uma delas, com os ativos, os pesos e as regras de rebalanceamento. De cada linha da planilha da B3 o Fetha guarda um código calculado a partir dos dados dela (um hash SHA-256), para não importar a mesma linha duas vezes; se você excluir a execução, o código continua guardado até você excluir a conta.",
          "Forex, se você usar: os pares que você acompanha, as estratégias que você ligou e a conta de estudo, com moeda, capital, risco por operação, alavancagem e custos, e se o seu token da OANDA é de conta de demonstração ou real. Junto com isso, o Fetha guarda as cotações e as condições de negociação buscadas com a sua chave, quantas chamadas foram feitas a cada provedor e quantos resumos de backtest você pediu há pouco, para respeitar os limites de uso.",
          "Suas chaves, todas opcionais: sua própria chave de API da Anthropic, usada só nas análises que você pedir e nas suas conversas com o Fetha, para testar se ela funciona e para listar os modelos Claude disponíveis a ela; e sua própria chave da Twelve Data e seu token da OANDA, usados só para buscar cotações de moedas para você e para testar se funcionam. Elas ficam guardadas de forma criptografada, são usadas só no servidor e nunca voltam a ser mostradas por completo.",
          "Preferências: seu tema, o layout e o formato das sugestões, se a barra lateral está recolhida, quais tours você já dispensou e se dispensou o painel Para começar, o modelo Claude que você escolheu para cada tipo de análise, e se e depois de quanto tempo arquivar as sugestões que você já viu.",
          "Lições: para cada lição cujo quiz você respondeu, sua melhor nota, quando você passou pela primeira vez e a data da última atualização. As alternativas que você marcou não ficam guardadas.",
          "Sugestões que você já viu: enquanto o arquivamento automático das sugestões já vistas estiver ligado, quando cada sugestão apareceu na sua tela pela primeira vez, para que ela saia das suas Sugestões de hoje depois do tempo que você escolheu. Com ele desligado, nada é guardado, e desligar apaga o que já tinha sido guardado.",
          "Convite: quando o cadastro é só por convite, o e-mail convidado fica registrado e é apagado quando a conta criada com ele é excluída. Se essa conta for apagada por nunca ter confirmado o e-mail, o convite continua valendo para um novo cadastro.",
          "O que o Fetha calcula para você: sinais, as reavaliações deles e quando você leu cada um, avaliações de estratégias, os alertas dos seus planos de operação, as propostas de rebalanceamento e se você as aplicou, pontuações de decisões e as suas ideias de forex, com o resultado de cada uma e os resumos de backtest por trás delas.",
          "O que a IA escreve para você: as análises por IA que você pedir, com o resultado de cada uma, as opiniões do Fetha sobre as suas ideias de forex e as pesquisas que você pedir em Sugestões de hoje, cada uma guardada com as suas ideias, o veredito que o Fetha deu a cada uma e, quando a ideia chega ao vencimento, como ela se saiu.",
          "Registro de acesso: cada vez que o Fetha lê para você a sua carteira, as suas decisões ou as suas ideias de forex, seja quando você abre uma tela, pede uma ação sobre elas, pergunta sobre uma operação sua na conversa ou reabre essa conversa; cada exportação de dados; e, para quem administra o Fetha, cada coleta de dados iniciada e cada evento corporativo registrado manualmente. Cada registro traz a data, o endereço IP e o navegador.",
        ],
      },
      {
        heading: "Para quê, e com qual base legal",
        paragraphs: [
          "Os dados da sua conta e o que você informa são tratados para prestar o serviço em que você se cadastrou (art. 7º, V, da LGPD). Sessões, registro de acesso e limite de tentativas de login existem para proteger sua conta e mostrar a você quem acessou seus dados (art. 7º, IX).",
          "O Fetha não tem publicidade, não vende dados e não usa ferramentas de análise ou rastreamento de terceiros.",
        ],
      },
      {
        heading: "Quem mais trata os dados",
        paragraphs: [
          "Quatro fornecedores operam o serviço em nome do Fetha: Vercel (hospedagem), Neon (banco de dados Postgres), Resend (envio de e-mails) e Anthropic (o modelo de IA das análises que você pede e da conversa). Os quatro tratam dados nos Estados Unidos, o que configura transferência internacional nos termos do art. 33 da LGPD. Ninguém mais recebe seus dados.",
          "Numa análise que você pede, a Anthropic recebe só o que ela precisa: os números de mercado, preços, gregas e resultados de backtest que o motor calculou para aquele objeto. Numa pesquisa, o objeto é o conjunto de até vinte ideias que o radar encontrou, cada uma com as pernas, os preços, as gregas e o payoff do seu lote, mais o contexto público dos mesmos ativos: comunicados e notícias recentes das empresas e o histórico das receitas do Fetha. Cada ideia também diz quais dos seus limites de risco o lote estouraria, nunca o valor do limite. Para uma operação que você mantém ou está estudando, ela também recebe a quantidade e o preço de entrada de cada perna; para um backtest, o capital inicial. Para uma ideia de forex sobre a qual você pede a opinião do Fetha, ela recebe o id, o nome e o nível de evidência da estratégia no catálogo, o par, o lado, as regras da estratégia, as leituras dos indicadores no sinal e a leitura do par, os preços, o tamanho e os custos do card, e o resumo e o histórico do backtest por trás daquela ideia, nunca o seu capital, a sua configuração de risco, nenhuma cifra em reais nem qualquer identificador seu (nem o id da ideia, nem o do pedido de análise, nem o da sua conta). Fora da conversa, descrita abaixo, ela nunca recebe seu nome, seu e-mail, seu capital declarado nem nenhum texto escrito por você, como o nome de uma estratégia ou a justificativa de uma decisão. Se você informar sua própria chave de API da Anthropic, os pedidos feitos com ela são cobrados e tratados pela sua própria conta na Anthropic, e não pela do Fetha.",
          "Se você salvar uma chave da Twelve Data ou um token da OANDA, o servidor do Fetha chama esse provedor com ela para buscar as cotações dos pares que você escolheu. O pedido leva só a sua chave e esses pares, nunca seu nome, seu e-mail nem nada mais sobre você, e é feito pela sua própria conta nesse provedor. As cotações buscadas ficam guardadas no seu espaço, só para você, e são apagadas quando você remove a chave ou a conta. As ideias de forex já geradas, com os preços que cada uma usou, ficam até você excluir a conta.",
        ],
      },
      {
        heading: "Conversa com o Fetha",
        paragraphs: [
          "Quando você pergunta algo ao Fetha na conversa, a Anthropic recebe o texto da sua pergunta, as perguntas e respostas anteriores da mesma conversa, os números de mercado, comunicados e notícias que o Fetha leu para responder e os nomes, nunca os valores, dos limites de risco que uma estrutura calculada estouraria. O Fetha não acrescenta nome, e-mail, capital declarado nem identificador da sua conta, e os pedidos são cobrados e tratados pela sua própria conta na Anthropic. O que você digita vai do jeito que você escreveu, então não digite dados pessoais de ninguém.",
          "Quando a conversa é sobre uma operação, a Anthropic também recebe as pernas dessa operação, as quantidades, os preços de entrada, as datas, as regras de saída e de rolagem, o resultado até aqui e o histórico de rolagens mês a mês, além dos preços que você digitou. Ela não recebe o resto da sua carteira, o seu capital declarado, o valor de nenhum limite de risco nem o identificador de nenhum registro.",
          "Com a busca na web ligada, uma consulta curta escrita pela IA vai para a busca da Anthropic também. O Fetha recusa consultas com valores, séries de opção ou o nome ou o e-mail da sua conta; a consulta ainda pode citar os ativos e as pessoas de que a conversa trata. As consultas e as páginas encontradas ficam guardadas com a conversa.",
          "Cada conversa, com as perguntas, as respostas, os números lidos, os preços que você digitou e, numa operação que você não salvou, as pernas dela, fica guardada até você apagar a conversa ou a sua conta. De cada pergunta o Fetha guarda também um registro de uso (data, modelo, quantidade de tokens e custo estimado, sem nenhum texto) até a conta ser excluída, para que o limite mensal continue contando as conversas apagadas.",
        ],
      },
      {
        heading: "Por quanto tempo",
        paragraphs: [
          "Seus dados ficam guardados enquanto sua conta existir. Uma conta cujo e-mail não for confirmado em 24 horas é apagada, junto com o nome e o e-mail informados no cadastro. Os registros de acesso são apagados depois de 180 dias. Uma sessão termina quando você sai ou depois de, no máximo, 7 dias sem uso. A limpeza noturna apaga as sessões encerradas, junto com o endereço IP e o navegador registrados nelas. Cada e-mail digitado no cadastro, no login, no link mágico, na redefinição de senha ou no reenvio da verificação, e o e-mail da sua conta em toda ação com limite de tentativas (como exportar seus dados, excluir a conta ou registrar operações, decisões e backtests), é guardado só como hash SHA-256, para limitar tentativas repetidas. Os endereços IP usados com o mesmo fim são guardados sem hash. Os dois são apagados na primeira tentativa feita no Fetha, por qualquer pessoa, depois de passado um minuto da última. Os links de verificação, os links mágicos e os de redefinição de senha expiram entre cinco minutos e uma hora.",
          "Quando você exclui sua conta, tudo o que está ligado a ela é apagado na hora. As cópias de segurança do provedor do banco de dados expiram sozinhas dentro do prazo de retenção dele, e os e-mails já enviados continuam na sua caixa de entrada e nos registros de entrega do Resend. Cópias que outros usuários fizeram de uma estratégia sua compartilhada continuam com eles, sem ligação com a sua conta.",
        ],
      },
      {
        heading: "Seus direitos",
        paragraphs: [
          "Pelo art. 18 da LGPD, você pode confirmar e acessar seus dados, levar uma cópia deles, pedir correção e pedir exclusão. Em Configurações você exporta tudo em um único arquivo JSON, consulta o registro de acesso e exclui sua conta sozinho. Para o resto, como corrigir seu nome ou e-mail, use o contato acima.",
        ],
      },
      {
        heading: "Segurança, cookies e o aplicativo instalado",
        paragraphs: [
          "O tráfego é criptografado, as senhas são guardadas como hash, toda consulta se limita aos seus próprios dados e as tentativas de login têm limite.",
          "O Fetha usa apenas os cookies necessários para manter você conectado. O aplicativo instalado guarda os próprios arquivos para abrir sem conexão, mas nunca guarda seus dados nesse cache.",
        ],
      },
      {
        heading: "Idade e mudanças",
        paragraphs: [
          "O Fetha não é destinado a menores de 18 anos.",
          "Uma nova versão desta política traz uma nova data no topo.",
        ],
      },
    ],
  },
};

export const legalText = { en, ptBR } as const;

interface TermsChangeSummary {
  en: string;
  ptBR: string;
}

// What changed in each terms version, shown on the re-acceptance gate
// (/aceitar-termos, docs/adr/0036) next to the links to the full text above.
// Keyed by version rather than a single "current" constant so a rollback of
// `CURRENT_TERMS_VERSION` (terms.ts) to an older, already-summarized version
// finds its entry instead of the gate throwing (see `termsChangeSummaryFor`
// and docs/adr/0036's rollback consequence). Add an entry here whenever
// `CURRENT_TERMS_VERSION` moves to a version that changed the legal text
// itself; this is not itself the legally binding text.
const termsChangeSummaries: Record<string, TermsChangeSummary> = {
  "2026-12-30.3": {
    en: "The privacy policy now says that what you import from B3's Movimentação statement includes the money from fraction auctions. If you had not accepted the previous version of 30/12/2026 yet, this one also says that, for each row of the B3 spreadsheet, Fetha keeps a code computed from its data until you delete your account, and lists data Fetha already kept and did not name, such as the forex study account, imported dividends, paper and target portfolios, operation plans and lesson progress. If you had not accepted the versions of 22/12/2026 either, it also covers the chat about an operation, in which Anthropic receives the operation's data and the prices you type, and the optional web search in the chat, in which a short query written by the AI goes to Anthropic's search.",
    ptBR: "A política de privacidade passa a dizer que o que você importa do extrato de Movimentação da B3 inclui o dinheiro de leilões de fração. Se você ainda não tinha aceitado a versão anterior, de 30/12/2026, esta também diz que, de cada linha da planilha da B3, o Fetha guarda um código calculado a partir dos dados dela até você excluir a conta, e lista dados que o Fetha já guardava e não citava, como a conta de estudo de forex, os proventos importados, as carteiras simuladas e as carteiras-alvo, os planos de operação e o progresso nas lições. Se também não tinha aceitado as versões de 22/12/2026, ela trata ainda da conversa sobre uma operação, em que a Anthropic recebe os dados da operação e os preços que você digitar, e da busca na web, opcional, em que uma consulta curta escrita pela IA vai para a busca da Anthropic.",
  },
  "2026-12-30.2": {
    en: "The privacy policy now says that, for each row of the B3 spreadsheet, Fetha keeps a code computed from its data, so as not to import the same row twice. If you delete the fill, the code stays until you delete your account. If you had not accepted the previous version of 30/12/2026 yet, this one also lists data Fetha already kept and did not name, such as the forex study account, imported dividends, paper and target portfolios, operation plans and lesson progress. If you had not accepted the versions of 22/12/2026 either, it also covers the chat about an operation, in which Anthropic receives the operation's data and the prices you type, and the optional web search in the chat, in which a short query written by the AI goes to Anthropic's search.",
    ptBR: "A política de privacidade passa a dizer que, de cada linha da planilha da B3, o Fetha guarda um código calculado a partir dos dados dela, para não importar a mesma linha duas vezes. Se você excluir a execução, o código continua guardado até você excluir a conta. Se você ainda não tinha aceitado a versão anterior, de 30/12/2026, esta também lista dados que o Fetha já guardava e não citava, como a conta de estudo de forex, os proventos importados, as carteiras simuladas e as carteiras-alvo, os planos de operação e o progresso nas lições. Se também não tinha aceitado as versões de 22/12/2026, ela trata ainda da conversa sobre uma operação, em que a Anthropic recebe os dados da operação e os preços que você digitar, e da busca na web, opcional, em que uma consulta curta escrita pela IA vai para a busca da Anthropic.",
  },
  "2026-12-30.1": {
    en: "Compared with the previous version, nothing changes in how your data is used. The privacy policy now lists data Fetha already kept and did not name: the forex study account and ideas, the dividends and other income you import, paper and target portfolios, operation plans, lesson progress and a few screen preferences. It also says more precisely what the access log records. The terms of use now name every public source of reference data and where the news comes from. If you had not accepted the versions of 22/12/2026 yet, this one also covers the chat about an operation, in which Anthropic receives its legs, quantities, entry prices, dates, rules, result so far and roll history and the prices you type, and the optional web search in the chat, in which a short query written by the AI goes to Anthropic's search.",
    ptBR: "Em relação à versão anterior, nada muda no que é feito com os seus dados. A política de privacidade passa a listar dados que o Fetha já guardava e não citava: a conta de estudo e as ideias de forex, os proventos que você importa, as carteiras simuladas e as carteiras-alvo, os planos de operação, o progresso nas lições e algumas preferências de tela. Ela também diz com mais precisão o que entra no registro de acesso. Os termos de uso passam a citar todas as fontes públicas dos dados de referência e de onde vêm as notícias. Se você ainda não tinha aceitado as versões de 22/12/2026, esta também trata da conversa sobre uma operação, em que a Anthropic recebe as pernas, as quantidades, os preços de entrada, as datas, as regras, o resultado até aqui, o histórico de rolagens e os preços que você digitar, e da busca na web, opcional, em que uma consulta curta escrita pela IA vai para a busca da Anthropic.",
  },
  "2026-12-22.3": {
    en: "This version covers the optional web search in the chat: when you turn it on, a short query written by the AI goes to Anthropic's search, billed to your own Anthropic API key. Fetha refuses a query with amounts, option series or the name or e-mail of your account; it can still name the assets and people the conversation is about. The queries and the pages found are kept with the conversation until you delete it or your account. If you had not accepted the previous version yet, it also covers the chat about an operation: Anthropic receives its legs, quantities, entry prices, dates, rules, result so far and roll history, and the prices of the moment you type.",
    ptBR: "Esta versão trata da busca na web, opcional, na conversa com o Fetha: quando você a liga, uma consulta curta escrita pela IA vai para a busca da Anthropic, cobrada na sua própria chave de API da Anthropic. O Fetha recusa consultas com valores, séries de opção ou o nome ou o e-mail da sua conta; a consulta ainda pode citar os ativos e as pessoas de que a conversa trata. As consultas e as páginas encontradas ficam guardadas com a conversa até você apagar a conversa ou a sua conta. Se você ainda não tinha aceitado a versão anterior, esta também trata da conversa sobre uma operação: a Anthropic recebe as pernas, as quantidades, os preços de entrada, as datas, as regras, o resultado até aqui e o histórico de rolagens, além dos preços de agora que você digitar.",
  },
  "2026-12-22.2": {
    en: "This version covers the chat with Fetha about an operation (one you hold, are studying, Fetha suggested or you are putting together): besides your questions, Anthropic receives its legs, quantities, entry prices, dates, rules, result so far and roll history month by month, and the prices of the moment you type; never your declared capital, the value of a risk limit or any record identifier. Those prices and, for an operation you have not saved, its legs are kept with the conversation until you delete it or your account.",
    ptBR: "Esta versão trata da conversa com o Fetha sobre uma operação (uma que você mantém, está estudando, o Fetha sugeriu ou você está montando): além das suas perguntas, a Anthropic recebe as pernas, as quantidades, os preços de entrada, as datas, as regras, o resultado até aqui e o histórico de rolagens mês a mês, além dos preços de agora que você digitar; nunca o seu capital declarado, o valor de um limite de risco nem o identificador de algum registro. Esses preços e, numa operação que você não salvou, as pernas dela ficam guardados com a conversa até você apagar a conversa ou a sua conta.",
  },
  "2026-12-22.1": {
    en: "This version covers the new chat with Fetha on asset and option pages: the text you type goes to Anthropic, with the earlier questions and answers of the same conversation, the figures Fetha read and the names (never the values) of the risk limits a priced structure breaks, billed to your own Anthropic API key. Do not type personal data of anyone. Conversations are kept until you delete them or your account; a usage record with no text is kept until your account is deleted.",
    ptBR: "Esta versão trata da nova conversa com o Fetha nas páginas de ativos e de opções: o texto que você digita vai para a Anthropic, com as perguntas e respostas anteriores da mesma conversa, os números que o Fetha leu e os nomes (nunca os valores) dos limites de risco que uma estrutura calculada estoura, cobrado na sua própria chave de API da Anthropic. Não digite dados pessoais de ninguém. As conversas ficam guardadas até você apagar cada uma ou a sua conta; um registro de uso sem texto fica até a conta ser excluída.",
  },
  "2026-12-03.1": {
    en: "This version covers the opinion you can now ask Fetha for on your forex ideas: Anthropic receives, for each idea, the pair, the side, the strategy's rules, the card's prices, size and costs, the pair's reading and the backtest summary and record behind it, never your capital, your risk setting, any BRL figure or any id; the opinion is saved with a verdict on each idea, and each idea is scored when the engine scores it anyway, discarded ones included. A verdict is a model's reading of those figures, not a recommendation.",
    ptBR: "Esta versão trata da opinião que você agora pode pedir ao Fetha sobre as suas ideias de forex: a Anthropic recebe, para cada ideia, o par, o lado, as regras da estratégia, os preços, o tamanho e os custos do card, a leitura do par e o resumo e o histórico do backtest por trás dela, nunca o seu capital, a sua configuração de risco, nenhuma cifra em reais nem nenhum id; a opinião fica guardada com um veredito sobre cada ideia, e cada ideia é avaliada quando o motor já a avaliaria de qualquer forma, as descartadas também. Um veredito é a leitura de um modelo sobre esses números, não uma recomendação.",
  },
  "2026-12-02.1": {
    en: "This version covers the optional keys of the forex module under Configurações: your own Twelve Data key and OANDA token are stored encrypted, used only to fetch currency prices for the pairs you chose, never shown to you again in full, and requests made with them go out under your own account with that provider, carrying only the key and the pairs. The prices fetched stay in your own space and are deleted with the key or your account.",
    ptBR: "Esta versão trata das chaves opcionais do módulo de forex, em Configurações: sua chave da Twelve Data e seu token da OANDA ficam guardados de forma criptografada, são usados só para buscar cotações dos pares que você escolheu, nunca são mostrados a você de novo por completo, e os pedidos feitos com eles saem pela sua própria conta no provedor, levando só a chave e os pares. As cotações buscadas ficam no seu espaço e são apagadas com a chave ou com a conta.",
  },
  "2026-11-05.1": {
    en: "This version changes only the contact for requests about your data, which is now fetha@filx.app, and Fetha's address, now fetha.filx.app. Nothing else in the terms of use or the privacy policy changed.",
    ptBR: "Esta versão muda só o contato para pedidos sobre os seus dados, que agora é fetha@filx.app, e o endereço do Fetha, que agora é fetha.filx.app. Nada mais mudou nos termos de uso nem na política de privacidade.",
  },
  "2026-10-27.1": {
    en: "This version covers the research you can now ask for in Sugestões de hoje: Fetha sends Anthropic the ideas the radar found, with each lot's legs, prices, greeks and payoff and public context for the same assets (recent filings, news, how the recipes have fared) and which of your risk limits an idea would break (never the limit's value), and never your name, email, declared capital or any text you wrote; the research is saved with a verdict on each idea, and each idea is scored when it reaches its expiry, discarded ones included. A verdict is a model's reading of those figures, not a recommendation.",
    ptBR: "Esta versão trata da pesquisa que você agora pode pedir em Sugestões de hoje: o Fetha envia à Anthropic as ideias que o radar encontrou, com as pernas, os preços, as gregas e o payoff de cada lote e o contexto público dos mesmos ativos (comunicados, notícias e como as receitas se saíram) e quais dos seus limites de risco uma ideia estouraria (nunca o valor do limite), e nunca seu nome, seu e-mail, seu capital declarado nem texto escrito por você; a pesquisa fica guardada com um veredito sobre cada ideia, e cada ideia é avaliada quando chega ao vencimento, as descartadas também. Um veredito é a leitura de um modelo sobre esses números, não uma recomendação.",
  },
  "2026-10-26.1": {
    en: "This version covers the new, optional automatic archiving of suggestions you have already seen, under Configurações › Aparência: while it is on, Fetha records when each suggestion first showed on your screen, so that it leaves your Sugestões de hoje after the time you chose; while it is off, nothing is recorded, and turning it off erases what was recorded.",
    ptBR: "Esta versão trata do novo arquivamento automático, opcional, das sugestões que você já viu, em Configurações › Aparência: com ele ligado, o Fetha guarda quando cada sugestão apareceu na sua tela pela primeira vez, para que ela saia das suas Sugestões de hoje depois do tempo que você escolheu; com ele desligado, nada é guardado, e desligar apaga o que já tinha sido guardado.",
  },
  "2026-10-16.1": {
    en: "This version covers the new, optional own Anthropic API key under Configurações: it is stored encrypted, used only for the analyses you request, never shown to you again in full, and requests made with it are billed and processed under your own Anthropic account instead of Fetha's.",
    ptBR: "Esta versão trata da nova chave de API da Anthropic, opcional, em Configurações: ela fica guardada de forma criptografada, é usada só nas análises que você pedir, nunca é mostrada a você de novo por completo, e os pedidos feitos com ela são cobrados e tratados pela sua própria conta na Anthropic, não pela do Fetha.",
  },
  "2026-10-13.1": {
    en: "This version says in Fetha's own voice what it does: it suggests operations from its own rules, models and past data, and its AI analyses can end with a verdict in words; a suggestion or an analysis can be wrong, Fetha still places no orders and connects to no broker, and every decision, and every order you place at your broker, stays yours alone, as do its results.",
    ptBR: "Esta versão diz, sem rodeios, o que o Fetha faz: ele sugere operações a partir das próprias regras, dos seus modelos e de dados passados, e as análises por IA podem terminar com um veredito em palavras; uma sugestão ou uma análise pode errar, o Fetha continua sem enviar ordens e sem se conectar a corretora, e toda decisão, e toda ordem que você enviar à sua corretora, continua sendo só sua, assim como os resultados.",
  },
  "2026-10-10.1": {
    en: "This version covers the AI analyses you can now request: Anthropic joins the providers that process data on Fetha's behalf, receiving only the engine's figures for the object you ask about — including each leg's quantity and entry price for an operation you hold or are studying, and the starting capital for a backtest — and never your name, email, declared capital or any text you wrote; and an analysis is a model's reading of those figures, not a recommendation.",
    ptBR: "Esta versão trata das análises por IA que você agora pode pedir: a Anthropic passa a tratar dados em nome do Fetha, recebendo só os números do motor para o objeto analisado — incluindo a quantidade e o preço de entrada de cada perna, para uma operação que você mantém ou está estudando, e o capital inicial, para um backtest — e nunca seu nome, seu e-mail, seu capital declarado nem texto escrito por você; e uma análise é a leitura de um modelo sobre esses números, não uma recomendação.",
  },
  "2026-09-27.3": {
    en: "This version adds the full text of the terms of use and the privacy policy: what Fetha is and is not, where its market data comes from, who processes your data and in which country, how long each kind of data is kept, your rights under the LGPD and the contact fetha@miolos.app.",
    ptBR: "Esta versão traz o texto completo dos termos de uso e da política de privacidade: o que é e o que não é o Fetha, de onde vêm os dados de mercado, quem trata os seus dados e em qual país, por quanto tempo cada tipo de dado fica guardado, os seus direitos pela LGPD e o contato fetha@miolos.app.",
  },
};

// Throws rather than falling back to a blank summary: a version with no
// recorded summary is a ticket left undone, not a state the re-acceptance
// gate should ever render silently wrong (a unit test in legal-text.test.ts
// fails the same way for CURRENT_TERMS_VERSION specifically).
export function termsChangeSummaryFor(version: string): TermsChangeSummary {
  const summary = termsChangeSummaries[version];
  if (!summary) {
    throw new Error(`no terms change summary recorded for version ${version}`);
  }
  return summary;
}
