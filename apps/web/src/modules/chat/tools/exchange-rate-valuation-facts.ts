import type { AnalysisFacts } from "@fetha/contracts";
import type { ExchangeRateValuation } from "@fetha/engine";

import { formatSessionDate } from "@/lib/format/date-time";
import {
  averageSentence,
  dollarRecordParagraphs,
  highestSentence,
  interestSentences,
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

function comparisonFacts({ real, missing }: ExchangeRateValuation): AnalysisFacts {
  if (!real) return { comparison: missingValuationSentence(missing) };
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
  };
}

// The panel's own sentences (docs/adr/0104), with every period named by its months.
export function exchangeRateValuationFacts(
  valuation: ExchangeRateValuation | null,
  pair: ExchangeRatePair,
): AnalysisFacts {
  if (pair !== "USDBRL") return { valuation: DOLLAR_ONLY };
  if (!valuation) return { valuation: labels.unavailable };
  const { date, interest, thresholds } = valuation;
  const said = interest ? interestSentences(interest, thresholds.breakEvenMonths) : null;

  return {
    valuation: {
      ...(date && { priceOf: labels.subtitle(formatSessionDate(date)) }),
      ...comparisonFacts(valuation),
      againstCdi: said ? Object.values(said) : labels.interest.missing,
      record: dollarRecordParagraphs(thresholds.breakEvenMonths).flat(),
    },
  };
}
