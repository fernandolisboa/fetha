import type { AnalysisFact } from "@fetha/contracts";
import { chartReadingThresholds, type ChartReadingKind, type ChartReadings } from "@fetha/engine";

import { formatQuantity } from "@/lib/format/quantity";

import {
  chartReadingItems,
  priceJumpSentence,
  rateText,
  recordFooter,
  type ChartOutcomesRecord,
  type ChartReadingItem,
} from "./sentences";
import { t } from "./strings";
import { trackRecordOf } from "./track-record";

// Cut between sentences only: a cut figure would become a trusted wrong one.
const sentencesOf = (text: string): string[] => text.split(/(?<=\.) /);

function recordFacts(kind: ChartReadingKind, outcomes: ChartOutcomesRecord): AnalysisFact {
  return {
    kind: t.record.kind[kind],
    horizons: trackRecordOf(outcomes.outcomes, kind).map((outcome) => ({
      horizon: t.record.horizon(outcome.horizon),
      times: formatQuantity(outcome.occurrences),
      ...(outcome.verdict === "insufficient_sample"
        ? { conclusion: t.record.insufficient }
        : {
            wentExpectedWay: rateText(outcome.statistics.rate),
            ordinarySession: rateText(outcome.statistics.ordinaryRate),
            conclusion: t.record.rowVerdict[outcome.verdict],
          }),
    })),
  };
}

function itemFacts(item: ChartReadingItem, outcomes: ChartOutcomesRecord | null): AnalysisFact {
  const { levels } = item;
  const sentences = levels ? [levels.intro, ...item.sentences.slice(1)] : item.sentences;
  return {
    name: item.name,
    state: t.panel.state[item.state],
    text: sentences.flatMap(sentencesOf),
    ...(levels ? { supports: levels.supports, resistances: levels.resistances } : {}),
    ...(outcomes ? { record: item.kinds.map((kind) => recordFacts(kind, outcomes)) } : {}),
  };
}

// What the chat reads of the readings panel (docs/adr/0096): the screen's own texts.
export function chartReadingFacts(
  readings: ChartReadings,
  outcomes: ChartOutcomesRecord | null,
): Record<string, AnalysisFact> {
  const items = chartReadingItems(readings);
  const jumps = readings.priceJumps.filter((jump) => jump.interrupts);
  const footer = items.length > 0 ? recordFooter(outcomes) : null;
  const facts: Record<string, AnalysisFact> = {
    readings: items.map((item) => itemFacts(item, outcomes)),
  };
  if (readings.lookback === null) {
    facts.shortHistory = t.panel.shortHistory(chartReadingThresholds.requiredSessions);
  } else if (items.length === 0) {
    facts.nothing = t.panel.nothing;
  }
  if (footer) facts.recordMeasuredOn = footer;
  if (jumps.length > 0) facts.priceJumps = jumps.map(priceJumpSentence);
  return facts;
}
