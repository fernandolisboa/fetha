import { tickerSchema, type RelativeStrengthReading } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { readingFixture } from "./reading.fixtures";
import { hasEnoughHistory, standingOf } from "./standing";

const at = (ticker: string, reading: RelativeStrengthReading = readingFixture()) =>
  standingOf(reading, tickerSchema.parse(ticker));

describe("standingOf", () => {
  it("places a ranked ticker among the others, with the period and the median", () => {
    expect(at("FTAA3")).toEqual({
      kind: "ranked",
      ticker: "FTAA3",
      momentum: "0.150000",
      rank: 1,
      group: "strongest",
      count: 30,
      median: "0.005000",
      from: "2025-12-01",
      to: "2026-11-23",
    });
  });

  it("names the compared ticker of the same company, ranked or excluded", () => {
    expect(at("FTAA4")).toEqual({ kind: "sibling", ticker: "FTAA4", compared: "FTAA3" });
    expect(at("FTHX4")).toEqual({ kind: "sibling", ticker: "FTHX4", compared: "FTHX3" });
  });

  it("gives the reason an excluded ticker is out", () => {
    expect(at("FTHX3")).toEqual({ kind: "excluded", ticker: "FTHX3", reason: "short_history" });
  });

  it("says a company that is not among the compared ones is not compared", () => {
    expect(at("ZZZZ3")).toEqual({ kind: "not_compared", ticker: "ZZZZ3" });
  });

  it("orders nobody with fewer than the minimum ranked", () => {
    const reading = readingFixture();
    const short = { ...reading, ranked: reading.ranked.slice(1) };

    expect(hasEnoughHistory(short)).toBe(false);
    expect(at("FTAA3", short)).toEqual({ kind: "not_enough_history", ticker: "FTAA3" });
  });

  it("orders nobody when the reading has no period or third", () => {
    const reading = readingFixture();

    expect(at("FTAA3", { ...reading, from: null })).toMatchObject({ kind: "not_enough_history" });
    const ungrouped = reading.ranked.map((row) => ({ ...row, group: null }));
    expect(at("FTAA3", { ...reading, ranked: ungrouped })).toMatchObject({
      kind: "not_enough_history",
    });
  });
});
