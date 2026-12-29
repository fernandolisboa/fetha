import type { EvaluationOutcome, EvaluationReason } from "@fetha/engine";

import { isWebEvaluationReason, type WebEvaluationReason } from "./evaluation-vocabulary";
import type { ReevaluationCounts } from "./signals-repository";

// One rendering function per web-authored reason (#133, follow-up from
// #80): `unknown_structure`, `unsatisfiable_collection`, `market_view_too_large`
// and `no_market_data` carry no user-facing parameter (the collection name
// is an internal identifier, never surfaced — the collection-neutral copy
// carries forward unchanged), `engine_error`, `catchup_clamped` and
// `entry_past_inbox_horizon` render the `detail` column's own parameter (the
// engine error code, the dropped session count, the inbox horizon). Every fragment is spliced as
// "outcome · reason" in a dense log row, so none carries its own
// punctuation or an instruction to act on — the session behind
// `market_view_too_large`/`no_market_data` sits behind the watermark and is
// never retried, so telling the reader to narrow the watchlist and try
// again would be false.
type WebReasonFormatter = (detail: string | null) => string;

const webReasonTextEn: Record<WebEvaluationReason, WebReasonFormatter> = {
  unknown_structure: () => "The strategy's structure no longer exists in the catalog",
  engine_error: (detail) => `Engine error (${detail ?? ""})`,
  catchup_clamped: (detail) => `Catch-up capped: ${detail ?? "0"} older session(s) skipped`,
  unsatisfiable_collection: () =>
    "Requires market data with no source yet for one of this strategy's indicators",
  market_view_too_large: () => "Watchlist too large to evaluate in one call",
  no_market_data: () => "No market data for the session",
  entry_past_inbox_horizon: (detail) =>
    `Kept out of the inbox: older than the last ${detail ?? ""} sessions`,
};

const webReasonTextPtBR: Record<WebEvaluationReason, WebReasonFormatter> = {
  unknown_structure: () => "A estrutura da estratégia não existe mais no catálogo",
  engine_error: (detail) => `Erro do motor (${detail ?? ""})`,
  catchup_clamped: (detail) =>
    `Atualização limitada: ${detail ?? "0"} sessão(ões) mais antiga(s) ignorada(s)`,
  unsatisfiable_collection: () =>
    "Requer dados de mercado ainda sem fonte para um dos indicadores dessa estratégia",
  market_view_too_large: () => "Watchlist grande demais para avaliar de uma vez",
  no_market_data: () => "Sem dados de mercado para a sessão",
  entry_past_inbox_horizon: (detail) =>
    `Fora da caixa de entrada: anterior às últimas ${detail ?? ""} sessões`,
};

// The engine's stable `EvaluationReason` code (#80), translated exhaustively:
// a code the engine adds without a matching entry here fails to typecheck,
// unlike the pre-#80 exact-sentence string match this replaced. `signal`
// and `conditions_not_met` map to `null`: both reasons add nothing beyond
// their own outcome label (`t.inbox.outcomes.signal` /
// `t.inbox.outcomes.conditions_not_met` already say the same thing), so a
// non-null entry here would render as a "Signal · Signal"-shaped repeat.
const reasonTextEn: Record<EvaluationReason, string | null> = {
  signal: null,
  conditions_not_met: null,
  no_candles: "No candles for this instrument and timeframe",
  no_candles_in_catch_up_window:
    "No candles in the evaluated window for this instrument and timeframe",
  entry_condition_warmup: "Entry condition needs more warm-up data",
  no_series_match: "No listed option series satisfies the strike and expiry selection",
  degenerate_strikes: "Two distinct strike ranks resolved to the same listed strike",
  no_declared_capital: "No declared capital to size against",
  unbounded_max_loss: "Cannot size: the max loss is unbounded",
  zero_units: "A unit carries no cost or risk to size against",
  unaffordable_budget: "The declared capital and fraction cannot afford one unit",
  insufficient_market_data_for_proposal:
    "Not enough market data to select strikes or price the proposal",
  exit_rule_unknown: "Cannot evaluate this operation's exit rules right now",
  profit_target_zero_base: "Profit target cannot fire: the operation's premium base is zero",
  stop_loss_zero_base: "Stop loss cannot fire: the operation's max-loss base is zero",
};

