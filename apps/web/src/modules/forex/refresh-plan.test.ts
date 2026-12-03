import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { TWELVE_DATA_BASIC_LIMITS } from "./adapters/twelve-data/provider";
import { MAX_BARS_PER_REQUEST } from "./forex-data-provider";
import {
  backfillExhausted,
  forwardJoins,
  pairHistory,
  planRefresh,
  type PairState,
} from "./refresh-plan";
import type { ForexPair } from "./forex-types";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const now = new Date("2026-12-02T22:47:00Z");
const newest = new Date("2026-12-02T21:00:00Z");
// The close of the newest closed hour: where a forward window may end.
const newestClose = new Date("2026-12-02T22:00:00Z");
const capStart = new Date(now.getTime() - 730 * DAY_MS);
// The first forex hour opening at or after the cap (2024-12-02, a Monday, 22:47Z).
const firstHourInCap = new Date("2024-12-02T23:00:00Z");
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
const noUsage = { lastMinute: 0, today: 0 };

function daysAgo(days: number): Date {
  return new Date(now.getTime() - days * DAY_MS);
}

function state(pair: ForexPair, fields: Partial<Omit<PairState, "pair">> = {}): PairState {
  return { pair, latestBar: null, oldestBar: null, exhausted: false, ...fields };
}

function current(pair: ForexPair, oldestBar: Date, exhausted = false): PairState {
  return state(pair, { latestBar: newest, oldestBar, exhausted });
}

