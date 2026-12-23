import { decimalStringSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { closingChainExpiries, openingExpiry, rungsAround } from "./closing-chain";
import type { TradedSeriesRow } from "./repositories/option-repository";

const spot = decimalStringSchema.parse("40.80");

function traded(
  right: "call" | "put",
  strike: string,
  overrides: Partial<TradedSeriesRow> = {},
): TradedSeriesRow {
  return {
    ticker: `PETR${right === "call" ? "A" : "M"}${strike.replace(".", "")}`,
    right,
    strike,
    expiry: "2027-01-15",
    close: "1.23",
    trades: 10,
    ...overrides,
  };
}

function weekdays(from: string, to: string, skip: string[] = []) {
  const sessions: { date: string; open: Date; close: Date }[] = [];
  const cursor = new Date(`${from}T00:00:00.000Z`);
  while (cursor.toISOString().slice(0, 10) <= to) {
    const date = cursor.toISOString().slice(0, 10);
    if (![0, 6].includes(cursor.getUTCDay()) && !skip.includes(date)) {
      sessions.push({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      });
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return sessions;
}

describe("rungsAround", () => {
  it("pairs the call and the put of a strike and leaves the side that did not trade empty", () => {
    const rungs = rungsAround(
      [traded("call", "40.00"), traded("put", "40.00"), traded("call", "41.00")],
      spot,
    );
    expect(rungs.map(({ strike, call, put }) => [strike, call?.ticker, put?.ticker])).toEqual([
      ["40.00", "PETRA4000", "PETRM4000"],
      ["41.00", "PETRA4100", undefined],
    ]);
  });

  it("orders strikes by value, not as text", () => {
    const rungs = rungsAround([traded("call", "100.00"), traded("call", "9.50")], spot);
    expect(rungs.map(({ strike }) => strike)).toEqual(["9.50", "100.00"]);
  });

  it("marks only the strike nearest the close, the lower one on a tie", () => {
    const rungs = rungsAround(
      [traded("call", "39.80"), traded("call", "41.80"), traded("call", "43.00")],
      spot,
    );
    expect(rungs.map(({ nearest }) => nearest)).toEqual([true, false, false]);
  });

  it("keeps four strikes on each side of the nearest", () => {
    const strikes = Array.from({ length: 21 }, (_, index) => `${String(31 + index)}.00`);
    const rungs = rungsAround(
      strikes.map((strike) => traded("put", strike)),
      spot,
    );
    expect(rungs.map(({ strike }) => strike)).toEqual([
      "37.00",
      "38.00",
      "39.00",
      "40.00",
      "41.00",
      "42.00",
      "43.00",
      "44.00",
      "45.00",
    ]);
    expect(rungs.find(({ nearest }) => nearest)?.strike).toBe("41.00");
  });

  it("stands for a strike listed twice with the series that traded most", () => {
    const rungs = rungsAround(
      [
        traded("call", "41.00", { ticker: "PETRA410", trades: 3 }),
        traded("call", "41.00", { ticker: "PETRA411E", trades: 90 }),
      ],
      spot,
    );
    expect(rungs).toHaveLength(1);
    expect(rungs[0]?.call?.ticker).toBe("PETRA411E");
  });
});

describe("closingChainExpiries", () => {
  const now = new Date("2026-12-23T12:00:00.000Z");
  const sessions = weekdays("2026-12-22", "2027-12-31", ["2026-12-25", "2027-01-01"]);

  it("keeps monthly expiries and counts the sessions after the chain's own", () => {
    const expiries = closingChainExpiries(
      [
        traded("call", "41.00", { expiry: "2027-01-08" }),
        traded("call", "41.00", { expiry: "2027-02-19" }),
        traded("call", "41.00", { expiry: "2027-01-15" }),
      ],
      sessions,
      spot,
      now,
    );
    expect(expiries.map(({ expiry, sessionsAhead }) => [expiry, sessionsAhead])).toEqual([
      ["2027-01-15", 16],
      ["2027-02-19", 41],
    ]);
  });

  it("drops an expiry whose session has already closed", () => {
    const expiries = closingChainExpiries(
      [traded("call", "41.00"), traded("call", "41.00", { expiry: "2027-02-19" })],
      sessions,
      spot,
      new Date("2027-01-15T20:30:00.000Z"),
    );
    expect(expiries.map(({ expiry }) => expiry)).toEqual(["2027-02-19"]);
  });

  it("offers at most six", () => {
    const thirdFridays = [
      "2027-01-15",
      "2027-02-19",
      "2027-03-19",
      "2027-04-16",
      "2027-05-21",
      "2027-06-18",
      "2027-07-16",
    ];
    const expiries = closingChainExpiries(
      thirdFridays.map((expiry) => traded("call", "41.00", { expiry })),
      sessions,
      spot,
      now,
    );
    expect(expiries.map(({ expiry }) => expiry)).toEqual(thirdFridays.slice(0, 6));
  });

  it("opens on the first expiry with enough sessions left, else the furthest", () => {
    const expiries = closingChainExpiries(
      [traded("call", "41.00"), traded("call", "41.00", { expiry: "2027-02-19" })],
      sessions,
      spot,
      now,
    );
    expect(openingExpiry(expiries, 10)).toBe("2027-01-15");
    expect(openingExpiry(expiries, 20)).toBe("2027-02-19");
    expect(openingExpiry(expiries, 50)).toBe("2027-02-19");
    expect(openingExpiry([], 20)).toBeUndefined();
  });
});
