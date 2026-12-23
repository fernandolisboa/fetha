import type { RelativeStrengthReading, SessionDate, Ticker } from "@fetha/contracts";
import {
  relativeStrengthThresholds,
  type RelativeStrengthExclusion,
  type RelativeStrengthGroup,
} from "@fetha/engine";

type DecimalValue = RelativeStrengthReading["ranked"][number]["momentum"];

export type Standing =
  | {
      kind: "ranked";
      ticker: Ticker;
      momentum: DecimalValue;
      rank: number;
      group: RelativeStrengthGroup;
      count: number;
      median: DecimalValue;
      from: SessionDate;
      to: SessionDate;
    }
  | { kind: "sibling"; ticker: Ticker; compared: Ticker }
  | { kind: "excluded"; ticker: Ticker; reason: RelativeStrengthExclusion }
  | { kind: "not_compared"; ticker: Ticker }
  | { kind: "not_enough_history"; ticker: Ticker };

export function hasEnoughHistory(reading: RelativeStrengthReading): boolean {
  return reading.ranked.length >= relativeStrengthThresholds.minimumRanked;
}

const companyOf = (ticker: Ticker): string => ticker.slice(0, 4);

export function standingOf(reading: RelativeStrengthReading, ticker: Ticker): Standing {
  const { from, to, median } = reading;
  if (!hasEnoughHistory(reading)) return { kind: "not_enough_history", ticker };
  const row = reading.ranked.find((entry) => entry.ticker === ticker);
  if (row) {
    if (row.group === null || from === null || to === null || median === null) {
      return { kind: "not_enough_history", ticker };
    }
    const { momentum, rank, group } = row;
    const count = reading.ranked.length;
    return { kind: "ranked", ticker, momentum, rank, group, count, median, from, to };
  }
  const excluded = reading.excluded.find((entry) => entry.ticker === ticker);
  if (excluded) return { kind: "excluded", ticker, reason: excluded.reason };
  const sibling = [...reading.ranked, ...reading.excluded].find(
    (entry) => companyOf(entry.ticker) === companyOf(ticker),
  );
  if (sibling) return { kind: "sibling", ticker, compared: sibling.ticker };
  return { kind: "not_compared", ticker };
}