const reasonTextPtBR: Record<EvaluationReason, string | null> = {
  signal: null,
  conditions_not_met: null,
  no_candles: "Sem candles para este ativo nessa escala de tempo",
  no_candles_in_catch_up_window:
    "Sem candles no intervalo avaliado para este ativo nessa escala de tempo",
  entry_condition_warmup: "A condição de entrada precisa de mais histórico de aquecimento",
  no_series_match: "Nenhuma série de opção listada atende à seleção de strike e vencimento",
  degenerate_strikes: "Dois ranks de strike distintos resolveram para o mesmo strike listado",
  no_declared_capital: "Sem capital declarado para dimensionar",
  unbounded_max_loss: "Não dá para dimensionar: a perda máxima é ilimitada",
  zero_units: "Não há custo nem risco por unidade para dimensionar",
  unaffordable_budget: "O capital declarado, com essa fração, não cobre nem uma unidade",
  insufficient_market_data_for_proposal:
    "Dados de mercado insuficientes para selecionar strikes ou precificar a proposta",
  exit_rule_unknown: "Não é possível avaliar as regras de saída desta operação agora",
  profit_target_zero_base: "O alvo de lucro não pode disparar: a base de prêmio da operação é zero",
  stop_loss_zero_base: "O stop não pode disparar: a base de perda máxima da operação é zero",
};

// Counts stay numbers so the component can set them in tabular mono
// (DESIGN.md: every number in `--font-mono`).
export type MessageParts = readonly (string | number)[];

function summaryParts(
  lead: string,
  items: readonly (readonly [number, string])[],
  empty: string,
): MessageParts {
  const shown = items.filter(([count]) => count > 0);
  if (shown.length === 0) return [empty];
  return [
    lead,
    ...shown.flatMap(([count, label], index) => [...(index > 0 ? [", "] : []), count, ` ${label}`]),
    ".",
  ];
}

function reevaluationSummaryEn(counts: ReevaluationCounts): MessageParts {
  return summaryParts(
    "Session re-evaluated: ",
    [
      [counts.signalsRetracted, "signal(s) withdrawn"],
      [counts.signalsReplaced, "signal(s) updated"],
      [counts.signalsAdded, "new signal(s)"],
    ],
    "Session re-evaluated: only the log changed.",
  );
}

function plural(count: number, one: string, many: string): readonly [number, string] {
  return [count, count === 1 ? one : many];
}

function reevaluationSummaryPtBR(counts: ReevaluationCounts): MessageParts {
  return summaryParts(
    "Sessão reavaliada: ",
    [
      plural(counts.signalsRetracted, "sinal retirado", "sinais retirados"),
      plural(counts.signalsReplaced, "sinal atualizado", "sinais atualizados"),
      plural(counts.signalsAdded, "sinal novo", "sinais novos"),
    ],
    "Sessão reavaliada: só o log mudou.",
  );
}

