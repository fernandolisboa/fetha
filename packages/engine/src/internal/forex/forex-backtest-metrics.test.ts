import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import type { AccountMoney } from "../../api";
import { decimalString } from "../../test/support";
import { FOREX_PROVENANCE_BASE, forexView, minorUnits, units } from "../../test/forex-support";
import { forexSessionsInRange } from "./calendar";
import type { ForexCloseReason, ForexSimulatedOperation } from "./forex-backtest-types";
import { computeForexBacktestRun } from "./forex-backtest-run";
import {
  computeForexMetrics,
  computeForexWalkForward,
  withDrawdowns,
  type ForexCurveSession,
} from "./forex-backtest-metrics";

const E0 = 1_000_000;
const SESSIONS = forexSessionsInRange("2024-01-01", "2024-12-31");

const usd = (minor: number): AccountMoney => ({ currency: "USD", minorUnits: minorUnits(minor) });
const ratio = (value: string | Decimal): string => new Decimal(value).toFixed(6);

type Row = { equity: number; kind?: "bar" | "gap" | "warm"; held?: boolean };

const repeat = (count: number, row: Row): Row[] => Array.from({ length: count }, () => row);

// One curve session per row, on consecutive 2024 forex sessions: a `bar` session is observed and
// post-warm-up, a `gap` one carried (post-warm-up only), a `warm` one neither.
function curveOf(rows: readonly Row[], baseline = E0): ForexCurveSession[] {
  return withDrawdowns(
    rows.map((row, index) => {
      const session = SESSIONS[index];
      if (!session) throw new Error(`curveOf: no session at ${String(index)}`);
      const kind = row.kind ?? "bar";
      return {
        point: {
          session: session.date,
          at: session.close,
          equity: usd(row.equity),
          cash: usd(row.equity),
          drawdown: decimalString("0.000000"),
        },
        held: row.held ?? false,
        observed: kind === "bar",
        postWarmUp: kind !== "warm",
      };
    }),
    new Decimal(baseline),
  );
}

function operation(
  closeReason: ForexCloseReason,
  pnl: number,
  rest: Partial<ForexSimulatedOperation> = {},
): ForexSimulatedOperation {
  return {
    id: "fx-test:EURUSD:1",
    side: "buy",
    units: units(10_000),
    lots: decimalString("0.10"),
    signalAt: "2024-01-01T22:00:00.000Z",
    openedAt: "2024-01-01T22:00:00.000Z",
    entryReference: decimalString("1.10000"),
    entry: decimalString("1.10015"),
    stop: decimalString("1.09000"),
    target: null,
    risk: usd(10_300),
    limitedBy: "risk",
    closedAt: "2024-01-03T22:00:00.000Z",
    exitReference: decimalString("1.10000"),
    exit: decimalString("1.10000"),
    closeReason,
    pricePnl: usd(pnl),
    swap: null,
    spread: usd(0),
    slippage: usd(0),
    pnl: usd(pnl),
    ...rest,
  };
}

function metricsOf(
  sessions: readonly ForexCurveSession[],
  operations: readonly ForexSimulatedOperation[] = [],
  baseline = E0,
) {
  const result = computeForexMetrics({
    sessions,
    baseline: new Decimal(baseline),
    operations,
    currency: "USD",
  });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.value;
}

const SHORT_WINDOW = {
  code: "short_window_not_annualized",
  message: "fewer than 126 sessions; cagr and sharpe are not annualized",
};

