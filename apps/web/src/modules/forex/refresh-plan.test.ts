import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { TWELVE_DATA_BASIC_LIMITS } from "./adapters/twelve-data/provider";
import { MAX_BARS_PER_REQUEST } from "./forex-data-provider";
import { planRefresh } from "./refresh-plan";
import type { ForexPair } from "./forex-types";

const now = new Date("2026-12-02T22:47:00Z");
const newest = new Date("2026-12-02T21:00:00Z");
const pairs: ForexPair[] = [
  "EURUSD",
  "GBPUSD",
  "USDJPY",
  "AUDUSD",
  "USDCAD",
  "USDCHF",
  "EURJPY",
  "USDBRL",
  "NZDUSD",
  "EURGBP",
];

describe("planRefresh", () => {
  it("asks a never-fetched pair for a full page and a known one only for what it misses", () => {
    const plan = planRefresh(
      [
        { pair: "EURUSD", latestBar: null },
        { pair: "GBPUSD", latestBar: new Date("2026-12-02T18:00:00Z") },
      ],
      now,
      { lastMinute: 0, today: 0 },
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.fetch).toEqual([
      { pair: "EURUSD", bars: MAX_BARS_PER_REQUEST },
      { pair: "GBPUSD", bars: 6 },
    ]);
  });

  it("skips a pair holding the newest closed bar, and every pair over the weekend", () => {
    const plan = planRefresh(
      [{ pair: "EURUSD", latestBar: newest }],
      now,
      { lastMinute: 0, today: 0 },
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan).toEqual({ fetch: [], fresh: ["EURUSD"], deferred: [] });
    const saturday = planRefresh(
      [{ pair: "EURUSD", latestBar: new Date("2026-12-04T21:00:00Z") }],
      new Date("2026-12-05T15:00:00Z"),
      { lastMinute: 0, today: 0 },
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(saturday.fetch).toEqual([]);
  });

  it("fetches the stalest pairs first and defers the rest past the minute's credits", () => {
    const states = pairs.map((pair, i) => ({
      pair,
      latestBar: new Date(newest.getTime() - (i + 1) * 3_600_000),
    }));
    const plan = planRefresh(states, now, { lastMinute: 5, today: 10 }, TWELVE_DATA_BASIC_LIMITS);
    expect(plan.fetch.map((entry) => entry.pair)).toEqual(["EURGBP", "NZDUSD", "USDBRL"]);
    expect(plan.deferred).toEqual([
      "EURJPY",
      "USDCHF",
      "USDCAD",
      "AUDUSD",
      "USDJPY",
      "GBPUSD",
      "EURUSD",
    ]);
  });

  it("stops at the day's credits", () => {
    const plan = planRefresh(
      pairs.map((pair) => ({ pair, latestBar: null })),
      now,
      { lastMinute: 0, today: 798 },
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.fetch).toHaveLength(2);
    expect(plan.deferred).toHaveLength(8);
  });

  it("fetches every stale pair when the provider has no quota to plan around", () => {
    const plan = planRefresh(
      pairs.map((pair) => ({ pair, latestBar: null })),
      now,
      { lastMinute: 0, today: 0 },
      null,
    );
    expect(plan.fetch).toHaveLength(pairs.length);
  });

  it("never plans more than the credits left in the minute or the day", () => {
    fc.assert(
      fc.property(
        fc.subarray(pairs),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 0, max: 900 }),
        fc.date({
          min: new Date("2026-01-01T00:00:00Z"),
          max: new Date("2027-01-01T00:00:00Z"),
          noInvalidDate: true,
        }),
        (subset, lastMinute, today, at) => {
          const plan = planRefresh(
            subset.map((pair) => ({ pair, latestBar: null })),
            at,
            { lastMinute, today },
            TWELVE_DATA_BASIC_LIMITS,
          );
          const left = Math.max(0, Math.min(8 - lastMinute, 800 - today));
          expect(plan.fetch.length).toBeLessThanOrEqual(left);
          expect(plan.fetch.length + plan.deferred.length + plan.fresh.length).toBe(subset.length);
        },
      ),
    );
  });
});
