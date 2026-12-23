import { Decimal } from "decimal.js";
import type { DecimalString, RelativeStrengthReading } from "@fetha/contracts";
import { relativeStrengthThresholds, type RelativeStrengthGroup } from "@fetha/engine";

import { formatSessionDate } from "@/lib/format/date-time";
import { VOLUME_WINDOW_SESSIONS } from "@/modules/market-data";

import { RELATIVE_STRENGTH_COMPANIES, relativeStrengthRecord } from "./record";
import type { Standing } from "./standing";
import { t, type Movement } from "./strings";

const MINUS_SIGN = "−";

const oneDecimal = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function percentOf(fraction: DecimalString): Decimal {
  return new Decimal(fraction).times(100).toDecimalPlaces(1);
}

function movementOf(fraction: DecimalString): { movement: Movement; percent: string } {
  const value = percentOf(fraction);
  const movement = value.isZero() ? "unchanged" : value.isNegative() ? "fell" : "rose";
  return { movement, percent: `${oneDecimal.format(value.abs().toNumber())}%` };
}

export function signedReturnText(fraction: DecimalString): string {
  const { movement, percent } = movementOf(fraction);
  return `${{ rose: "+", fell: MINUS_SIGN, unchanged: "" }[movement]}${percent}`;
}

export function standingSentences(standing: Standing): string[] {
  switch (standing.kind) {
    case "ranked": {
      const own = movementOf(standing.momentum);
      const median = movementOf(standing.median);
      return [
        t.moved(
          standing.ticker,
          own.movement,
          own.percent,
          formatSessionDate(standing.from),
          formatSessionDate(standing.to),
        ),
        t.place(standing.rank, standing.count, standing.group),
        t.median(median.movement, median.percent),
      ];
    }
    case "sibling":
      return [t.sibling(standing.compared)];
    case "excluded":
      return [t.excluded(standing.ticker, t.reasons[standing.reason])];
    case "not_compared":
      return [t.notCompared(standing.ticker, RELATIVE_STRENGTH_COMPANIES)];
    case "not_enough_history":
      return [t.notEnoughHistory];
  }
}

// The one-stock sentence speaks of the third the stock is in; the strongest third's otherwise.
export function recordSentences(group: RelativeStrengthGroup | null): string[] {
  const { record } = t;
  const [first, second] = relativeStrengthRecord.failureYears;
  return [
    record.groups(
      relativeStrengthRecord.fromYear,
      relativeStrengthRecord.toYear,
      relativeStrengthRecord.strongestEdgePoints,
      relativeStrengthRecord.weakestEdgePoints,
    ),
    group === "weakest"
      ? record.oneStockWeakest(relativeStrengthRecord.weakestBeatShare)
      : record.oneStockStrongest(relativeStrengthRecord.strongestBeatShare),
    record.failure(first, second),
    record.recent(relativeStrengthRecord.recentYear),
  ];
}

export function howSentences(): string[] {
  return t.how(
    relativeStrengthThresholds.formationSessions,
    relativeStrengthThresholds.skippedSessions,
    VOLUME_WINDOW_SESSIONS,
    RELATIVE_STRENGTH_COMPANIES,
  );
}

export function rankingHeader(reading: RelativeStrengthReading): string {
  return t.tab.session(formatSessionDate(reading.session), reading.ranked.length);
}