describe("computeForexMetrics: the named runs (ADR-0089 section 9)", () => {
  it("a run of 126 sessions or more that never opens an operation returns sharpe, winRate and profitFactor null, cagr and totalReturn zero", () => {
    // 130 D1 sessions closing at 1.1000; the long wants a close above 2. Every return is zero, so
    // the deviation is zero; cagr = 1^(260 / 130) - 1 = 0.
    const sessions = SESSIONS.slice(0, 130);
    const candles = sessions.map((session) => ({
      ticker: "EURUSD",
      timeframe: "D1" as const,
      session: session.date,
      asOf: session.close,
      open: decimalString("1.1000"),
      high: decimalString("1.1010"),
      low: decimalString("1.0990"),
      close: decimalString("1.1000"),
      tradedQuantity: 0,
    }));
    const result = computeForexBacktestRun(
      {
        view: forexView({ candles }),
        config: {
          strategy: {
            id: "never",
            definition: {
              instrument: "fx_pair",
              name: "never",
              timeframe: "D1",
              long: {
                entry: {
                  kind: "compare",
                  left: { kind: "price", field: "close" },
                  comparator: ">",
                  right: { kind: "constant", value: decimalString("2") },
                },
                exit: [{ kind: "stop", level: { kind: "pips", pips: decimalString("100") } }],
              },
              sizing: { kind: "fixed_risk", fraction: decimalString("0.02") },
            },
          },
          instrument: { pair: "EURUSD", spreadPips: decimalString("1") },
          account: { currency: "USD" },
          period: { from: sessions[0]?.date ?? "", to: sessions.at(-1)?.date ?? "" },
          initialCapital: minorUnits(E0),
          slippagePips: decimalString("0.5"),
          walkForward: null,
        },
      },
      FOREX_PROVENANCE_BASE,
    );
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.value.equityCurve).toHaveLength(130);
    expect(result.value.metrics).toEqual({
      sessions: 130,
      operations: 0,
      totalReturn: ratio("0"),
      cagr: ratio("0"),
      maxDrawdown: ratio("0"),
      sharpe: null,
      winRate: null,
      profitFactor: null,
      exposure: ratio("0"),
      stopOuts: 0,
      spread: usd(0),
      slippage: usd(0),
      swap: usd(0),
    });
  });

  it("a run with a gap whose return lands on the next observed point: the gap is dropped from the Sharpe series, not counted as a zero return", () => {
    // 126 observed sessions alternating 2,000,000 and 1,000,000 from E_0 = 1,000,000, with one
    // carried session after the second: returns +1 and -0.5, 63 of each. Mean 0.25; every
    // deviation is 0.75, so the sample variance is 126 x 0.5625 / 125 = 70.875 / 125. The carried
    // session holds 1,000,000, and the third observed point's +1 is read on the second's
    // 1,000,000: the whole move lands there. Counting the gap as a zero return would add a 127th
    // return and change both the mean and the deviation.
    const observed = Array.from({ length: 126 }, (_, i): Row => ({
      equity: i % 2 === 0 ? 2_000_000 : 1_000_000,
      held: true,
    }));
    const rows = [
      ...observed.slice(0, 2),
      { equity: 1_000_000, kind: "gap" as const },
      ...observed.slice(2),
    ];
    const { metrics, notes } = metricsOf(curveOf(rows));
    const sharpe = new Decimal(0.25)
      .div(new Decimal(70.875).div(125).sqrt())
      .times(new Decimal(260).sqrt());
    expect(metrics.sessions).toBe(126);
    expect(metrics.sharpe).toBe(ratio(sharpe.toDecimalPlaces(6)));
    // The last observed point is 1,000,000: no change over E_0 in 127 sessions.
    expect(metrics.totalReturn).toBe(ratio("0"));
    expect(metrics.cagr).toBe(ratio("0"));
    // From the 2,000,000 peak to 1,000,000.
    expect(metrics.maxDrawdown).toBe(ratio("0.5"));
    // Every observed session held; the carried one is not counted.
    expect(metrics.exposure).toBe(ratio("1"));
    expect(notes).toEqual([]);
  });

  it("a run whose equity touches zero: sharpe is undefined, the return after zero is zero rather than a division, and cagr reads the last point", () => {
    // 60 observed sessions at E_0, one at zero, 65 at 500,000, and 4 carried ones: n = 126 and
    // m = 130, so cagr's exponent is 260 / 130 = 2: 0.5^2 - 1 = -0.75. The drawdown at zero is
    // 1 - 0 / 1,000,000 = 1.
    const rows = [
      ...repeat(60, { equity: E0 }),
      { equity: 0 },
      ...repeat(4, { equity: 0, kind: "gap" }),
      ...repeat(65, { equity: 500_000 }),
    ];
    const { metrics, notes } = metricsOf(curveOf(rows));
    expect(metrics.sessions).toBe(126);
    expect(metrics.sharpe).toBeNull();
    expect(metrics.cagr).toBe(ratio("-0.75"));
    expect(metrics.totalReturn).toBe(ratio("-0.5"));
    expect(metrics.maxDrawdown).toBe(ratio("1"));
    expect(notes).toEqual([
      {
        code: "non_positive_equity",
        message: "equity is non-positive inside the window; sharpe undefined",
      },
    ]);
  });
});

