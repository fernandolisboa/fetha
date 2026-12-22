import { chartOutcomeThresholds, chartReadingThresholds } from "../../api";
import { assertDefined } from "../invariant";

// One ticker's sessions with a known return at the horizon, oldest first, and which of them were
// occurrences.
export type EdgeSample = {
  ordinary: readonly Observation[];
  occurrences: readonly Observation[];
};
export type Observation = { position: number; hit: boolean; value: number };

export type Edge = {
  rate: number;
  ordinaryRate: number;
  edge: number;
  standardError: number;
  low: number;
  high: number;
  average: number;
  ordinaryAverage: number;
};

const { bandwidthHorizons, minimumSessions, minimumWindows } = chartOutcomeThresholds;
const criticalValue = Number(chartOutcomeThresholds.criticalValue);

// The share of occurrences that went their way minus the share of ordinary sessions that did.
//
// Each occurrence is compared with its own ticker's sessions except the ones whose return falls
// inside the stretch the reading was made from: a breakout up follows a rise, so counting that
// rise as ordinary would set the bar above what the price does on its own, and random prices
// would then score below chance.
//
// Neither tickers nor nearby sessions are treated as independent. The edge is linearized into one
// term per session, summed over every ticker (so tickers moving together count once) and
// including the noise of the ordinary rate itself; the variance of their sum is Newey and West's,
// with a Bartlett window of `bandwidthHorizons` horizons, since returns over a horizon overlap
// for that long (Driscoll and Kraay 1998). That window sees only 1 - 1 / (3 x bandwidthHorizons)
// of the variance of fully overlapping returns, so the estimate is divided by it. The critical value is
// Student's t at 1.5 degrees of freedom per window the occurrences are worth, never more than the history
// holds: occurrences packed into one stretch are few observations however many they are.
//
// Null when the sample is too small to say anything (ADR-0094).
export function edgeOf(samples: readonly EdgeSample[], horizon: number): Edge | null {
  const present = samples.filter((sample) => sample.occurrences.length > 0);
  const occurrences = present.flatMap((sample) => sample.occurrences);
  const positions = present.flatMap((sample) => sample.ordinary.map((o) => o.position));
  const first = positions.reduce((a, b) => Math.min(a, b), Infinity);
  const last = positions.reduce((a, b) => Math.max(a, b), -Infinity);
  const history = last - first + 1;
  const bandwidth = bandwidthHorizons * horizon;
  const occurredAt = occurrences.map((o) => o.position);
  const windows = Math.min(effectiveWindows(occurredAt, bandwidth), history / bandwidth);
  if (new Set(occurredAt).size < minimumSessions || !(windows >= minimumWindows)) return null;

  const total = occurrences.length;
  const terms = new Array<number>(history).fill(0);
  const add = (position: number, value: number): void => {
    terms[position - first] = at(terms, position - first) + value / total;
  };
  let ordinaryRate = 0;
  let ordinaryAverage = 0;
  for (const { ordinary, occurrences: own } of present) {
    for (const occurrence of own) {
      let compared = 0;
      let hits = 0;
      let values = 0;
      for (const session of ordinary) {
        if (isReadFrom(occurrence, session, horizon)) continue;
        compared += 1;
        hits += Number(session.hit);
        values += session.value;
      }
      const expected = hits / compared;
      ordinaryRate += expected / total;
      ordinaryAverage += values / compared / total;
      add(occurrence.position, Number(occurrence.hit) - expected);
      for (const session of ordinary) {
        if (isReadFrom(occurrence, session, horizon)) continue;
        add(session.position, -(Number(session.hit) - expected) / compared);
      }
    }
  }
  const rate = rateOf(occurrences);
  const edge = rate - ordinaryRate;
  for (const { position } of occurrences) add(position, -edge);

  const standardError = Math.sqrt(bartlettVariance(terms, bandwidth));
  const margin = studentQuantile(criticalValue, 1.5 * windows) * standardError;
  return {
    rate,
    ordinaryRate,
    edge,
    standardError,
    low: edge - margin,
    high: edge + margin,
    average: averageOf(occurrences),
    ordinaryAverage,
  };
}

function isReadFrom(occurrence: Observation, session: Observation, horizon: number): boolean {
  return (
    session.position < occurrence.position &&
    session.position + horizon > occurrence.position - chartReadingThresholds.requiredSessions
  );
}

// How many windows of `length` sessions the occurrences are worth: (sum n)^2 / sum n^2 over the
// windows, each opening at the first session not covered yet. Their plain number when each holds
// as many, close to one when nearly all are in the same.
function effectiveWindows(positions: readonly number[], length: number): number {
  const counts: number[] = [];
  let end = -Infinity;
  for (const position of [...positions].sort((a, b) => a - b)) {
    if (position >= end) {
      counts.push(0);
      end = position + length;
    }
    counts.push((counts.pop() ?? 0) + 1);
  }
  return positions.length ** 2 / counts.reduce((sum, n) => sum + n ** 2, 0);
}

function at(values: readonly number[], index: number): number {
  return assertDefined(values[index], "edge-statistics: index within bounds");
}

function averageOf(observations: readonly Observation[]): number {
  return observations.reduce((sum, o) => sum + o.value, 0) / observations.length;
}

function rateOf(observations: readonly Observation[]): number {
  return observations.filter((o) => o.hit).length / observations.length;
}

function bartlettVariance(terms: readonly number[], bandwidth: number): number {
  let variance = 0;
  for (let lag = 0; lag < bandwidth; lag += 1) {
    let covariance = 0;
    for (let i = lag; i < terms.length; i += 1) covariance += at(terms, i) * at(terms, i - lag);
    variance += (lag === 0 ? 1 : 2 * (1 - lag / bandwidth)) * covariance;
  }
  return Math.max(0, variance) / (1 - 1 / (3 * bandwidthHorizons));
}

// Student's t quantile from the normal one: Abramowitz and Stegun 26.7.5.
export function studentQuantile(z: number, degrees: number): number {
  return (
    z +
    (z ** 3 + z) / (4 * degrees) +
    (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * degrees ** 2) +
    (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * degrees ** 3) +
    (79 * z ** 9 + 776 * z ** 7 + 1482 * z ** 5 - 1920 * z ** 3 - 945 * z) / (92160 * degrees ** 4)
  );
}
