import { describe, expect, it } from "vitest";

import { backtestCheckpointSchema, backtestRunSchema, noteCodeSchema } from "./backtest-report";

function centavos(value: number) {
  return value;
}

describe("backtestCheckpointSchema", () => {
  it("parses the engine's checkpoint envelope without touching the opaque state", () => {
    const checkpoint = {
      schema: 1,
      engineVersion: "0.2.0",
      configDigest: "abc123",
      cursor: "2024-03-04",
      state: { anything: "the engine alone interprets" },
    };
    expect(backtestCheckpointSchema.parse(checkpoint)).toEqual(checkpoint);
  });

  it("rejects a checkpoint missing configDigest", () => {
    const invalid = { schema: 1, engineVersion: "0.2.0", cursor: "2024-03-04", state: null };
    expect(() => backtestCheckpointSchema.parse(invalid)).toThrow();
  });
});

describe("backtestRunSchema", () => {
  const run = {
    config: {
      strategy: {
        id: "v1",
        definition: {
          name: "Long PETR4 above 10",
          timeframe: "D1",
          structureId: "stock",
          entry: {
            kind: "compare",
            left: { kind: "price", field: "close" },
            comparator: ">",
            right: { kind: "constant", value: "10" },
          },
          strikes: [],
          sizing: { kind: "fixed_fractional", fraction: "0.1" },
          exit: [],
          adjustments: [],
        },
        structure: {
          id: "stock",
          name: "Long stock",
          expiry: "shared",
          legs: [{ role: "stock", side: "buy", ratio: 1 }],
        },
      },
      universe: ["PETR4"],
      period: { from: "2024-01-02", to: "2024-02-01" },
      initialCapital: centavos(100_000_00),
      costModel: {
        b3FeeRate: "0.0005",
        brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(99) },
        optionSlippageRate: "0.001",
        incomeTaxRate: "0.15",
        monthlyStockSalesExemption: centavos(20_000_00),
      },
      riskProfile: {
        declaredCapital: centavos(100_000_00),
        limits: {
          maxLossPerOperation: "1",
          maxExposurePerOperation: "1",
          maxOpenOperations: 50,
          maxPremiumBought: "1",
        },
      },
      limits: "enforce",
      sizing: null,
      walkForward: null,
      seed: 1,
    },
    configDigest: "digest",
    operations: [
      {
        id: "op1",
        underlying: "PETR4",
        legs: [{ role: "stock", side: "buy", ticker: "PETR4", quantity: 100, entryPrice: "30" }],
        expiry: null,
        openedAt: "2024-01-03",
        strategyVersionId: "v1",
        rolledFrom: null,
        pnl: centavos(500_00),
        maxLoss: centavos(3_000_00),
        status: "closed",
        closedAt: "2024-01-10",
        closeReason: { kind: "period_end" },
      },
    ],
    fills: [
      {
        ticker: "PETR4",
        side: "buy",
        quantity: 100,
        price: "30",
        session: "2024-01-03",
        at: "2024-01-03T13:00:00.000Z",
        costs: centavos(5_00),
        operationId: "op1",
        source: "next_session_open",
      },
    ],
    missedEntries: [],
    limitBreaches: [],
    equityCurve: [
      {
        session: "2024-01-03",
        equity: centavos(100_500_00),
        cash: centavos(70_000_00),
        drawdown: "0",
      },
    ],
    metrics: {
      sessions: 20,
      operations: 1,
      totalReturn: "0.005",
      cagr: null,
      maxDrawdown: "0.01",
      sharpe: null,
      winRate: "1",
      profitFactor: null,
      exposure: "0.3",
      fees: centavos(5_00),
      taxes: centavos(0),
      slippage: centavos(0),
    },
    walkForward: null,
    taxes: [],
    notes: [],
    provenance: {
      engineVersion: "0.2.0",
      pricingModel: "bsm_continuous_yield",
      truncated: [],
      dataVersion: null,
      datasetNotes: [],
    },
  };

  it("round-trips a representative engine BacktestRun report", () => {
    expect(backtestRunSchema.parse(run)).toEqual(run);
  });

  it("rejects a note code, pricing model or truncation outside the engine's vocabulary", () => {
    expect(() =>
      backtestRunSchema.parse({ ...run, notes: [{ code: "made_up", message: "x" }] }),
    ).toThrow();
    expect(() =>
      backtestRunSchema.parse({
        ...run,
        provenance: { ...run.provenance, pricingModel: "binomial" },
      }),
    ).toThrow();
    expect(() =>
      backtestRunSchema.parse({
        ...run,
        provenance: {
          ...run.provenance,
          truncated: [{ collection: "ticks", ticker: null, dropped: 1, reason: "after_at" }],
        },
      }),
    ).toThrow();
    expect(() =>
      backtestRunSchema.parse({
        ...run,
        provenance: {
          ...run.provenance,
          truncated: [{ collection: "candles", ticker: null, dropped: 1, reason: "too_old" }],
        },
      }),
    ).toThrow();
  });

  it("accepts a known note code and truncation", () => {
    const withNotes = {
      ...run,
      notes: [{ code: "missed_entry", message: "x" }],
      provenance: {
        ...run.provenance,
        truncated: [{ collection: "candles", ticker: null, dropped: 1, reason: "after_at" }],
      },
    };
    expect(backtestRunSchema.parse(withNotes)).toEqual(withNotes);
  });

  // #383: a row persisted by an engine before 0.20.0 can carry
  // `adjustment_not_applied` (#377); the engine never emits it from 0.20.0 on, but the code
  // stays in the schema's own vocabulary so such a row still parses.
  it("parses a stored run carrying the retired adjustment_not_applied note code", () => {
    const withLegacyNote = {
      ...run,
      notes: [{ code: "adjustment_not_applied", message: "x" }],
    };
    expect(backtestRunSchema.parse(withLegacyNote)).toEqual(withLegacyNote);
  });

  it.each([
    "forex_costs_simplified",
    "intrabar_stop_assumed",
    "swap_rounded_to_zero",
    "missing_bars",
  ])("knows the forex backtest note code %s (ADR-0089)", (code) => {
    expect(noteCodeSchema.parse(code)).toBe(code);
  });

  it("rejects an operation with an unknown status", () => {
    const broken = {
      ...run,
      operations: [{ ...run.operations[0], status: "open" }],
    };
    expect(() => backtestRunSchema.parse(broken)).toThrow();
  });

  // A row an older engine wrote must still parse after
  // a later engine version adds a field to `BacktestRun`, `BacktestMetrics`
  // or `WalkForwardWindow` (the concrete near-term case is #30's own
  // walk-forward window) — degrading by dropping the unrecognised key,
  // never 500ing `getMyBacktestRunsForStrategy` on every historical row.
  it("tolerates an unknown top-level key instead of rejecting the whole row", () => {
    const withExtra = { ...run, futureTopLevelField: "added by a later engine" };
    expect(backtestRunSchema.parse(withExtra)).toEqual(run);
  });

  it("tolerates an unknown key inside metrics instead of rejecting the whole row", () => {
    const withExtra = {
      ...run,
      metrics: { ...run.metrics, futureMetric: "added by a later engine" },
    };
    expect(backtestRunSchema.parse(withExtra)).toEqual(run);
  });

  // Pre-#271 rows: a settlement entry persisted before LegSettlement.residualValue existed has no
  // such key, by construction (a run from before the exercise/assignment fill could ever be
  // rebased across a split). It must still parse, with residualValue read as zero.
  it("defaults residualValue to 0 on a pre-#271 settlement entry that never had it", () => {
    const expiredOperation = {
      id: "op2",
      underlying: "PETR4",
      legs: [{ role: "call", side: "buy", ticker: "PETR4C30", quantity: 1, entryPrice: "2" }],
      expiry: "2024-01-19",
      openedAt: "2024-01-03",
      strategyVersionId: "v1",
      rolledFrom: null,
      pnl: centavos(100_00),
      maxLoss: centavos(200_00),
      status: "expired",
      closedAt: "2024-01-19",
      settlement: [
        {
          leg: { role: "call", side: "buy", ticker: "PETR4C30", quantity: 1, entryPrice: "2" },
          outcome: "exercised",
          intrinsicValue: "5",
          fills: [],
        },
      ],
      residualSettledBy: null,
    };
    const withExpiredOperation = { ...run, operations: [...run.operations, expiredOperation] };
    const parsed = backtestRunSchema.parse(withExpiredOperation);
    expect(parsed.operations[1]).toMatchObject({
      status: "expired",
      settlement: [{ residualValue: 0 }],
    });
  });

  it("tolerates an unknown key inside a walk-forward window instead of rejecting the whole row", () => {
    const withWalkForward = {
      ...run,
      walkForward: [
        { from: "2024-01-02", to: "2024-01-31", metrics: run.metrics, futureField: "added later" },
      ],
    };
    expect(backtestRunSchema.parse(withWalkForward)).toEqual({
      ...run,
      walkForward: [{ from: "2024-01-02", to: "2024-01-31", metrics: run.metrics }],
    });
  });
});
