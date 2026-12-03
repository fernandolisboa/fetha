import { describe, expect, it } from "vitest";
import type {
  Condition,
  ForexExitRule,
  ForexSideRules,
  ForexStrategyDefinition,
  SessionDate,
} from "@fetha/contracts";
import type { AccountMoney, Candle, MarketView } from "../../api";
import { decimalString } from "../../test/support";
import { FOREX_PROVENANCE_BASE, forexView, minorUnits } from "../../test/forex-support";
import type { ForexBacktestConfig } from "./forex-backtest-types";
import { computeForexBacktestRun } from "./forex-backtest-run";

const PAIR = "EURUSD";
const E0 = 1_000_000;

// July 2024 is inside US daylight saving time: the session dated D closes at 21:00Z on D and
// opens at 21:00Z the calendar day before.
const closeOf = (date: string): string => `${date}T21:00:00.000Z`;

function candle(date: SessionDate, ohlc: string): Candle {
  const [open, high, low, close] = ohlc.split(" ").map(decimalString);
  if (!open || !high || !low || !close) throw new Error(`candle: four prices expected: ${ohlc}`);
  return {
    ticker: PAIR,
    timeframe: "D1",
    session: date,
    asOf: closeOf(date),
    open,
    high,
    low,
    close,
    tradedQuantity: 0,
  };
}

const usd = (minor: number): AccountMoney => ({ currency: "USD", minorUnits: minorUnits(minor) });
const ratio = (value: string): string => Number(value).toFixed(6);

function closeAbove(value: string): Condition {
  return {
    kind: "compare",
    left: { kind: "price", field: "close" },
    comparator: ">",
    right: { kind: "constant", value: decimalString(value) },
  };
}

const pipsStop = (pips: string): ForexExitRule => ({
  kind: "stop",
  level: { kind: "pips", pips: decimalString(pips) },
});

function definition(long: ForexSideRules): ForexStrategyDefinition {
  return {
    instrument: "fx_pair",
    name: "test",
    timeframe: "D1",
    long,
    sizing: { kind: "fixed_risk", fraction: decimalString("0.02") },
  };
}

function config(
  strategy: ForexStrategyDefinition,
  period: { from: SessionDate; to: SessionDate },
  overrides: Partial<ForexBacktestConfig> = {},
): ForexBacktestConfig {
  return {
    strategy: { id: "fx-test", definition: strategy },
    instrument: { pair: PAIR, spreadPips: decimalString("0") },
    account: { currency: "USD" },
    period,
    initialCapital: minorUnits(E0),
    slippagePips: decimalString("0"),
    walkForward: null,
    ...overrides,
  };
}

function runOf(view: MarketView, backtestConfig: ForexBacktestConfig) {
  const result = computeForexBacktestRun({ view, config: backtestConfig }, FOREX_PROVENANCE_BASE);
  if (!result.ok) throw new Error(`expected a run, got ${JSON.stringify(result.error)}`);
  return result.value;
}

const COSTS_SIMPLIFIED = {
  code: "forex_costs_simplified",
  message:
    "no commission and no tax are charged, and swap ignores value-date holidays and T+1 pairs",
};
const RISK_FREE_DEFAULTED = {
  code: "risk_free_rate_defaulted",
  message: "no risk-free rate in the account currency reaches the engine; sharpe uses zero",
};
const SHORT_WINDOW = {
  code: "short_window_not_annualized",
  message: "fewer than 126 sessions; cagr and sharpe are not annualized",
};
const SWAP_NOT_MODELED = {
  code: "swap_not_modeled",
  message: "the instrument sets no swap rates; overnight financing is left out",
};

