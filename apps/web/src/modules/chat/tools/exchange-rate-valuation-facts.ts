import type { AnalysisFacts } from "@fetha/contracts";
import type { ExchangeRateValuation } from "@fetha/engine";

import { formatSessionDate } from "@/lib/format/date-time";
import {
  averageSentence,
  dollarRecordSentences,
  highestSentence,
  interestSentences,
  lagSentence,
  lowestSentence,
  marketDataStrings,
  missingValuationSentence,
  recentSentence,
  sinceStartStandsSentence,
  verdictSentence,
  type ExchangeRatePair,
} from "@/modules/market-data";

const DOLLAR_ONLY = "A Fetha mede se uma moeda está cara ou barata só para o dólar.";

const labels = marketDataStrings.ptBR.exchangeRate.valuation;

function comparisonFacts({ real, missing, date }: ExchangeRateValuation): AnalysisFacts {
  if (!real) return { comparison: missingValuationSentence(missing, date) };
  return {
    verdict: verdictSentence(real),
    basis: labels.basis,
    sinceTheRealFloated: sinceStartStandsSentence(real),
    averageSinceThen: averageSentence(real.all, real.indexMonth),
    ...(real.recent && {
      laterPeriod: recentSentence(real, "named"),
      laterPeriodAverage: averageSentence(real.recent, real.indexMonth),
    }),
    highest: highestSentence(real),
    lowest: lowestSentence(real),
    indexLag: lagSentence(real),
  };
}

// The panel's own sentences (docs/adr/0104), with every period named by its months.
export function exchangeRateValuationFacts(
  valuation: ExchangeRateValuation | null,
  pair: ExchangeRatePair,
): AnalysisFacts {
  if (pair !== "USDBRL") return { valuation: DOLLAR_ONLY };
  if (!valuation) return { valuation: labels.unavailable };
  const { date, interest, missing, thresholds } = valuation;
  const said = interest ? interestSentences(interest, thresholds.breakEvenMonths) : null;

  return {
    valuation: {
      ...(date && { priceOf: labels.subtitle(formatSessionDate(date)) }),
      ...comparisonFacts(valuation),
      // With a PTAX too old there is nothing to price, and the comparison already says so.
      ...(missing !== "rate_too_old" && {
        againstCdi: said ? Object.values(said) : labels.interest.missing,
      }),
      record: Object.values(dollarRecordSentences()),
    },
  };
}