describe("computeForexMetrics: the guards (ADR-0089 section 9)", () => {
  it("leaves cagr and sharpe null when fewer than 126 sessions are observed, however many are carried", () => {
    // 125 observed and 5 carried: m = 130 would annualise, n = 125 does not.
    const rows = [
      ...repeat(62, { equity: 1_010_000 }),
      ...repeat(5, { equity: 1_010_000, kind: "gap" }),
      ...repeat(63, { equity: 1_020_000 }),
    ];
    const { metrics, notes } = metricsOf(curveOf(rows));
    expect(metrics.sessions).toBe(125);
    expect(metrics.cagr).toBeNull();
    expect(metrics.sharpe).toBeNull();
    expect(metrics.totalReturn).toBe(ratio("0.02"));
    expect(notes).toEqual([SHORT_WINDOW]);
  });

  it("leaves sharpe null when the returns' sample deviation is zero", () => {
    const { metrics, notes } = metricsOf(curveOf(repeat(126, { equity: E0 })));
    expect(metrics.sharpe).toBeNull();
    expect(metrics.cagr).toBe(ratio("0"));
    expect(notes).toEqual([]);
  });

  it("reads cagr's exponent over the post-warm-up sessions, gaps included", () => {
    // 125 observed at E_0, 4 carried, the last observed at 1,100,000: m = 130, so the exponent is
    // 260 / 130 = 2 and cagr = 1.1^2 - 1 = 0.21.
    const rows = [
      ...repeat(3, { equity: E0, kind: "warm" }),
      ...repeat(125, { equity: E0 }),
      ...repeat(4, { equity: E0, kind: "gap" }),
      { equity: 1_100_000 },
    ];
    const { metrics } = metricsOf(curveOf(rows));
    expect(metrics.sessions).toBe(126);
    expect(metrics.cagr).toBe(ratio("0.21"));
    expect(metrics.totalReturn).toBe(ratio("0.1"));
  });

  it("leaves cagr null when the last equity is at or below zero, and names both figures it nulls", () => {
    // The last observed point is -100,000: totalReturn -100,000 / 1,000,000 - 1 = -1.1, and the
    // drawdown 1 - (-100,000 / 1,000,000) = 1.1.
    const rows = [...repeat(125, { equity: E0 }), { equity: -100_000 }];
    const { metrics, notes } = metricsOf(curveOf(rows));
    expect(metrics.cagr).toBeNull();
    expect(metrics.sharpe).toBeNull();
    expect(metrics.totalReturn).toBe(ratio("-1.1"));
    expect(metrics.maxDrawdown).toBe(ratio("1.1"));
    expect(notes).toEqual([
      {
        code: "non_positive_equity",
        message: "equity is non-positive inside the window; cagr and sharpe undefined",
      },
    ]);
  });

  it("gives a window whose own starting equity is at or below zero a zero totalReturn and no annualised figure", () => {
    const { metrics, notes } = metricsOf(curveOf(repeat(126, { equity: 50_000 }), 0), [], 0);
    expect(metrics.totalReturn).toBe(ratio("0"));
    expect(metrics.cagr).toBeNull();
    expect(metrics.sharpe).toBeNull();
    expect(notes).toEqual([
      {
        code: "non_positive_equity",
        message:
          "the window's own starting equity is non-positive; every return in it is undefined",
      },
    ]);
  });

  it("leaves winRate and profitFactor null when every operation closed by period_end", () => {
    const { metrics } = metricsOf(curveOf(repeat(3, { equity: E0 })), [
      operation("period_end", 500),
    ]);
    expect(metrics.operations).toBe(1);
    expect(metrics.winRate).toBeNull();
    expect(metrics.profitFactor).toBeNull();
  });

  it("leaves profitFactor null when no operation that settled lost, a period_end loss included", () => {
    const { metrics } = metricsOf(curveOf(repeat(3, { equity: E0 })), [
      operation("target", 18_525),
      operation("period_end", -1_000),
    ]);
    expect(metrics.winRate).toBe(ratio("1"));
    expect(metrics.profitFactor).toBeNull();
  });

  it("gives a zero exposure when no session is observed", () => {
    const { metrics, notes } = metricsOf(
      curveOf(repeat(3, { equity: E0, kind: "warm", held: true })),
    );
    expect(metrics.sessions).toBe(0);
    expect(metrics.exposure).toBe(ratio("0"));
    expect(metrics.totalReturn).toBe(ratio("0"));
    expect(metrics.maxDrawdown).toBe(ratio("0"));
    expect(notes).toEqual([SHORT_WINDOW]);
  });

  it("measures no drawdown while the running peak is at or below zero, the run's curve and a window's rebased one alike", () => {
    // `withDrawdowns` is the one rule both use. A run's peak starts at its positive
    // initialCapital, so only a window rebased on a non-positive equity reaches this.
    const sessions = curveOf([{ equity: -100_000 }, { equity: 0 }, { equity: -50_000 }], 0);
    expect(sessions.map((session) => session.point.drawdown)).toEqual([
      ratio("0"),
      ratio("0"),
      ratio("0"),
    ]);
    // Once the peak is positive the drawdown is 1 - equity / peak: 1 - (-50,000 / 100,000).
    const recovered = curveOf([{ equity: 100_000 }, { equity: -50_000 }], -200_000);
    expect(recovered.map((session) => session.point.drawdown)).toEqual([ratio("0"), ratio("1.5")]);
  });
});