describe("computeForexBacktestRun: the equity curve (ADR-0089 section 9)", () => {
  // A long signalled at 1 July's close fills at 2 July's open, 1.1065, with 20,000 units (a 100-pip
  // stop on 200.00 USD of risk): 2.00 USD a pip. 3 July has no bar.
  const long = definition({ entry: closeAbove("1.1050"), exit: [pipsStop("100")] });
  const bars = [
    candle("2024-07-01", "1.1000 1.1070 1.0990 1.1060"),
    candle("2024-07-02", "1.1065 1.1080 1.1040 1.1070"),
    candle("2024-07-04", "1.1050 1.1060 1.1030 1.1040"),
    candle("2024-07-05", "1.1040 1.1050 1.1030 1.1045"),
  ];

  it("draws one point per rule session of the period, carrying a session with no bar, and reads the metrics over the two domains", () => {
    const run = runOf(
      forexView({ candles: bars }),
      config(long, { from: "2024-07-01", to: "2024-07-05" }),
    );
    // 2 July: +5 pips, +10.00 USD. 3 July is carried. 4 July: -25 pips, -50.00 USD, the whole move
    // from 2 July's close. 5 July: -20 pips, -40.00 USD, marked before its period_end valuation.
    // Drawdowns from the 1,001,000 peak: 6,000 / 1,001,000 and 5,000 / 1,001,000.
    expect(run.equityCurve).toEqual([
      {
        session: "2024-07-01",
        at: closeOf("2024-07-01"),
        equity: usd(E0),
        cash: usd(E0),
        drawdown: ratio("0"),
      },
      {
        session: "2024-07-02",
        at: closeOf("2024-07-02"),
        equity: usd(1_001_000),
        cash: usd(E0),
        drawdown: ratio("0"),
      },
      {
        session: "2024-07-03",
        at: closeOf("2024-07-03"),
        equity: usd(1_001_000),
        cash: usd(E0),
        drawdown: ratio("0"),
      },
      {
        session: "2024-07-04",
        at: closeOf("2024-07-04"),
        equity: usd(995_000),
        cash: usd(E0),
        drawdown: ratio("0.005994"),
      },
      {
        session: "2024-07-05",
        at: closeOf("2024-07-05"),
        equity: usd(996_000),
        cash: usd(E0),
        drawdown: ratio("0.004995"),
      },
    ]);
    // Four observed sessions, three of them holding; five post-warm-up ones.
    expect(run.metrics).toEqual({
      sessions: 4,
      operations: 1,
      totalReturn: ratio("-0.004"),
      cagr: null,
      maxDrawdown: ratio("0.005994"),
      sharpe: null,
      winRate: null,
      profitFactor: null,
      exposure: ratio("0.75"),
      stopOuts: 0,
      spread: usd(0),
      slippage: usd(0),
      swap: usd(0),
    });
    expect(run.operations).toMatchObject([{ closeReason: "period_end", pnl: usd(-4_000) }]);
    expect(run.walkForward).toBeNull();
    expect(run.notes).toEqual([
      SHORT_WINDOW,
      RISK_FREE_DEFAULTED,
      SWAP_NOT_MODELED,
      COSTS_SIMPLIFIED,
      {
        code: "missing_bars",
        message:
          "1 D1 slot(s) between the period's first and last bar have no bar; an order waiting on one filled at the next bar present",
      },
    ]);
  });

  it("carries the initial capital into a period session before the first bar", () => {
    const run = runOf(
      forexView({ candles: bars.slice(1, 2) }),
      config(long, { from: "2024-07-01", to: "2024-07-02" }),
    );
    expect(
      run.equityCurve.map((point) => [point.session, point.at, point.equity, point.cash]),
    ).toEqual([
      ["2024-07-01", closeOf("2024-07-01"), usd(E0), usd(E0)],
      ["2024-07-02", closeOf("2024-07-02"), usd(E0), usd(E0)],
    ]);
    expect(run.metrics.sessions).toBe(1);
  });

  it("cuts walk-forward windows over the curve's points, an operation in the window its fill's session falls in", () => {
    const run = runOf(
      forexView({ candles: bars }),
      config(
        long,
        { from: "2024-07-01", to: "2024-07-05" },
        { walkForward: { windowSessions: 2 } },
      ),
    );
    expect(
      run.walkForward?.map((window) => [
        window.from,
        window.to,
        window.metrics.operations,
        window.metrics.totalReturn,
      ]),
    ).toEqual([
      // 1,001,000 / 1,000,000 - 1; then 995,000 / 1,001,000 - 1; then 996,000 / 995,000 - 1.
      ["2024-07-01", "2024-07-02", 1, ratio("0.001")],
      ["2024-07-03", "2024-07-04", 0, ratio("-0.005994")],
      ["2024-07-05", "2024-07-05", 0, ratio("0.001005")],
    ]);
  });
});

describe("computeForexBacktestRun: warm-up (ADR-0089 section 9)", () => {
  // Close above its own sma(3): never true on a flat series, so nothing opens.
  const smaEntry = definition({
    entry: {
      kind: "compare",
      left: { kind: "price", field: "close" },
      comparator: ">",
      right: { kind: "indicator", indicator: { kind: "sma", length: 3 } },
    },
    exit: [pipsStop("100")],
  });
  const flat = ["2024-07-01", "2024-07-02", "2024-07-03", "2024-07-04", "2024-07-05"].map((date) =>
    candle(date, "1.1000 1.1010 1.0990 1.1000"),
  );

  it("excludes the sessions before the first tradable bar's session", () => {
    const run = runOf(
      forexView({ candles: flat }),
      config(smaEntry, { from: "2024-07-01", to: "2024-07-05" }),
    );
    expect(run.metrics.sessions).toBe(3);
    expect(run.equityCurve).toHaveLength(5);
    expect(run.notes).toContainEqual({
      code: "warm_up_sessions_excluded",
      message:
        "2 leading session(s) excluded from metrics: the strategy lacked enough history to evaluate; first tradable session 2024-07-03",
    });
  });

  it("excludes every session when no bar is ever tradable", () => {
    const run = runOf(
      forexView({ candles: flat.slice(0, 2) }),
      config(smaEntry, { from: "2024-07-01", to: "2024-07-02" }),
    );
    expect(run.metrics).toMatchObject({
      sessions: 0,
      totalReturn: ratio("0"),
      exposure: ratio("0"),
    });
    expect(run.notes).toContainEqual({
      code: "warm_up_sessions_excluded",
      message:
        "all 2 session(s) in the run fell inside the warm-up window; the strategy never had enough history to evaluate",
    });
  });
});

