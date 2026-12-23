import type { AnalysisFacts, SessionDate } from "@fetha/contracts";
import type { ExpectedRange } from "@fetha/engine";

import { formatSessionDate } from "@/lib/format/date-time";
import {
  bandText,
  expectedRangePriceText,
  missingSentence,
  optionsSentences,
  recordPeriod,
  recordRows,
  outdatedSentence,
  untilDate,
  volatilityText,
  t as marketDataT,
  type ExpectedRangeSource,
} from "@/modules/market-data";

function optionsFacts(range: ExpectedRange) {
  const { options } = marketDataT.expectedRange;
  const found = optionsSentences(range);
  if (!range.implied || !found) return options.none;
  const [narrow, wide] = range.implied.bands;
  return {
    comparison: found.sentences,
    heading: options.range(range.implied.horizon),
    twoInThree: narrow ? bandText(narrow, "asset") : null,
    nineInTen: wide ? bandText(wide, "asset") : null,
    measured: options.measured,
    limit: options.notAPrice,
    impliedFrom: found.session,
  };
}

function recordFacts(range: ExpectedRange, source: ExpectedRangeSource, name: string) {
  const { record } = marketDataT.expectedRange;
  const period = recordPeriod(range, name, source);
  if (!period) return record.none[source];
  return {
    period,
    insideByHorizon: recordRows(range, source).map(({ horizon, shares }) => ({
      ahead: horizon,
      twoInThreeRange: shares?.[0] ?? record.tooFew[source],
      nineInTenRange: shares?.[1] ?? record.tooFew[source],
    })),
  };
}

// The panel's own sentences (docs/adr/0102), dated: facts are replayed to later questions.
export function expectedRangeFacts(
  range: ExpectedRange | null,
  {
    source,
    name,
    ahead,
    outdatedFrom = null,
  }: {
    source: ExpectedRangeSource;
    name: string;
    ahead: readonly SessionDate[];
    outdatedFrom?: SessionDate | null;
  },
): AnalysisFacts {
  const labels = marketDataT.expectedRange;
  if (!range) return { range: labels.notComputed };
  const { price, volatility, session } = range;
  if (price === null || volatility === null || session === null) {
    return { range: missingSentence(range, source) };
  }

  return {
    priceOf: labels.subtitle[source](formatSessionDate(session)),
    price: expectedRangePriceText(price, source),
    recentVolatility: labels.recentVolatility[source](
      volatilityText(volatility),
      formatSessionDate(session),
    ),
    ...(outdatedFrom && { trading: outdatedSentence(outdatedFrom, source) }),
    whatItIs: labels.lead[source],
    ranges: range.horizons.map(({ horizon, bands }) => {
      const [narrow, wide] = bands;
      return {
        ahead: labels.sessionsAhead[source](horizon),
        until: untilDate(horizon, ahead, source),
        twoInThree: narrow ? bandText(narrow, source) : null,
        nineInTen: wide ? bandText(wide, source) : null,
      };
    }),
    rangeMeaning: {
      twoInThree: labels.meaning[source](labels.narrow),
      nineInTen: labels.meaning[source](labels.wide),
    },
    ownRecord: recordFacts(range, source, name),
    ...(source === "asset" && { study: labels.record.study, options: optionsFacts(range) }),
    events: labels.events[source],
  };
}