const en = {
  list: {
    overline: "Strategies",
    title: "Strategies",
    newStrategy: "New strategy",
    mine: {
      title: "My strategies",
      empty: "No strategy in your catalog yet. Create one from a structure.",
      columns: { name: "Name", visibility: "Visibility", version: "Version", updatedAt: "Updated" },
      edit: "Edit",
      share: "Share",
      shareAriaLabel: (strategyName: string) => `Share ${strategyName}`,
      unshare: "Stop sharing",
      unshareAriaLabel: (strategyName: string) => `Stop sharing ${strategyName}`,
      shareError: "Couldn't update sharing. Try again.",
      active: "Active",
      archive: "Archive",
      archiveAriaLabel: (strategyName: string) => `Archive ${strategyName}`,
      archiveError: "Couldn't archive the strategy. Try again.",
    },
    shared: {
      title: "Shared by other users",
      empty: "No strategy shared yet.",
      copy: "Copy",
      copyAriaLabel: (strategyName: string) => `Copy ${strategyName}`,
      copyError: "Couldn't copy the strategy. Try again.",
      copyLimitReached:
        "You've reached the 200-strategy limit. Archive a strategy you no longer use before copying this one.",
    },
    archived: {
      title: "Archived",
      empty: "No archived strategy.",
      unarchive: "Unarchive",
      unarchiveAriaLabel: (strategyName: string) => `Unarchive ${strategyName}`,
      unarchiveError: "Couldn't unarchive the strategy. Try again.",
      unarchiveLimitReached:
        "Unarchiving this strategy would go over the 200-strategy limit. Archive another one first.",
    },
    rateLimited: "Too many changes in a row. Wait a minute and try again.",
    visibility: { private: "Private", shared: "Shared" },
  },
  editor: {
    createOverline: "New strategy",
    editOverline: "Edit strategy",
    archivedOverline: "Archived strategy",
    readOnlyTitle: "Read only",
    name: { label: "Name" },
    timeframe: { label: "Timeframe" },
    structure: { label: "Structure" },
    entry: {
      title: "Entry conditions",
      subtitle: "All conditions must hold (AND).",
      addCondition: "Add condition",
      removeCondition: "Remove condition",
      comparator: "Comparator",
      leftOperand: "First value",
      rightOperand: "Second value",
      readOnlyNotice:
        "This condition combines and/or/not in a way the editor cannot show as rows yet. It is kept unchanged.",
    },
    operand: {
      kind: "Type",
      indicatorKind: "Indicator",
      indicatorLength: "Length",
      indicatorLookback: "Lookback sessions",
      priceField: "Field",
      constantValue: "Value",
    },
    strikes: {
      title: "Strike selection",
      subtitle: "One row per strike, ranked in order.",
      addStrike: "Add strike",
      removeStrike: "Remove strike",
      kind: "Method",
      kinds: { delta: "Delta", moneyness: "Moneyness", nearest: "Nearest" },
      delta: { target: "Target delta" },
      moneyness: {
        percent: "Moneyness",
        hint: "0,05 = a strike 5% above the share price. -0,05 = 5% below.",
      },
      nearest: { price: "Reference price" },
    },
    expiry: {
      title: "Expiry window",
      min: "Minimum business days",
      max: "Maximum business days",
    },
    sizing: {
      title: "Sizing",
      kind: "Method",
      fraction: "Fraction",
      fixed_fractional: "Fixed fractional",
      fixed_risk: "Fixed risk",
      fixed_fractionalHint:
        "0,1 = up to 10% of the capital in each operation. For shares, the purchase value counts. For options, the max loss or the premium paid counts, whichever is larger.",
      fixed_riskHint:
        "0,1 = risk up to 10% of the capital in each operation. For bought shares, the risk counted is the whole purchase value, even with a stop.",
    },
    exit: {
      title: "Exit rules",
      addRule: "Add rule",
      removeRule: "Remove rule",
      kind: "Type",
      profit_target: "Profit target",
      stop_loss: "Stop loss",
      days_before_expiry: "Days before expiry",
      condition: "Condition",
      fractionOfPremium: "Fraction of the premium",
      multipleOfMaxLoss: "Multiple of the max loss",
      businessDays: "Business days",
      fractionOfPremiumHint:
        "0,5 = exit when the gain reaches 50% of what was paid or received to open.",
      multipleOfMaxLossHint:
        "0,5 = exit when the loss reaches half of the operation's max loss. For bought shares, the max loss is the whole value paid: 0,1 = exit on a 10% fall. When the max loss has no limit, the value received on opening is used instead.",
      missing: {
        rolled:
          "No exit rule. The operation only ends when it is rolled or at expiry. Add a rule to exit earlier.",
        options:
          "No exit rule. Options run to expiry and no rule closes the operation before that. Add a rule to exit earlier.",
        stock:
          "No exit rule. The shares stay bought until the backtest period ends, so the win rate stays empty. Add a rule to exit.",
      },
      missingShort: "No exit rule. See the warning under Exit rules.",
      readOnlyNotice:
        "This exit condition combines and/or/not in a way the editor cannot show as rows yet. It is kept unchanged.",
    },
    adjustments: {
      title: "Adjustments",
      subtitle: "Optional rolls to a new expiry and strikes.",
      addAdjustment: "Add adjustment",
      removeAdjustment: "Remove adjustment",
      when: "Roll when",
    },
    submit: { create: "Create strategy", save: "Save new version" },
    cancel: "Cancel",
    openStrategy: "Open the strategy to add a rule",
    invalid: "Some fields are invalid. Review the values before saving.",
    fieldInvalid: "Invalid value",
    fieldUseComma: "Use a comma for decimals, for example 0,2.",
    fieldAboveMax: (max: number) => `At most ${new Intl.NumberFormat("en-US").format(max)}`,
    errors: {
      invalid: "Some fields are invalid. Review the values before saving.",
      not_found: "This strategy no longer exists.",
      not_shared: "This strategy is not shared.",
      conflict: "Someone else just changed this strategy. Reload and try again.",
      unavailable: "Couldn't save right now. Try again in a moment.",
      version_limit:
        "This strategy has reached 100 versions. Create a new strategy to keep changing it.",
      archived: "This strategy is archived. Unarchive it to make changes.",
      rate_limited: "Too many changes in a row. Wait a minute and try again.",
      limit_reached:
        "You've reached the 200-strategy limit. Archive a strategy you no longer use to make room.",
    },
    versions: { title: "Versions", createdAt: "Created" },
    archivedBadge: "Archived",
  },
  comparators: { ">": ">", ">=": "≥", "<": "<", "<=": "≤", "==": "=", "!=": "≠" },
  priceFields: {
    open: "Open",
    high: "High",
    low: "Low",
    close: "Close",
    tradedQuantity: "Traded quantity",
  },
  indicatorKinds: {
    sma: "SMA",
    ema: "EMA",
    rsi: "RSI",
    atr: "ATR",
    iv_rank: "IV rank",
    donchian_high: "Donchian channel (high)",
    donchian_low: "Donchian channel (low)",
    bollinger_upper: "Upper Bollinger band",
    bollinger_lower: "Lower Bollinger band",
    adx: "ADX",
  },
  operandKinds: { indicator: "Indicator", price: "Price field", constant: "Constant" },
  active: {
    label: "Active",
    hint: "Evaluated every night over your watchlist.",
    error: "Couldn't update. Try again.",
  },
  inbox: {
    overline: "Signals",
    title: "Inbox",
    columns: {
      strategy: "Strategy",
      instrument: "Instrument",
      evaluatedAt: "Evaluated at",
      proposal: "Proposal",
      type: "Type",
    },
    kind: { entry: "Entry", exit: "Exit", adjust: "Adjust" },
    late: "late",
    markRead: "Mark as read",
    read: "Read",
    entryProposalLegs: (legs: number) => `${String(legs)} leg(s)`,
    entryProposalNetPremiumLabel: "net premium",
    entryProposalCostLabel: "entry cost",
    exitProposal: "Exit condition met on an open operation",
    adjustProposal: "Adjustment condition met",
    evaluationLog: {
      title: "Evaluation log",
      empty: "No evaluation recorded yet.",
      reasonText: reasonTextEn,
      webReasonText: webReasonTextEn,
      reevaluated: "re-evaluated",
      reevaluate: "Re-evaluate",
      reevaluateAriaLabel: (strategyName: string, sessionLabel: string) =>
        `Re-evaluate ${strategyName} on ${sessionLabel}`,
      reevaluation: {
        applied: reevaluationSummaryEn,
        unchanged: "Nothing changed in this session.",
        failed: "Couldn't re-evaluate this session. Nothing was changed.",
        not_found: "There is no evaluation of this strategy on this session to redo.",
        archived: "This strategy is archived. Unarchive it to re-evaluate.",
        conflict: "Another re-evaluation of this session finished first. Reload the page.",
        rate_limited: "Too many re-evaluations in a row. Wait a minute and try again.",
        generic: "Couldn't re-evaluate right now. Try again.",
      },
    },
    outcomes: {
      signal: "Signal",
      conditions_not_met: "Conditions not met",
      no_series_match: "No series match",
      degenerate_strikes: "Degenerate strikes",
      insufficient_data: "Insufficient data",
      unsizeable: "Unsizeable",
    },
  },
};