describe("computeForexBacktestRun: notes and provenance (ADR-0089 section 10)", () => {
  const lead = [
    candle("2024-07-01", "1.1000 1.1020 1.0990 1.1010"),
    candle("2024-07-02", "1.1010 1.1070 1.1005 1.1060"),
    candle("2024-07-03", "1.1065 1.1080 1.1040 1.1070"),
  ];

  it("counts the bars the stop was assumed first on", () => {
    const bracket = definition({
      entry: closeAbove("1.1050"),
      exit: [
        pipsStop("100"),
        { kind: "target", level: { kind: "pips", pips: decimalString("100") } },
      ],
    });
    const run = runOf(
      forexView({ candles: [...lead, candle("2024-07-04", "1.1070 1.1170 1.0960 1.1000")] }),
      config(bracket, { from: "2024-07-01", to: "2024-07-04" }),
    );
    expect(run.notes).toContainEqual({
      code: "intrabar_stop_assumed",
      message: "1 bar(s) reached both the stop and the target; the stop was assumed to come first",
    });
  });

  it("says when cash went below zero", () => {
    const allIn = {
      ...definition({ entry: closeAbove("1.1050"), exit: [pipsStop("1000")] }),
      sizing: { kind: "fixed_risk" as const, fraction: decimalString("1") },
    };
    // With no costs 10,000.00 USD buys 100,000 units behind the 1,000-pip stop at 1.0065, where
    // the equity is already zero: out, it sells at the low, (1.0000 - 1.1065) x 100,000 =
    // -10,650.00 USD, leaving -650.00 USD of cash.
    const run = runOf(
      forexView({ candles: [...lead, candle("2024-07-04", "1.1000 1.1010 1.0000 1.0050")] }),
      config(allIn, { from: "2024-07-01", to: "2024-07-04" }),
    );
    expect(run.operations).toMatchObject([{ closeReason: "stop_out", pnl: usd(-1_065_000) }]);
    expect(run.notes).toContainEqual({
      code: "negative_cash",
      message: "cash went below zero after an exit; the run went on with it",
    });
  });

  it("counts the swap bookings that rounded to zero and leaves out swap_not_modeled when rates are set", () => {
    const run = runOf(
      forexView({ candles: [...lead, candle("2024-07-04", "1.1070 1.1075 1.1045 1.1055")] }),
      config(
        definition({ entry: closeAbove("1.1050"), exit: [pipsStop("100")] }),
        { from: "2024-07-01", to: "2024-07-04" },
        {
          instrument: {
            pair: PAIR,
            spreadPips: decimalString("0"),
            swap: {
              kind: "pips_per_night",
              long: decimalString("0.002"),
              short: decimalString("0"),
            },
          },
        },
      ),
    );
    // 20,000 units x 0.0001 x 0.002 = 0.004 USD a night: Wednesday's rollover, three nights,
    // rounds to one cent; Thursday's, one night at 4 July's close, to zero.
    expect(run.notes.map((note) => note.code)).not.toContain("swap_not_modeled");
    expect(run.notes).toContainEqual({
      code: "swap_rounded_to_zero",
      message: "1 rollover booking(s) rounded to zero minor units",
    });
  });

  it("reports the view's rows after the run's end, and the provenance base it is given", () => {
    const run = runOf(
      forexView({ candles: [...lead, candle("2024-07-04", "1.1070 1.1075 1.1045 1.1055")] }),
      config(definition({ entry: closeAbove("2"), exit: [pipsStop("100")] }), {
        from: "2024-07-01",
        to: "2024-07-03",
      }),
    );
    expect(run.provenance).toEqual({
      ...FOREX_PROVENANCE_BASE,
      truncated: [{ collection: "candles", ticker: PAIR, dropped: 1, reason: "after_at" }],
    });
  });

  it("echoes its config and passes the loop's refusals through", () => {
    const backtestConfig = config(definition({ entry: closeAbove("2"), exit: [pipsStop("100")] }), {
      from: "2024-07-01",
      to: "2024-07-03",
    });
    expect(runOf(forexView({ candles: lead }), backtestConfig).config).toBe(backtestConfig);
    expect(
      computeForexBacktestRun(
        {
          view: forexView({ candles: lead }),
          config: { ...backtestConfig, slippagePips: decimalString("-1") },
        },
        FOREX_PROVENANCE_BASE,
      ),
    ).toMatchObject({ ok: false, error: { code: "invalid_input", path: "config.slippagePips" } });
  });
});