describe("computeForexMetrics: operation figures", () => {
  it("counts wins over settled operations, sums gross wins over gross losses, counts stop-outs and sums every operation's costs", () => {
    const { metrics } = metricsOf(curveOf(repeat(3, { equity: E0, held: true })), [
      operation("target", 30_000, {
        spread: usd(380),
        slippage: usd(95),
        swap: { nights: 3, amount: usd(-300) },
      }),
      operation("stop", -10_000, { spread: usd(380), slippage: usd(190) }),
      operation("stop_out", -20_000, {
        spread: usd(1_980),
        slippage: usd(990),
        swap: { nights: 1, amount: usd(25) },
      }),
      operation("period_end", 4_000, { spread: usd(190), slippage: usd(95) }),
    ]);
    // Settled: +300.00, -100.00, -200.00 (period_end excluded): one win in three, and gross wins
    // 300.00 over gross losses 300.00.
    expect(metrics).toMatchObject({
      operations: 4,
      winRate: ratio(new Decimal(1).div(3).toDecimalPlaces(6)),
      profitFactor: ratio("1"),
      stopOuts: 1,
      spread: usd(380 + 380 + 1_980 + 190),
      slippage: usd(95 + 190 + 990 + 95),
      swap: usd(-300 + 25),
      exposure: ratio("1"),
    });
  });

  it.each([
    { figure: "spread", rest: { spread: usd(Number.MAX_SAFE_INTEGER) } },
    { figure: "slippage", rest: { slippage: usd(Number.MAX_SAFE_INTEGER) } },
    { figure: "swap", rest: { swap: { nights: 1, amount: usd(Number.MAX_SAFE_INTEGER) } } },
  ])("refuses, never throws, a $figure total beyond a safe integer of minor units", ({ rest }) => {
    const result = computeForexMetrics({
      sessions: curveOf(repeat(1, { equity: E0 })),
      baseline: new Decimal(E0),
      operations: [operation("stop", -1, rest), operation("stop", -1, rest)],
      currency: "USD",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });
});

describe("computeForexWalkForward (ADR-0089 section 9, Walk-forward)", () => {
  it("cuts consecutive windows of windowSessions curve points, the last shorter, each on its own baseline with its drawdown restarting there", () => {
    // Five sessions in windows of two: [0, 1], [2, 3], [4]. The second window's baseline is the
    // first's last equity, 900,000; the third's is 990,000.
    const sessions = curveOf([
      { equity: 1_200_000 },
      { equity: 900_000 },
      { equity: 990_000 },
      { equity: 990_000, kind: "gap" },
      { equity: 1_089_000 },
    ]);
    const opened = (index: number) => SESSIONS[index]?.open ?? "";
    const operations = [
      operation("stop", -300_000, { openedAt: opened(1), spread: usd(10) }),
      operation("target", 90_000, { openedAt: opened(2), spread: usd(20) }),
      operation("period_end", 99_000, { openedAt: opened(4), spread: usd(40) }),
    ];
    const result = computeForexWalkForward({
      windowSessions: 2,
      sessions,
      initialCapital: new Decimal(E0),
      operations,
      currency: "USD",
    });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    expect(result.value).toMatchObject([
      {
        from: SESSIONS[0]?.date,
        to: SESSIONS[1]?.date,
        metrics: {
          sessions: 2,
          operations: 1,
          // 900,000 / 1,000,000 - 1; down from the 1,200,000 peak: 1 - 900 / 1,200.
          totalReturn: ratio("-0.1"),
          maxDrawdown: ratio("0.25"),
          spread: usd(10),
          winRate: ratio("0"),
          profitFactor: ratio("0"),
        },
      },
      {
        from: SESSIONS[2]?.date,
        to: SESSIONS[3]?.date,
        metrics: {
          // One observed session and one carried; rebased on 900,000, it never falls.
          sessions: 1,
          operations: 1,
          totalReturn: ratio("0.1"),
          maxDrawdown: ratio("0"),
          spread: usd(20),
        },
      },
      {
        from: SESSIONS[4]?.date,
        to: SESSIONS[4]?.date,
        metrics: {
          sessions: 1,
          operations: 1,
          totalReturn: ratio("0.1"),
          maxDrawdown: ratio("0"),
          spread: usd(40),
          winRate: null,
        },
      },
    ]);
  });

  it("gives a window that starts at or below zero a zero totalReturn, no annualised figure and no drawdown", () => {
    // The first window of 126 ends at -100,000; the second starts there and stays below zero.
    const sessions = curveOf([
      ...repeat(125, { equity: E0 }),
      { equity: -100_000 },
      ...repeat(63, { equity: -50_000 }),
      ...repeat(63, { equity: -80_000 }),
    ]);
    const result = computeForexWalkForward({
      windowSessions: 126,
      sessions,
      initialCapital: new Decimal(E0),
      operations: [],
      currency: "USD",
    });
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    const [first, second] = result.value;
    expect(first?.metrics).toMatchObject({ totalReturn: ratio("-1.1"), cagr: null, sharpe: null });
    expect(second?.metrics).toMatchObject({
      sessions: 126,
      totalReturn: ratio("0"),
      cagr: null,
      sharpe: null,
      maxDrawdown: ratio("0"),
    });
  });

  it("refuses, never throws, a window whose costs sum beyond a safe integer", () => {
    const huge = usd(Number.MAX_SAFE_INTEGER);
    const result = computeForexWalkForward({
      windowSessions: 1,
      sessions: curveOf(repeat(1, { equity: E0 })),
      initialCapital: new Decimal(E0),
      operations: [
        operation("stop", -1, { openedAt: SESSIONS[0]?.open ?? "", slippage: huge }),
        operation("stop", -1, { openedAt: SESSIONS[0]?.open ?? "", slippage: huge }),
      ],
      currency: "USD",
    });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });
});
