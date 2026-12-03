import { Decimal } from "decimal.js";
import type { DecimalString, ForexStrategyEvidence } from "@fetha/contracts";
import type {
  AccountMoney,
  ForexEntrySignal,
  ForexOperationPricing,
  NoteCode,
} from "@fetha/engine";

import { formatDateTime, formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";

import type { ForexBrlRisk } from "./brl-equivalent";
import type { ForexIdeaFound } from "./find-forex-ideas";
import { formatForexMoney, formatForexPrice, formatPips } from "./format";
import { indicatorText } from "./rule-text";
import { forexPairLabel, type ForexTimeframe } from "./forex-types";
import { t } from "./strings";

const c = t.card;

// docs/adr/0090 section 6: forex wording for the notes an idea's engine fixture can carry, read
// instead of `backtests/strings.ts`'s B3 copy. Any code not listed here (engine notes this
// module's strategies never produce) falls back to a generic line rather than throwing.
const NOTE_COPY: Partial<Record<NoteCode, string>> = {
  stale_price: "O preço usado é de uma sessão anterior: não há leitura mais nova.",
  no_market_price: "Sem preço de mercado para converter.",
  spread_not_modeled:
    "Spread fora da conta: os dados não têm compra e venda, e o par não tem spread configurado.",
  swap_not_modeled: "Swap não incluído: a Twelve Data não informa as taxas.",
  forex_costs_simplified:
    "Custos simplificados: sem comissão nem imposto, e o swap ignora feriados de liquidação.",
  intrabar_stop_assumed:
    "Em algum candle o preço tocou o stop e o alvo: o cálculo assumiu que o stop veio primeiro.",
  swap_rounded_to_zero: "Algum swap era pequeno demais para contar e foi arredondado a zero.",
  missing_bars: "Faltaram candles no período; a execução usou o próximo candle disponível.",
  warm_up_sessions_excluded: "O período de aquecimento da estratégia ficou fora do cálculo.",
  short_window_not_annualized: "Janela curta demais para anualizar esta métrica.",
  non_positive_equity: "O patrimônio ficou zero ou negativo em algum momento do cálculo.",
  risk_free_rate_defaulted: "Taxa livre de risco não informada: assumida como zero.",
  negative_cash: "O caixa ficou negativo em algum momento do cálculo.",
  less_than_one_effective_unit: "O tamanho calculado deu menos de uma unidade efetiva.",
};
const GENERIC_NOTE = "Nota do cálculo.";

// A canonical `DecimalString`'s own literal decimal places, since `Decimal#decimalPlaces()`
// normalizes a trailing zero away (ADR-0090's `applySignalLevel` carries the same note).
function literalDecimalPlaces(value: DecimalString): number {
  const dot = value.indexOf(".");
  return dot === -1 ? 0 : value.length - dot - 1;
}

function noteCopy(code: NoteCode): string {
  return NOTE_COPY[code] ?? GENERIC_NOTE;
}

function moneyAbs(money: AccountMoney): string {
  return formatForexMoney(Math.abs(money.minorUnits), money.currency);
}

const MARGIN_SOURCE_KEY = {
  leverage: "leverage",
  rate: "rate",
  esma_default: "esma_default",
} as const;

export type ForexIdeaCardModel = {
  title: string;
  evidence: ForexStrategyEvidence;
  strategyName: string;
  sentence: string;
  figures: {
    risk: string;
    reward: string;
    rewardToRisk: string | null;
  };
  levels: {
    entry: { price: string; note: string };
    stop: { price: string; pips: string | null };
    target: { price: string; pips: string | null } | null;
    noTargetNote: string | null;
  };
  size: {
    units: string;
    lots: string;
    margin: { required: string; leverage: string; sourceLabel: string };
  };
  costs: {
    spread: { pips: string; cost: string; sourceLabel: string } | null;
    slippagePips: string;
    swapPerNight: string | null;
    swapNotModeled: boolean;
    timeLimitLabel: string;
    timeLimitDate: string;
  };
  brl:
    | {
        status: "ok";
        amount: string;
        ptax: { rate: string; date: string } | null;
        stale: boolean;
        text: string;
      }
    | { status: "missing"; text: string }
    | { status: "not_needed" };
  details: {
    indicators: { label: string; value: string | null }[];
    notes: string[];
  };
};

function sentenceOf(
  title: string,
  pricing: ForexOperationPricing,
  signal: ForexEntrySignal,
  brlText: string | null,
  timeframe: ForexTimeframe,
  timeLimitBars: number,
): string {
  const risk = pricing.risk === null ? null : moneyAbs(pricing.risk);
  if (pricing.target !== null && pricing.reward !== null && risk !== null) {
    return c.sentenceWithTarget(
      title,
      risk,
      brlText,
      moneyAbs(pricing.reward),
      formatForexPrice(pricing.target, pricing.pipSize),
      formatForexPrice(pricing.stop ?? pricing.entry, pricing.pipSize),
    );
  }
  return c.sentenceNoTarget(
    title,
    risk ?? "",
    brlText,
    formatForexPrice(pricing.stop ?? pricing.entry, pricing.pipSize),
    c.stopVerb[signal.side === "buy" ? "buy" : "sell"],
    timeLimitBars,
    c.timeframeWord[timeframe],
  );
}

// ADR-0090 section 7 shows "PTAX 5,4300", four decimals, whatever the engine's own conversion
// step carries (`exchange_rates.rate` is `numeric(18, 8)`, so the step's price is never shorter).
const PTAX_DISPLAY_DECIMALS = 4;

// docs/adr/0090 section 7: the sentence carries only the BRL amount in its parenthesis; the PTAX
// rate, date and staleness stay on the card's own BRL line (`text`), never nested inside another
// parenthesis.
function brlModel(brl: ForexBrlRisk): ForexIdeaCardModel["brl"] {
  switch (brl.status) {
    case "not_needed":
      return { status: "not_needed" };
    case "missing":
      return { status: "missing", text: c.brl.missing };
    case "ok": {
      const amount = moneyAbs(brl.risk);
      const ptax =
        brl.rate === undefined || brl.asOf === undefined
          ? null
          : {
              rate: formatDecimal(brl.rate, PTAX_DISPLAY_DECIMALS),
              date: formatSessionDate(brl.asOf),
            };
      const text = [
        amount,
        ptax === null ? null : c.brl.ptax(ptax.rate, ptax.date),
        brl.stale ? c.brl.stale : null,
      ]
        .filter((part): part is string => part !== null)
        .join(" · ");
      return { status: "ok", amount, ptax, stale: brl.stale, text };
    }
  }
}

function marginSourceLabel(source: ForexOperationPricing["margin"]["source"]): string {
  return c.size.marginSource[MARGIN_SOURCE_KEY[source]];
}

// ADR-0090 section 6, item 5: the leverage figure as a whole number when it is one, else two
// decimals (OANDA's own rate-derived leverage is rarely whole).
function formatLeverage(value: DecimalString): string {
  const decimal = new Decimal(value);
  return formatDecimal(value, decimal.isInteger() ? 0 : 2);
}

// docs/adr/0090 section 6, items 1-6 and 8 (minus the chart): the card's display model built only
// from the idea's stored fixture and, when present, its BRL risk. Every number here is read, not
// recomputed, from `ForexOperationPricing`/`ForexEntrySignal` fields.
export function forexIdeaCardModel(
  idea: ForexIdeaFound,
  evidence: ForexStrategyEvidence,
  strategyName: string,
  brl: ForexBrlRisk,
): ForexIdeaCardModel {
  const { pricing, signal, timeLimit } = idea;
  const title = c.title(signal.side, forexPairLabel(idea.pair));
  const brlInfo = brlModel(brl);
  const brlAmount = brlInfo.status === "ok" ? brlInfo.amount : null;

  return {
    title,
    evidence,
    strategyName,
    sentence: sentenceOf(title, pricing, signal, brlAmount, idea.timeframe, timeLimit.bars),
    figures: {
      risk: pricing.risk === null ? "—" : moneyAbs(pricing.risk),
      reward: pricing.reward === null ? c.figures.noTarget : moneyAbs(pricing.reward),
      rewardToRisk: pricing.rewardToRisk === null ? null : formatDecimal(pricing.rewardToRisk, 2),
    },
    levels: {
      entry: {
        price: formatForexPrice(pricing.entry, pricing.pipSize),
        note: c.levels.entry(formatDateTime(new Date(pricing.at))),
      },
      stop: {
        price: pricing.stop === null ? "—" : formatForexPrice(pricing.stop, pricing.pipSize),
        pips: pricing.stopPips === null ? null : formatPips(pricing.stopPips),
      },
      target:
        pricing.target === null
          ? null
          : {
              price: formatForexPrice(pricing.target, pricing.pipSize),
              pips: pricing.targetPips === null ? null : formatPips(pricing.targetPips),
            },
      noTargetNote: pricing.target === null ? c.levels.noTargetExits : null,
    },
    size: {
      units: new Intl.NumberFormat("pt-BR").format(pricing.units),
      lots: formatDecimal(pricing.lots, 2),
      margin: {
        required: moneyAbs(pricing.margin.required),
        leverage: formatLeverage(pricing.margin.leverage),
        sourceLabel: marginSourceLabel(pricing.margin.source),
      },
    },
    costs: {
      spread:
        pricing.spread === null
          ? null
          : {
              pips: formatPips(pricing.spread.pips),
              cost: moneyAbs(pricing.spread.cost),
              sourceLabel: c.costs.spreadSource[pricing.spread.source],
            },
      slippagePips: formatPips(idea.slippagePips),
      swapPerNight: pricing.swapPerNight === null ? null : moneyAbs(pricing.swapPerNight),
      swapNotModeled: pricing.notes.some((note) => note.code === "swap_not_modeled"),
      timeLimitLabel: c.costs.timeLimitLabel,
      timeLimitDate: formatDateTime(new Date(timeLimit.endAt)),
    },
    brl: brlInfo,
    details: {
      indicators: signal.indicators.map((reading) => ({
        label: indicatorText(reading.indicator),
        value:
          reading.value === null
            ? null
            : formatDecimal(reading.value, literalDecimalPlaces(reading.value)),
      })),
      notes: [...new Set(pricing.notes.map((note) => noteCopy(note.code)))],
    },
  };
}
