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
    help: "With a token, bars come from OANDA with both bid and ask (the real spread), each pair's rules (pip, margin, swap), and can be drawn on charts. A demo account is enough. Opening it is your call: the CVM has warned that OANDA is not authorized to solicit clients in Brazil; here it is only a data source.",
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
      deferred: (n: number) =>
        `Left for the next minute (Twelve Data's limit): ${String(n)}. Update again in a minute.`,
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
    help: "Com o token, os candles vêm da OANDA com compra e venda (o spread real), as regras de cada par (pip, margem, swap) e podem aparecer em gráficos. Uma conta demo basta. Abrir a conta é decisão sua: a CVM já alertou que a OANDA não está autorizada a captar clientes no Brasil; aqui ela é só fonte de dados.",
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
      deferred: (n: number) =>
        `Ficaram para o próximo minuto (limite da Twelve Data): ${String(n)}. Atualize de novo daqui a um minuto.`,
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
};

export const forexStrings = { en, ptBR } as const;
export const t = forexStrings.ptBR;
