import type { AnalysisFacts } from "@fetha/contracts";
import type { ExchangeRateLevel, ExchangeRateReading } from "@fetha/engine";

import { formatExchangeRateBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import {
  distanceFrom,
  levelsNearestFirst,
  recordSentences,
  trendSentences,
  zonePositionSentence,
  zoneSentence,
  type ExchangeRatePair,
} from "@/modules/market-data";

const NOT_ENOUGH = "sem dados suficientes";

const NOT_COMPUTED = "não foi possível calcular";
const LEVEL = "faixa em que a cotação mudou de direção mais de uma vez, para cima ou para baixo";

// Always of the latest PTAX, whatever the period read, and said so (docs/adr/0101 section 7).
export function exchangeRateReadingFacts(
  reading: ExchangeRateReading | null,
  pair: ExchangeRatePair,
): AnalysisFacts {
  const rate = reading?.rate;
  if (!reading || !rate) return { reading: NOT_COMPUTED, record: recordSentences(pair) };

  const level = (found: ExchangeRateLevel) => ({
    rate: formatExchangeRateBRL(found.rate),
    zone: zoneSentence(found),
    turns: `${String(found.turns)} vezes`,
    lastTurn: formatSessionDate(found.lastTurn),
    test: zonePositionSentence(found, rate),
  });
  const { lookback } = reading;
  const side = (role: ExchangeRateLevel["role"]) =>
    lookback ? levelsNearestFirst(reading, role).map(level) : NOT_ENOUGH;

  return {
    readingOf: "médias, tendência e níveis da PTAX mais recente, não do período pedido",
    trend: trendSentences(reading) ?? NOT_ENOUGH,
    averages: reading.averages.map(({ length, latest }) => ({
      name: `média móvel simples de ${String(length)} cotações`,
      value: latest === null ? NOT_ENOUGH : formatExchangeRateBRL(latest),
      ptaxAgainstIt: latest === null ? null : distanceFrom(latest, rate),
    })),
    levelIs: LEVEL,
    supports: side("support"),
    resistances: side("resistance"),
    levelsReadOver: lookback ? `últimas ${String(lookback.rates)} cotações` : NOT_ENOUGH,
    record: recordSentences(pair),
  };
}
