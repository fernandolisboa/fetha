import { forexBacktestSummarySchema, type ForexBacktestSummary } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import {
  forexStrategyHasOwnTimeExit,
  forexSummaryCardState,
  forexSummaryFigures,
  forexSummaryNoteLines,
  forexSummaryQueueFrom,
} from "./forex-summary-model";
import type { ForexSummaryEntry } from "./queries";
import { forexStrategyById } from "./strategy-catalog";
import type { StoredForexBacktestSummary } from "./forex-backtest-summaries-repository";

const fixture: ForexBacktestSummary = forexBacktestSummarySchema.parse({
  period: { from: "2025-01-12", to: "2026-12-02" },
  dataThrough: "2026-12-02T22:00:00.000Z",
  config: {
    capitalMinor: 1_000_000,
    currency: "USD",
    fraction: "0.02",
    spreadPips: "1",
    slippagePips: "0.5",
    swapRatesGiven: true,
  },
  metrics: {
    sessions: 480,
    operations: 12,
    totalReturn: "0.1065",
    cagr: "0.1065",
    maxDrawdown: "0.0821",
    sharpe: "1.34",
    winRate: "0.4167",
    profitFactor: "1.8",
    exposure: "0.6",
    stopOuts: 2,
    spread: { currency: "USD", minorUnits: 12_00 },
    slippage: { currency: "USD", minorUnits: 300 },
    swap: { currency: "USD", minorUnits: -450 },
  },
  walkForward: [
    {
      from: "2025-01-12",
      to: "2025-07-10",
      metrics: {
        sessions: 130,
        operations: 4,
        totalReturn: "0.04",
        cagr: "0.08",
        maxDrawdown: "0.03",
        sharpe: "1.1",
        winRate: "0.5",
        profitFactor: "1.5",
        exposure: "0.5",
        stopOuts: 1,
        spread: { currency: "USD", minorUnits: 400 },
        slippage: { currency: "USD", minorUnits: 100 },
        swap: { currency: "USD", minorUnits: -150 },
      },
    },
  ],
  operations: 12,
  missedEntries: 1,
  notes: ["short_window_not_annualized"],
});

function storedFrom(summary: ForexBacktestSummary): StoredForexBacktestSummary {
  return {
    strategyId: "fx-trend-sma-50-200",
    pair: "EURUSD",
    source: "twelve_data",
    definitionDigest: "digest-definition",
    settingsDigest: "digest-settings",
    summary,
    engineVersion: "0.21.0",
    computedAt: new Date("2026-12-02T22:05:00.000Z"),
  };
}

describe("forexSummaryFigures", () => {
  it("every number on the summary is a field of the envelope", () => {
    const figures = forexSummaryFigures(fixture);
    expect(figures.period).toBe("12/01/2025 a 02/12/2026");
    expect(figures.totalReturn).toBe("10,65%");
    expect(figures.cagr).toBe("10,65%");
    expect(figures.maxDrawdown).toBe("8,21%");
    expect(figures.sharpe).toBe("1,34");
    expect(figures.winRate).toBe("41,67%");
    expect(figures.operations).toBe(fixture.metrics.operations);
    expect(figures.stopOuts).toBe(fixture.metrics.stopOuts);
    expect(figures.costs.spread).toContain("12,00");
    expect(figures.costs.slippage).toContain("3,00");
    expect(figures.costs.swap).toContain("4,50");
    expect(figures.windows).toHaveLength(1);
    expect(figures.windows[0]?.operations).toBe(4);
    expect(figures.windows[0]?.totalReturn).toBe("4,00%");
  });

  it("drops a null cagr, sharpe or win rate rather than inventing one", () => {
    const short: ForexBacktestSummary = {
      ...fixture,
      metrics: { ...fixture.metrics, cagr: null, sharpe: null, winRate: null },
    };
    const figures = forexSummaryFigures(short);
    expect(figures.cagr).toBeNull();
    expect(figures.sharpe).toBeNull();
    expect(figures.winRate).toBeNull();
  });

  it("drops the swap total rather than showing a fabricated zero when no swap rates were given", () => {
    const noSwap: ForexBacktestSummary = {
      ...fixture,
      config: { ...fixture.config, swapRatesGiven: false },
    };
    const figures = forexSummaryFigures(noSwap);
    expect(figures.costs.swap).toBeNull();
  });

  it("keeps the swap total when swap rates were given", () => {
    const figures = forexSummaryFigures(fixture);
    expect(figures.costs.swap).not.toBeNull();
  });
});

describe("forexSummaryNoteLines", () => {
  it("maps every material note code to fixed copy", () => {
    const lines = forexSummaryNoteLines([
      "missing_bars",
      "intrabar_stop_assumed",
      "negative_cash",
      "short_window_not_annualized",
    ]);
    expect(lines).toHaveLength(4);
    for (const line of lines) expect(typeof line).toBe("string");
  });

  it("drops an unknown code rather than showing it raw", () => {
    expect(forexSummaryNoteLines(["forex_costs_simplified", "swap_not_modeled"])).toEqual([]);
  });
});