describe("planRefresh: forward requests", () => {
  it("asks a never-fetched pair for a full page and a known one only for what it misses", () => {
    const plan = planRefresh(
      [
        state("EURUSD"),
        state("GBPUSD", {
          latestBar: new Date("2026-12-02T18:00:00Z"),
          oldestBar: daysAgo(100),
        }),
      ],
      now,
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests.filter((entry) => entry.purpose === "forward")).toEqual([
      {
        pair: "EURUSD",
        purpose: "forward",
        request: { kind: "newest", count: MAX_BARS_PER_REQUEST },
      },
      { pair: "GBPUSD", purpose: "forward", request: { kind: "newest", count: 6 } },
    ]);
  });

  it("skips a pair holding the newest closed bar, and every pair over the weekend", () => {
    const plan = planRefresh(
      [current("EURUSD", daysAgo(800), true)],
      now,
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan).toEqual({ requests: [], fresh: ["EURUSD"], deferred: [] });
    const saturday = planRefresh(
      [
        state("EURUSD", {
          latestBar: new Date("2026-12-04T21:00:00Z"),
          oldestBar: daysAgo(500),
          exhausted: true,
        }),
      ],
      new Date("2026-12-05T15:00:00Z"),
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(saturday.requests).toEqual([]);
  });

  it("fetches the stalest pairs first and defers the rest past the minute's credits", () => {
    const states = pairs.map((pair, i) =>
      state(pair, {
        latestBar: new Date(newest.getTime() - (i + 1) * HOUR_MS),
        oldestBar: daysAgo(800),
        exhausted: true,
      }),
    );
    const plan = planRefresh(states, now, { lastMinute: 5, today: 10 }, TWELVE_DATA_BASIC_LIMITS);
    expect(plan.requests.map((entry) => entry.pair)).toEqual(["EURGBP", "NZDUSD", "USDBRL"]);
    expect(plan.deferred).toEqual(
      ["EURJPY", "USDCHF", "USDCAD", "AUDUSD", "USDJPY", "GBPUSD", "EURUSD"].map((pair) => ({
        pair,
        purpose: "forward",
        reason: "quota_minute",
      })),
    );
  });

  it("stops at the day's credits, and says so", () => {
    const plan = planRefresh(
      pairs.map((pair) => state(pair)),
      now,
      { lastMinute: 0, today: 798 },
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests).toHaveLength(2);
    expect(plan.deferred).toHaveLength(8);
    expect(new Set(plan.deferred.map((entry) => entry.reason))).toEqual(new Set(["quota_day"]));
  });

  it("a pair more than a page behind caught up forward from its newest hour, oldest window first", () => {
    const farBehind = daysAgo(400);
    const lessBehind = daysAgo(250);
    const plan = planRefresh(
      [
        state("EURUSD", { latestBar: farBehind, oldestBar: daysAgo(410), exhausted: true }),
        state("GBPUSD", { latestBar: lessBehind, oldestBar: daysAgo(260), exhausted: true }),
      ],
      now,
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests).toEqual([
      {
        pair: "EURUSD",
        purpose: "forward",
        request: {
          kind: "range",
          from: farBehind,
          to: new Date(farBehind.getTime() + 290 * DAY_MS),
        },
      },
      {
        pair: "GBPUSD",
        purpose: "forward",
        request: { kind: "range", from: lessBehind, to: newestClose },
      },
    ]);
  });

  it("a pair whose newest hour is past the cap fetched as new", () => {
    const plan = planRefresh(
      [state("EURUSD", { latestBar: daysAgo(800), oldestBar: daysAgo(900) })],
      now,
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests).toEqual([
      {
        pair: "EURUSD",
        purpose: "forward",
        request: { kind: "newest", count: MAX_BARS_PER_REQUEST },
      },
    ]);
  });

  it("a pair just under a page behind still asks for the newest bars it misses", () => {
    const latestBar = new Date(now.getTime() - 4000 * HOUR_MS);
    const plan = planRefresh(
      [state("EURUSD", { latestBar, oldestBar: daysAgo(800), exhausted: true })],
      now,
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests).toEqual([
      { pair: "EURUSD", purpose: "forward", request: { kind: "newest", count: 4001 } },
    ]);
  });
});

describe("planRefresh: backfill pages", () => {
  it("forward before backfill", () => {
    const plan = planRefresh(
      [current("EURUSD", daysAgo(100)), state("GBPUSD")],
      now,
      { lastMinute: 7, today: 7 },
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests).toEqual([
      {
        pair: "GBPUSD",
        purpose: "forward",
        request: { kind: "newest", count: MAX_BARS_PER_REQUEST },
      },
    ]);
    expect(plan.fresh).toEqual(["EURUSD"]);
    expect(plan.deferred).toEqual([
      { pair: "EURUSD", purpose: "backfill", reason: "quota_minute" },
    ]);
  });

  it("least history first", () => {
    const plan = planRefresh(
      [
        current("EURUSD", daysAgo(500)),
        current("GBPUSD", daysAgo(200)),
        current("USDJPY", daysAgo(300)),
      ],
      now,
      { lastMinute: 6, today: 6 },
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests.map((entry) => [entry.pair, entry.purpose])).toEqual([
      ["GBPUSD", "backfill"],
      ["USDJPY", "backfill"],
    ]);
    expect(plan.deferred).toEqual([
      { pair: "EURUSD", purpose: "backfill", reason: "quota_minute" },
    ]);
  });

  it("a window clamped to 290 days and to the 730-day cap", () => {
    const recent = daysAgo(100);
    const old = daysAgo(600);
    const plan = planRefresh(
      [current("EURUSD", recent), current("GBPUSD", old)],
      now,
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests).toEqual([
      {
        pair: "EURUSD",
        purpose: "backfill",
        request: { kind: "range", from: new Date(recent.getTime() - 290 * DAY_MS), to: recent },
      },
      {
        pair: "GBPUSD",
        purpose: "backfill",
        request: { kind: "range", from: capStart, to: old },
      },
    ]);
  });

  it("an exhausted pair skipped, and a pair that reaches the cap", () => {
    const plan = planRefresh(
      [current("EURUSD", daysAgo(100), true), current("GBPUSD", firstHourInCap)],
      now,
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan).toEqual({ requests: [], fresh: ["EURUSD", "GBPUSD"], deferred: [] });
  });

  it("a pair fetched for the first time waits for its first page before any backfill", () => {
    const plan = planRefresh([state("EURUSD")], now, noUsage, TWELVE_DATA_BASIC_LIMITS);
    expect(plan.requests.map((entry) => entry.purpose)).toEqual(["forward"]);
  });

  it("a stale pair also gets its backfill page when credits are left", () => {
    const oldest = daysAgo(100);
    const plan = planRefresh(
      [state("EURUSD", { latestBar: new Date("2026-12-02T18:00:00Z"), oldestBar: oldest })],
      now,
      noUsage,
      TWELVE_DATA_BASIC_LIMITS,
    );
    expect(plan.requests.map((entry) => entry.purpose)).toEqual(["forward", "backfill"]);
  });
});

describe("planRefresh: quota", () => {
  it("fetches every request when the provider has no quota to plan around", () => {
    const plan = planRefresh(
      pairs.map((pair) => current(pair, daysAgo(100))),
      now,
      noUsage,
      null,
    );
    expect(plan.requests).toHaveLength(pairs.length);
    expect(plan.deferred).toEqual([]);
  });

  it("never plans more requests than credits left in the minute or the day", () => {
    const stateArbitrary = fc.record({
      pair: fc.constantFrom(...pairs),
      latestDaysAgo: fc.option(fc.integer({ min: 0, max: 900 }), { nil: null }),
      historyDays: fc.integer({ min: 0, max: 900 }),
      exhausted: fc.boolean(),
    });
    fc.assert(
      fc.property(
        fc.uniqueArray(stateArbitrary, { selector: (entry) => entry.pair, maxLength: 10 }),
        fc.integer({ min: 0, max: 12 }),
        fc.integer({ min: 0, max: 900 }),
        (entries, lastMinute, today) => {
          const states = entries.map((entry) => {
            if (entry.latestDaysAgo === null) return state(entry.pair);
            const latestBar = daysAgo(entry.latestDaysAgo);
            const oldestBar = new Date(latestBar.getTime() - entry.historyDays * DAY_MS);
            return state(entry.pair, { latestBar, oldestBar, exhausted: entry.exhausted });
          });
          const plan = planRefresh(states, now, { lastMinute, today }, TWELVE_DATA_BASIC_LIMITS);
          const left = Math.max(0, Math.min(8 - lastMinute, 800 - today));
          expect(plan.requests.length).toBeLessThanOrEqual(left);
          const forwardPlanned = new Set([
            ...plan.requests.filter((entry) => entry.purpose === "forward").map((e) => e.pair),
            ...plan.deferred.filter((entry) => entry.purpose === "forward").map((e) => e.pair),
          ]);
          expect(forwardPlanned.size + plan.fresh.length).toBe(states.length);
          for (const entry of plan.requests) {
            if (entry.request.kind !== "range") continue;
            const span = entry.request.to.getTime() - entry.request.from.getTime();
            expect(span).toBeLessThanOrEqual(290 * DAY_MS);
            expect(span).toBeGreaterThan(0);
            expect(entry.request.to.getTime()).toBeLessThanOrEqual(now.getTime());
          }
        },
      ),
    );
  });
});

describe("pairHistory", () => {
  it("counts the months cached and is complete at the cap or when exhausted", () => {
    expect(pairHistory(state("EURUSD"), now)).toEqual({ months: 0, complete: false });
    expect(pairHistory(current("EURUSD", daysAgo(292)), now)).toEqual({
      months: 9,
      complete: false,
    });
    expect(pairHistory(current("EURUSD", daysAgo(292), true), now)).toEqual({
      months: 9,
      complete: true,
    });
    expect(pairHistory(current("EURUSD", firstHourInCap), now)).toEqual({
      months: 24,
      complete: true,
    });
    expect(
      pairHistory(current("EURUSD", new Date(firstHourInCap.getTime() + HOUR_MS)), now),
    ).toEqual({ months: 23, complete: false });
  });
});

describe("backfillExhausted", () => {
  const window = { kind: "range" as const, from: daysAgo(600), to: daysAgo(400) };
  const at = (date: Date) => ({ time: date.toISOString() });

  it("an empty answer exhausts the pair", () => {
    expect(backfillExhausted([], window)).toBe(true);
  });

  it("an inclusive provider answering only the window's end hour exhausts the pair", () => {
    expect(backfillExhausted([at(window.to)], window)).toBe(true);
  });

  it("an exclusive provider answering nothing before the end exhausts the pair", () => {
    expect(backfillExhausted([], window)).toBe(true);
  });

  it("any hour strictly older than the window's end is progress", () => {
    expect(
      backfillExhausted([at(new Date(window.to.getTime() - HOUR_MS)), at(window.to)], window),
    ).toBe(false);
    expect(backfillExhausted([at(new Date(window.to.getTime() - HOUR_MS))], window)).toBe(false);
  });
});

describe("forwardJoins", () => {
  const window = { kind: "range" as const, from: daysAgo(400), to: daysAgo(110) };
  const at = (date: Date) => ({ time: date.toISOString() });

  it("joins when the answer holds an hour opening within 96 hours after the window's start", () => {
    expect(forwardJoins([at(window.from)], window)).toBe(true);
    expect(forwardJoins([at(new Date(window.from.getTime() + 96 * HOUR_MS))], window)).toBe(true);
  });

  it("does not join on an empty answer or one starting later", () => {
    expect(forwardJoins([], window)).toBe(false);
    expect(forwardJoins([at(new Date(window.from.getTime() + 97 * HOUR_MS))], window)).toBe(false);
  });

  it("a pair emptied after a restart plans a newest page", () => {
    const plan = planRefresh([state("EURUSD")], now, noUsage, TWELVE_DATA_BASIC_LIMITS);
    expect(plan.requests).toEqual([
      {
        pair: "EURUSD",
        purpose: "forward",
        request: { kind: "newest", count: MAX_BARS_PER_REQUEST },
      },
    ]);
  });
});