const ptBR = {
  list: {
    overline: "Estratégias",
    title: "Estratégias",
    newStrategy: "Nova estratégia",
    mine: {
      title: "Minhas estratégias",
      empty: "Nenhuma estratégia no catálogo ainda. Crie uma a partir de uma estrutura.",
      columns: {
        name: "Nome",
        visibility: "Visibilidade",
        version: "Versão",
        updatedAt: "Atualizada em",
      },
      edit: "Editar",
      share: "Compartilhar",
      shareAriaLabel: (strategyName: string) => `Compartilhar ${strategyName}`,
      unshare: "Parar de compartilhar",
      unshareAriaLabel: (strategyName: string) => `Parar de compartilhar ${strategyName}`,
      shareError: "Não foi possível atualizar o compartilhamento. Tente novamente.",
      active: "Ativa",
      archive: "Arquivar",
      archiveAriaLabel: (strategyName: string) => `Arquivar ${strategyName}`,
      archiveError: "Não foi possível arquivar a estratégia. Tente novamente.",
    },
    shared: {
      title: "Compartilhadas",
      empty: "Nenhuma estratégia compartilhada ainda.",
      copy: "Copiar",
      copyAriaLabel: (strategyName: string) => `Copiar ${strategyName}`,
      copyError: "Não foi possível copiar a estratégia. Tente novamente.",
      copyLimitReached:
        "Você chegou ao limite de 200 estratégias. Arquive uma que não usa mais antes de copiar esta.",
    },
    archived: {
      title: "Arquivadas",
      empty: "Nenhuma estratégia arquivada.",
      unarchive: "Desarquivar",
      unarchiveAriaLabel: (strategyName: string) => `Desarquivar ${strategyName}`,
      unarchiveError: "Não foi possível desarquivar a estratégia. Tente novamente.",
      unarchiveLimitReached:
        "Desarquivar esta estratégia ultrapassaria o limite de 200. Arquive outra primeiro.",
    },
    rateLimited: "Muitas alterações seguidas. Aguarde um minuto e tente de novo.",
    visibility: { private: "Privada", shared: "Compartilhada" },
  },
  editor: {
    createOverline: "Nova estratégia",
    editOverline: "Editar estratégia",
    archivedOverline: "Estratégia arquivada",
    readOnlyTitle: "Somente leitura",
    name: { label: "Nome" },
    timeframe: { label: "Escala de tempo" },
    structure: { label: "Estrutura" },
    entry: {
      title: "Condições de entrada",
      subtitle: "Todas as condições devem valer (E).",
      addCondition: "Adicionar condição",
      removeCondition: "Remover condição",
      comparator: "Comparador",
      leftOperand: "Primeiro valor",
      rightOperand: "Segundo valor",
      readOnlyNotice:
        "Essa condição combina e/ou/não de um jeito que o editor ainda não consegue mostrar em linhas. Ela é mantida sem alteração.",
    },
    operand: {
      kind: "Tipo",
      indicatorKind: "Indicador",
      indicatorLength: "Período",
      indicatorLookback: "Sessões de referência",
      priceField: "Campo",
      constantValue: "Valor",
    },
    strikes: {
      title: "Seleção de strikes",
      subtitle: "Uma linha por strike, em ordem de ranking.",
      addStrike: "Adicionar strike",
      removeStrike: "Remover strike",
      kind: "Método",
      kinds: { delta: "Delta", moneyness: "Moneyness", nearest: "Mais próximo" },
      delta: { target: "Delta alvo" },
      moneyness: {
        percent: "Moneyness",
        hint: "0,05 = strike 5% acima do preço da ação. -0,05 = 5% abaixo.",
      },
      nearest: { price: "Preço de referência" },
    },
    expiry: {
      title: "Janela de vencimento",
      min: "Mínimo de sessões",
      max: "Máximo de sessões",
    },
    sizing: {
      title: "Dimensionamento",
      kind: "Método",
      fraction: "Fração",
      fixed_fractional: "Fração fixa",
      fixed_risk: "Risco fixo",
      fixed_fractionalHint:
        "0,1 = até 10% do capital em cada operação. Em ações, conta o valor da compra. Em opções, conta a perda máxima ou o prêmio pago, o que for maior.",
      fixed_riskHint:
        "0,1 = arriscar até 10% do capital em cada operação. Em ações compradas, o risco contado é todo o valor da compra, mesmo com stop.",
    },
    exit: {
      title: "Regras de saída",
      addRule: "Adicionar regra",
      removeRule: "Remover regra",
      kind: "Tipo",
      profit_target: "Alvo de lucro",
      stop_loss: "Stop",
      days_before_expiry: "Dias antes do vencimento",
      condition: "Condição",
      fractionOfPremium: "Fração do prêmio",
      multipleOfMaxLoss: "Múltiplo da perda máxima",
      businessDays: "Dias úteis",
      fractionOfPremiumHint:
        "0,5 = sair quando o ganho chegar a 50% do que você pagou ou recebeu ao abrir.",
      multipleOfMaxLossHint:
        "0,5 = sair quando a perda chegar à metade da perda máxima da operação. Em ações compradas, a perda máxima é todo o valor pago: 0,1 = sair com queda de 10%. Quando a perda máxima não tem limite, a conta usa o valor recebido ao abrir.",
      missing: {
        rolled:
          "Sem regra de saída. A operação só termina quando é rolada ou no vencimento. Adicione uma regra para sair antes.",
        options:
          "Sem regra de saída. As opções vão até o vencimento e nenhuma regra encerra a operação antes. Adicione uma regra para sair antes.",
        stock:
          "Sem regra de saída. A ação comprada fica até o fim do período do backtest, e a taxa de acerto fica vazia. Adicione uma regra para sair.",
      },
      missingShort: "Sem regra de saída. Veja o aviso em Regras de saída.",
      readOnlyNotice:
        "Essa condição de saída combina e/ou/não de um jeito que o editor ainda não consegue mostrar em linhas. Ela é mantida sem alteração.",
    },
    adjustments: {
      title: "Ajustes",
      subtitle: "Rolls para novo vencimento e novos strikes (opcional).",
      addAdjustment: "Adicionar ajuste",
      removeAdjustment: "Remover ajuste",
      when: "Rolar quando",
    },
    submit: { create: "Criar estratégia", save: "Salvar nova versão" },
    cancel: "Cancelar",
    openStrategy: "Abrir a estratégia e criar uma regra",
    invalid: "Alguns campos estão inválidos. Revise os valores antes de salvar.",
    fieldInvalid: "Valor inválido",
    fieldUseComma: "Use vírgula para decimais, por exemplo 0,2.",
    fieldAboveMax: (max: number) => `No máximo ${new Intl.NumberFormat("pt-BR").format(max)}`,
    errors: {
      invalid: "Alguns campos estão inválidos. Revise os valores antes de salvar.",
      not_found: "Essa estratégia não existe mais.",
      not_shared: "Essa estratégia não está compartilhada.",
      conflict: "Outra pessoa alterou esta estratégia. Recarregue e tente novamente.",
      unavailable: "Não conseguimos salvar agora. Tente novamente.",
      version_limit:
        "Esta estratégia chegou a 100 versões. Crie uma nova estratégia para continuar alterando.",
      archived: "Esta estratégia está arquivada. Desarquive para fazer alterações.",
      rate_limited: "Muitas alterações seguidas. Aguarde um minuto e tente de novo.",
      limit_reached:
        "Você chegou ao limite de 200 estratégias. Arquive uma que não usa mais para liberar espaço.",
    },
    versions: { title: "Versões", createdAt: "Criada em" },
    archivedBadge: "Arquivada",
  },
  comparators: { ">": ">", ">=": "≥", "<": "<", "<=": "≤", "==": "=", "!=": "≠" },
  priceFields: {
    open: "Abertura",
    high: "Máxima",
    low: "Mínima",
    close: "Fechamento",
    tradedQuantity: "Quantidade negociada",
  },
  indicatorKinds: {
    sma: "Média móvel simples",
    ema: "Média móvel exponencial",
    rsi: "IFR",
    atr: "ATR",
    iv_rank: "Ranking de IV",
    donchian_high: "Canal de Donchian (máxima)",
    donchian_low: "Canal de Donchian (mínima)",
    bollinger_upper: "Banda de Bollinger superior",
    bollinger_lower: "Banda de Bollinger inferior",
    adx: "ADX",
  },
  operandKinds: { indicator: "Indicador", price: "Campo de preço", constant: "Constante" },
  active: {
    label: "Ativa",
    hint: "Avaliada todas as noites na sua watchlist.",
    error: "Não foi possível atualizar. Tente novamente.",
  },
  inbox: {
    overline: "Sinais",
    title: "Caixa de entrada",
    columns: {
      strategy: "Estratégia",
      instrument: "Ativo",
      evaluatedAt: "Avaliado em",
      proposal: "Proposta",
      type: "Tipo",
    },
    kind: { entry: "Entrada", exit: "Saída", adjust: "Ajuste" },
    late: "atrasado",
    markRead: "Marcar como lida",
    read: "Lida",
    entryProposalLegs: (legs: number) => `${String(legs)} ponta(s)`,
    entryProposalNetPremiumLabel: "prêmio líquido",
    entryProposalCostLabel: "custo da entrada",
    exitProposal: "Condição de saída atingida em uma operação em aberto",
    adjustProposal: "Condição de ajuste atingida",
    evaluationLog: {
      title: "Log de avaliações",
      empty: "Nenhuma avaliação registrada ainda.",
      reasonText: reasonTextPtBR,
      webReasonText: webReasonTextPtBR,
      reevaluated: "reavaliada",
      reevaluate: "Reavaliar",
      reevaluateAriaLabel: (strategyName: string, sessionLabel: string) =>
        `Reavaliar ${strategyName} em ${sessionLabel}`,
      reevaluation: {
        applied: reevaluationSummaryPtBR,
        unchanged: "Nada mudou nesta sessão.",
        failed: "Não foi possível reavaliar esta sessão. Nada foi alterado.",
        not_found: "Não há avaliação desta estratégia nesta sessão para refazer.",
        archived: "Esta estratégia está arquivada. Desarquive para reavaliar.",
        conflict: "Outra reavaliação desta sessão terminou antes. Recarregue a página.",
        rate_limited: "Muitas reavaliações seguidas. Aguarde um minuto e tente de novo.",
        generic: "Não foi possível reavaliar agora. Tente novamente.",
      },
    },
    outcomes: {
      signal: "Sinal",
      conditions_not_met: "Condições não atendidas",
      no_series_match: "Nenhuma série correspondente",
      degenerate_strikes: "Strikes degenerados",
      insufficient_data: "Dados insuficientes",
      unsizeable: "Não dimensionável",
    },
  },
} satisfies typeof en;

export const strategiesStrings = { en, ptBR } as const;

export const t = strategiesStrings.ptBR;

// Composes one evaluation log row's label: the outcome label alone, or the
// outcome label followed by whatever extra its `reason` adds — an engine
// code through `reasonText` (`null` for `signal`/`conditions_not_met`,
// which add nothing beyond their own outcome label), a web-authored code
// through `webReasonText`, fed the row's own `detail` parameter. A row with
// no `reason` at all (a pre-#80 row the 0020 backfill migration could not
// place) renders the bare outcome label (#133: `detailFor`'s exact-sentence
// fallback is gone).
export function evaluationLabel(row: {
  outcome: EvaluationOutcome;
  reason: EvaluationReason | WebEvaluationReason | null;
  detail: string | null;
}): string {
  const outcomeLabel = t.inbox.outcomes[row.outcome];
  const suffix =
    row.reason === null
      ? undefined
      : isWebEvaluationReason(row.reason)
        ? t.inbox.evaluationLog.webReasonText[row.reason](row.detail)
        : (t.inbox.evaluationLog.reasonText[row.reason] ?? undefined);
  return suffix ? `${outcomeLabel} · ${suffix}` : outcomeLabel;
}
