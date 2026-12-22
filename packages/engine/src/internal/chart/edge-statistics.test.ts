import { describe, expect, it } from "vitest";
import { edgeOf, studentQuantile, type EdgeSample, type Observation } from "./edge-statistics";

// Deterministic and aperiodic enough for the terms to have a variance at every lag.
const isHit = (position: number, shift = 0): boolean => ((position + shift) * 7919) % 101 < 53;

const observations = (positions: number[], shift = 0): Observation[] =>
  positions.map((position) => ({
    position,
    hit: isHit(position, shift),
    value: isHit(position, shift) ? 0.02 : -0.01,
  }));

const range = (from: number, count: number, step = 1): number[] =>
  Array.from({ length: count }, (_, i) => from + i * step);

const sampleOf = (sessions: number[], occurrences: number[], shift = 0): EdgeSample => ({
  ordinary: observations(sessions, shift),
  occurrences: observations(occurrences, shift),
});

const share = (observed: Observation[]): number =>
  observed.filter((o) => o.hit).length / observed.length;

const every = <T>(step: number, items: T[]): T[] => items.filter((_, i) => i % step === 0);

describe("edgeOf", () => {
  const horizon = 5;
  const sessions = range(200, 400);
  const occurrences = range(210, 40, 9);

  it("compares each occurrence with the ticker's sessions its reading was not made from", () => {
    const sample = sampleOf(sessions, occurrences);
    const expected = occurrences.map((occurrence) =>
      share(
        sample.ordinary.filter(
          (o) => o.position >= occurrence || o.position + 5 <= occurrence - 175,
        ),
      ),
    );
    const edge = edgeOf([sample], horizon);
    expect(edge?.rate).toBeCloseTo(share([...sample.occurrences]), 12);
    expect(edge?.ordinaryRate).toBeCloseTo(expected.reduce((a, b) => a + b, 0) / 40, 12);
    expect(edge?.edge).toBeCloseTo((edge?.rate ?? 0) - (edge?.ordinaryRate ?? 0), 12);
  });

  it("averages returns over the same sessions as rates", () => {
    const edge = edgeOf([sampleOf(sessions, occurrences)], horizon);
    // A hit returns 0.02 and a miss -0.01, so each average is 0.03 x rate - 0.01.
    expect(edge?.average).toBeCloseTo(0.03 * (edge?.rate ?? 0) - 0.01, 12);
    expect(edge?.ordinaryAverage).toBeCloseTo(0.03 * (edge?.ordinaryRate ?? 0) - 0.01, 12);
  });

  it("weighs each ticker's ordinary rate by its share of the occurrences", () => {
    const always = range(200, 400).map((position) => ({ position, hit: true, value: 0.01 }));
    const never = always.map((o) => ({ ...o, hit: false, value: -0.01 }));
    const edge = edgeOf(
      [
        { ordinary: always, occurrences: every(5, always).slice(0, 30) },
        { ordinary: never, occurrences: every(5, never).slice(0, 10) },
        { ordinary: never, occurrences: [] },
      ],
      horizon,
    );
    expect(edge?.rate).toBe(0.75);
    expect(edge?.ordinaryRate).toBeCloseTo(0.75, 12);
    expect(edge?.ordinaryAverage).toBeCloseTo(0.005, 12);
  });

  it("takes its standard error from the Bartlett-weighted autocovariance of its session terms, over the 8/9 of it the window sees", () => {
    // Occurrences every third session from the first, none excluded but the sessions before each.
    const ordinary = observations(sessions);
    const own = ordinary.filter((_, i) => i < 90 && i % 3 === 0);
    const edge = edgeOf([{ ordinary, occurrences: own }], horizon);
    const compared = own.map((occurrence) =>
      ordinary.filter((o) => o.position >= occurrence.position),
    );
    const terms = ordinary.map((session) => {
      const i = own.indexOf(session);
      const asOccurrence =
        i === -1 ? 0 : Number(session.hit) - share(compared[i] ?? []) - (edge?.edge ?? 0);
      const asOrdinary = compared
        .filter((set) => set.includes(session))
        .reduce((sum, set) => sum + (Number(session.hit) - share(set)) / set.length, 0);
      return (asOccurrence - asOrdinary) / 30;
    });
    const variance = terms.reduce(
      (sum, a, i) =>
        sum + terms.reduce((s, b, j) => s + a * b * Math.max(0, 1 - Math.abs(i - j) / 15), 0),
      0,
    );
    expect(edge?.standardError).toBeCloseTo(Math.sqrt(variance / (8 / 9)), 12);
  });

  it("puts the interval a Student quantile of 3.143980 at 1.5 degrees per window the occurrences are worth around the edge", () => {
    const edge = edgeOf([sampleOf(sessions, occurrences)], horizon);
    // Nine sessions apart, two occurrences fit in each window of 15: 20 windows.
    const margin = studentQuantile(3.14398, 1.5 * 20) * (edge?.standardError ?? 0);
    expect((edge?.high ?? 0) - (edge?.edge ?? 0)).toBeCloseTo(margin, 12);
    expect((edge?.edge ?? 0) - (edge?.low ?? 0)).toBeCloseTo(margin, 12);
  });

  it("gains no certainty from a second ticker that moves exactly like the first", () => {
    const sample = sampleOf(sessions, occurrences);
    const one = edgeOf([sample], horizon);
    const two = edgeOf([sample, sample], horizon);
    expect(two?.edge).toBeCloseTo(one?.edge ?? 0, 12);
    expect(two?.standardError).toBeCloseTo(one?.standardError ?? 0, 12);
  });

  it("gains certainty from a ticker that moves on its own", () => {
    const one = edgeOf([sampleOf(sessions, occurrences)], horizon);
    const two = edgeOf(
      [sampleOf(sessions, occurrences), sampleOf(sessions, occurrences, 37)],
      horizon,
    );
    expect(two?.standardError).toBeLessThan(one?.standardError ?? 0);
  });

  it("needs 30 distinct sessions with an occurrence, however many tickers share them", () => {
    const shared = (count: number) => {
      const sample = sampleOf(sessions, range(210, count, 9));
      return edgeOf([sample, sample, sample], horizon);
    };
    expect(shared(29)).toBeNull();
    expect(shared(30)).not.toBeNull();
    expect(edgeOf([], horizon)).toBeNull();
  });

  it("needs the occurrences spread over five separate windows of three horizons", () => {
    const clusters = (count: number, each: number) =>
      Array.from({ length: count }, (_, i) => range(210 + i * 50, each)).flat();
    expect(edgeOf([sampleOf(sessions, clusters(4, 12))], horizon)).toBeNull();
    expect(edgeOf([sampleOf(sessions, clusters(5, 6))], horizon)).not.toBeNull();
  });

  it("does not take a few stray occurrences beside one cluster for separate windows", () => {
    const stray = Array.from({ length: 6 }, (_, i) => 300 + i * 40);
    const cluster = range(210, 15);
    const tickers = Array.from({ length: 6 }, () => sampleOf(sessions, cluster));
    const spread = sampleOf(sessions, [...cluster, ...stray, ...range(541, 10)]);
    expect(edgeOf([...tickers, spread], horizon)).toBeNull();
    expect(edgeOf([sampleOf(sessions, range(210, 40, 9))], horizon)).not.toBeNull();
  });

  it("needs a history of five such windows", () => {
    const occurred = Array.from({ length: 5 }, (_, i) => range(200 + i * 15, 6)).flat();
    const over = (length: number) => edgeOf([sampleOf(range(200, length), occurred)], horizon);
    expect(over(74)).toBeNull();
    expect(over(75)).not.toBeNull();
  });
});

describe("studentQuantile", () => {
  // Student's t tables: 97.5% at 10 and 30 degrees, 99.95% at 15 and 60.
  it.each([
    [1.959964, 10, 2.2281],
    [1.959964, 30, 2.0423],
    [3.290527, 15, 4.0728],
    [3.290527, 60, 3.4602],
  ])("turns %f into the quantile at %i degrees", (z, degrees, expected) => {
    expect(studentQuantile(z, degrees)).toBeCloseTo(expected, 2);
  });
});
