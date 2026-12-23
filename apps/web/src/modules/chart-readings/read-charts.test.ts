import { describe, expect, it, vi } from "vitest";

import type { Database } from "@/db/client";

let clock = 0;
const saved: string[] = [];
const pending = ["AAAA3", "BBBB3", "CCCC3", "DDDD3"];

vi.mock("@/modules/market-data", () => ({
  buildChartReadingView: () => Promise.resolve({}),
  buildChartOutcomesView: () => Promise.resolve({}),
  isMarketIndex: () => false,
  mostTradedTickers: () => Promise.resolve([]),
  tradingSessionForDate: () => Promise.resolve({ close: "2026-12-21T21:00:00.000Z" }),
}));
vi.mock("@/modules/watchlist", () => ({ watchedTickersOfAnyUser: () => Promise.resolve(pending) }));
vi.mock("@fetha/engine", () => ({
  engine: {
    chartReadings: () => {
      clock += 25_000;
      return Promise.resolve({ ok: true, value: {} });
    },
  },
}));
vi.mock("./chart-readings-repository", () => ({
  seedReadings: () => Promise.resolve(),
  deleteReadingsBefore: () => Promise.resolve(),
  pendingTickers: () => Promise.resolve(pending.filter((ticker) => !saved.includes(ticker))),
  saveReading: (_db: unknown, ticker: string) => {
    saved.push(ticker);
    return Promise.resolve();
  },
  hasOutcomes: () => Promise.resolve(true),
  saveOutcomes: () => Promise.resolve(),
}));

const { readCharts } = await import("./read-charts");

describe("readCharts' own budget", () => {
  it.each([
    ["no deadline", undefined, 3],
    ["a later deadline", 500_000, 3],
    ["a sooner deadline", 30_000, 2],
  ])("stops reading after 60 s or at the deadline, with %s", async (_name, deadlineAt, read) => {
    clock = 0;
    saved.length = 0;

    const result = await readCharts({} as unknown as Database, {
      session: "2026-12-21",
      deadlineAt,
      now: () => clock,
    });

    expect(result).toMatchObject({
      status: "pending",
      readThisRun: read,
      pending: pending.length - read,
    });
  });
});