describe("forexStrategyHasOwnTimeExit", () => {
  it("is false for the catalog's trend strategy, which has no time exit", () => {
    const entry = forexStrategyById("fx-trend-sma-50-200");
    if (entry === null) throw new Error("fixture: catalog entry must exist");
    expect(forexStrategyHasOwnTimeExit(entry.definition)).toBe(false);
  });
});

describe("forexSummaryCardState", () => {
  it("is pending_history while the pair's history is not complete", () => {
    expect(forexSummaryCardState({ kind: "history_incomplete" }, true, null)).toEqual({
      kind: "pending_history",
    });
  });

  it("is none for not_ready and spread_missing, nothing to show on a card", () => {
    expect(forexSummaryCardState({ kind: "not_ready" }, true, null)).toEqual({ kind: "none" });
    expect(forexSummaryCardState({ kind: "spread_missing" }, true, null)).toEqual({ kind: "none" });
  });

  it("shows no pending label while missing and the recommendations loop is not running (page open runs sync only)", () => {
    expect(forexSummaryCardState({ kind: "missing" }, true, null)).toEqual({ kind: "none" });
  });

  it("is queued or computing while missing and the loop is actually running, depending on the queue position", () => {
    expect(
      forexSummaryCardState({ kind: "missing" }, true, {
        inFlight: false,
        failed: false,
        message: null,
      }),
    ).toEqual({ kind: "queued" });
    expect(
      forexSummaryCardState({ kind: "missing" }, true, {
        inFlight: true,
        failed: false,
        message: null,
      }),
    ).toEqual({ kind: "computing" });
  });

  it("is failed, with the route's message, once the client's own request for it failed and nothing is stored", () => {
    expect(
      forexSummaryCardState({ kind: "missing" }, true, {
        inFlight: false,
        failed: true,
        message: "deu erro",
      }),
    ).toEqual({ kind: "failed", message: "deu erro" });
  });

  it("shows the stored figures, current or stale, with the 20-bar note only without a time exit", () => {
    const stored = storedFrom(fixture);
    const current = forexSummaryCardState({ kind: "current", summary: stored }, false, null);
    expect(current.kind).toBe("ready");
    if (current.kind === "ready") {
      expect(current.stale).toBe(false);
      expect(current.recalcFailed).toBeNull();
      expect(current.timeExitNote).not.toBeNull();
      expect(current.figures).toEqual(forexSummaryFigures(fixture));
    }

    const stale = forexSummaryCardState({ kind: "stale", summary: stored }, true, null);
    expect(stale.kind).toBe("ready");
    if (stale.kind === "ready") {
      expect(stale.stale).toBe(false);
      expect(stale.timeExitNote).toBeNull();
    }
  });

  it("marks a stale card as recalculating only while it is the one actually in flight", () => {
    const stored = storedFrom(fixture);
    const inFlight = forexSummaryCardState({ kind: "stale", summary: stored }, true, {
      inFlight: true,
      failed: false,
      message: null,
    });
    expect(inFlight).toMatchObject({ kind: "ready", stale: true });
  });

  it("keeps the stored figures, with a recompute-failed note, rather than hiding them on a failed recompute", () => {
    const stored = storedFrom(fixture);
    const state = forexSummaryCardState({ kind: "stale", summary: stored }, true, {
      inFlight: false,
      failed: true,
      message: null,
    });
    expect(state.kind).toBe("ready");
    if (state.kind === "ready") {
      expect(state.stale).toBe(false);
      expect(state.recalcFailed).not.toBeNull();
      expect(state.figures).toEqual(forexSummaryFigures(fixture));
    }
  });
});

describe("forexSummaryQueueFrom", () => {
  it("keeps only missing or stale entries, deduplicated, in the given order", () => {
    const stored = storedFrom(fixture);
    const entries: ForexSummaryEntry[] = [
      { strategyId: "fx-trend-sma-50-200", pair: "EURUSD", status: { kind: "missing" } },
      { strategyId: "fx-trend-sma-50-200", pair: "EURUSD", status: { kind: "missing" } },
      {
        strategyId: "fx-donchian-20-10",
        pair: "EURUSD",
        status: { kind: "stale", summary: stored },
      },
      {
        strategyId: "fx-donchian-20-10",
        pair: "GBPUSD",
        status: { kind: "current", summary: stored },
      },
      {
        strategyId: "fx-bollinger-rsi-revert",
        pair: "EURUSD",
        status: { kind: "history_incomplete" },
      },
    ];
    expect(forexSummaryQueueFrom(entries)).toEqual([
      { strategyId: "fx-trend-sma-50-200", pair: "EURUSD" },
      { strategyId: "fx-donchian-20-10", pair: "EURUSD" },
    ]);
  });
});
