import { describe, expect, it } from "vitest";
import type { DecimalString, MinorUnits } from "@fetha/contracts";

import type { RefreshResult } from "./refresh";
import { forexScreenState, type ForexScreenInput } from "./screen-state";
import { DEFAULT_STUDY_SETTINGS } from "./study-settings";

const complete = { months: 24, complete: true };

const ready: ForexScreenInput = {
  source: "twelve_data",
  keyReadable: true,
  study: {
    ...DEFAULT_STUDY_SETTINGS,
    capitalMinor: 1000000 as MinorUnits,
    spreadPips: "1" as DecimalString,
  },
  pairs: [
    { pair: "EURUSD", hasBars: true, history: complete },
    { pair: "GBPUSD", hasBars: true, history: complete },
  ],
  refresh: { kind: "idle" },
};

function okResult(pairs: Extract<RefreshResult, { status: "ok" }>["pairs"]): RefreshResult {
  return {
    status: "ok",
    source: "twelve_data",
    pairs,
    specs: "not_offered",
    retryAfterSeconds: 60,
  };
}

describe("forexScreenState", () => {
  it("is the empty set when a ready desk has nothing to say", () => {
    expect(forexScreenState(ready)).toEqual([]);
  });

  it("is only 'no key' without a saved key, whatever else holds", () => {
    expect(
      forexScreenState({ ...ready, source: null, refresh: { kind: "running" }, pairs: [] }),
    ).toEqual([{ kind: "no_key" }]);
  });

  it("reads a refresh that found no key as 'no key'", () => {
    expect(
      forexScreenState({ ...ready, refresh: { kind: "done", result: { status: "disabled" } } }),
    ).toEqual([{ kind: "no_key" }]);
  });

  it("is only 'key unreadable' when the active key no longer opens", () => {
    expect(forexScreenState({ ...ready, keyReadable: false })).toEqual([
      { kind: "key_unreadable" },
    ]);
    expect(
      forexScreenState({
        ...ready,
        refresh: { kind: "done", result: { status: "key_unreadable", source: "twelve_data" } },
      }),
    ).toEqual([{ kind: "key_unreadable" }]);
  });

  it("names a missing capital and every pair without a spread as 'setup incomplete'", () => {
    const states = forexScreenState({
      ...ready,
      study: {
        ...ready.study,
        capitalMinor: null,
        spreadPips: null,
        pairOverrides: { GBPUSD: { spreadPips: "1.2" as DecimalString } },
      },
    });
    expect(states).toEqual([
      { kind: "setup_incomplete", capitalMissing: true, pairsWithoutSpread: ["EURUSD"] },
    ]);
  });

  it("is 'first fetch' while no pair has a cached bar", () => {
    const states = forexScreenState({
      ...ready,
      pairs: ready.pairs.map((row) => ({
        ...row,
        hasBars: false,
        history: { months: 0, complete: false },
      })),
    });
    expect(states).toEqual([{ kind: "first_fetch" }]);
  });

  it("lists each pair short of its history as 'first backfill'", () => {
    const states = forexScreenState({
      ...ready,
      pairs: [
        { pair: "EURUSD", hasBars: true, history: { months: 10, complete: false } },
        { pair: "GBPUSD", hasBars: true, history: complete },
      ],
    });
    expect(states).toEqual([{ kind: "first_backfill", pairs: [{ pair: "EURUSD", months: 10 }] }]);
  });

  it("is 'running' while the refresh is in flight, beside what else holds", () => {
    const states = forexScreenState({
      ...ready,
      study: { ...ready.study, capitalMinor: null },
      refresh: { kind: "running" },
    });
    expect(states).toEqual([
      { kind: "setup_incomplete", capitalMissing: true, pairsWithoutSpread: [] },
      { kind: "running" },
    ]);
  });

  it("is 'stopped early' with each deferred pair's reason and the retry delay", () => {
    const result = okResult([
      { pair: "EURUSD", history: complete, deferred: null, outcome: "updated", newBars: 3 },
      { pair: "GBPUSD", history: complete, deferred: "quota_minute", outcome: "deferred" },
    ]);
    expect(forexScreenState({ ...ready, refresh: { kind: "done", result } })).toEqual([
      {
        kind: "stopped_early",
        deferred: [{ pair: "GBPUSD", reason: "quota_minute" }],
        retryAfterSeconds: 60,
      },
    ]);
  });

  it("is 'error' per failed pair, beside a pair deferred in the same refresh", () => {
    const result = okResult([
      { pair: "EURUSD", history: complete, deferred: null, outcome: "failed", reason: "not_found" },
      { pair: "GBPUSD", history: complete, deferred: "quota_day", outcome: "deferred" },
    ]);
    expect(forexScreenState({ ...ready, refresh: { kind: "done", result } })).toEqual([
      {
        kind: "stopped_early",
        deferred: [{ pair: "GBPUSD", reason: "quota_day" }],
        retryAfterSeconds: 60,
      },
      { kind: "error", pairs: [{ pair: "EURUSD", reason: "not_found" }], refresh: null },
    ]);
  });

  it("is 'ideas' when at least one idea is open or new, beside everything else", () => {
    expect(forexScreenState({ ...ready, ideas: { open: 0, new: 0 } })).toEqual([]);
    expect(forexScreenState({ ...ready, ideas: { open: 1, new: 0 } })).toEqual([
      { kind: "ideas", open: 1, new: 0 },
    ]);
    expect(forexScreenState({ ...ready, ideas: { open: 0, new: 2 } })).toEqual([
      { kind: "ideas", open: 0, new: 2 },
    ]);
  });

  it("is 'record' when at least one idea was scored, beside everything else", () => {
    expect(forexScreenState({ ...ready, record: { scored: 0 } })).toEqual([]);
    expect(forexScreenState({ ...ready, record: { scored: 3 } })).toEqual([
      { kind: "record", scored: 3 },
    ]);
  });

  it("orders ideas and record together, ahead of a running or stopped refresh", () => {
    const states = forexScreenState({
      ...ready,
      ideas: { open: 1, new: 1 },
      record: { scored: 2 },
      refresh: { kind: "running" },
    });
    expect(states).toEqual([
      { kind: "ideas", open: 1, new: 1 },
      { kind: "record", scored: 2 },
      { kind: "running" },
    ]);
  });

  it("is 'error' when the refresh itself was refused or failed", () => {
    expect(
      forexScreenState({
        ...ready,
        refresh: { kind: "done", result: { status: "error", error: "rate_limited" } },
      }),
    ).toEqual([{ kind: "error", pairs: [], refresh: "rate_limited" }]);
    expect(forexScreenState({ ...ready, refresh: { kind: "failed" } })).toEqual([
      { kind: "error", pairs: [], refresh: "unavailable" },
    ]);
  });
});
