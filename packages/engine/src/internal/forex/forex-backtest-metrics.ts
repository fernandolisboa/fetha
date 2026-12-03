import Decimal from "decimal.js";
import type { DecimalString, ForexAccountCurrency } from "@fetha/contracts";
import type { AccountMoney, Note, Result } from "../../api";
import { RATIO_SCALE, toDecimalString } from "../decimal";
import { assertDefined } from "../invariant";
import { mean, MIN_ANNUALIZED_SESSIONS, sampleStdev } from "../return-stats";
import { forexSessionOfInstant } from "./calendar";
import {
  forexBacktestDefaults,
  type ForexBacktestMetrics,
  type ForexEquityPoint,
  type ForexSimulatedOperation,
  type ForexWalkForwardWindow,
} from "./forex-backtest-types";
import { accountMoneyOf } from "./money";

// One curve point and the two domains it falls in (ADR-0041, ADR-0089 section 9): `observed`
// when it is post-warm-up and holds a bar, `postWarmUp` from the first tradable session on, gaps
// included.
export type ForexCurveSession = {
  point: ForexEquityPoint;
  held: boolean;
  observed: boolean;
  postWarmUp: boolean;
};

// `drawdown = 1 - equity / runningPeak` from a peak that starts at `baseline`, zero while the peak
// is at or below zero: the run's curve and a walk-forward window's rebased one share this rule.
export function withDrawdowns(
  sessions: readonly ForexCurveSession[],
  baseline: Decimal,
): ForexCurveSession[] {
  let peak = baseline;
  return sessions.map((session) => {
    const equity = new Decimal(session.point.equity.minorUnits);
    peak = Decimal.max(peak, equity);
    const drawdown = peak.lte(0) ? new Decimal(0) : new Decimal(1).sub(equity.div(peak));
    return {
      ...session,
      point: { ...session.point, drawdown: toDecimalString(drawdown, RATIO_SCALE) },
    };
  });
}

export type ForexMetricsInput = {
  sessions: readonly ForexCurveSession[];
  baseline: Decimal;
  operations: readonly ForexSimulatedOperation[];
  currency: ForexAccountCurrency;
};

type Annualised = { cagr: DecimalString | null; sharpe: DecimalString | null; notes: Note[] };

// ADR-0089 section 9's guards, in `computeBacktestMetrics`'s order: the 126-session threshold,
// then a non-positive baseline, then a non-positive last equity (cagr) or observed equity
// (sharpe).
function annualised(
  observedEquity: readonly Decimal[],
  equityLast: Decimal,
  baseline: Decimal,
  elapsed: number,
): Annualised {
  const year = new Decimal(forexBacktestDefaults.sessionsPerYear);
  if (observedEquity.length < MIN_ANNUALIZED_SESSIONS) {
    return {
      cagr: null,
      sharpe: null,
      notes: [
        {
          code: "short_window_not_annualized",
          message: `fewer than ${String(MIN_ANNUALIZED_SESSIONS)} sessions; cagr and sharpe are not annualized`,
        },
      ],
    };
  }
  if (baseline.lte(0)) {
    return {
      cagr: null,
      sharpe: null,
      notes: [
        {
          code: "non_positive_equity",
          message:
            "the window's own starting equity is non-positive; every return in it is undefined",
        },
      ],
    };
  }
  const undefinedFigures: string[] = [];
  let cagr: DecimalString | null = null;
  if (equityLast.lte(0)) {
    undefinedFigures.push("cagr");
  } else {
    cagr = toDecimalString(equityLast.div(baseline).pow(year.div(elapsed)).sub(1), RATIO_SCALE);
  }
  let sharpe: DecimalString | null = null;
  if (observedEquity.some((equity) => equity.lte(0))) {
    undefinedFigures.push("sharpe");
  } else {
    // A gap is not in `observedEquity`, so the return across it lands whole on the next observed
    // point; at a zero risk-free rate there is nothing to compound into it (section 9).
    let previous = baseline;
    const returns = observedEquity.map((equity) => {
      const simple = equity.div(previous).sub(1);
      previous = equity;
      return simple;
    });
    const deviation = sampleStdev(returns);
    sharpe =
      deviation === null || deviation.isZero()
        ? null
        : toDecimalString(mean(returns).div(deviation).times(year.sqrt()), RATIO_SCALE);
  }
  const notes: Note[] =
    undefinedFigures.length > 0
      ? [
          {
            code: "non_positive_equity",
            message: `equity is non-positive inside the window; ${undefinedFigures.join(" and ")} undefined`,
          },
        ]
      : [];
  return { cagr, sharpe, notes };
}

function sumMoney(
  amounts: readonly Decimal[],
  currency: ForexAccountCurrency,
  figure: string,
): Result<AccountMoney> {
  const total = amounts.reduce((sum, amount) => sum.add(amount), new Decimal(0));
  return accountMoneyOf(total, currency, "view.candles", figure);
}

function costTotals(
  operations: readonly ForexSimulatedOperation[],
  currency: ForexAccountCurrency,
): Result<Pick<ForexBacktestMetrics, "spread" | "slippage" | "swap">> {
  const minor = (money: AccountMoney): Decimal => new Decimal(money.minorUnits);
  const spread = sumMoney(
    operations.map((op) => minor(op.spread)),
    currency,
    "spread",
  );
  if (!spread.ok) return spread;
  const slippage = sumMoney(
    operations.map((op) => minor(op.slippage)),
    currency,
    "slippage",
  );
  if (!slippage.ok) return slippage;
  const swap = sumMoney(
    operations.map((op) => (op.swap?.amount ? minor(op.swap.amount) : new Decimal(0))),
    currency,
    "swap",
  );
  if (!swap.ok) return swap;
  return { ok: true, value: { spread: spread.value, slippage: slippage.value, swap: swap.value } };
}

// ADR-0089 section 9: `sessions`, the threshold, `sharpe` and `exposure` read the observed
// sessions; `totalReturn`, `maxDrawdown` and cagr's exponent the post-warm-up ones.
export function computeForexMetrics(
  input: ForexMetricsInput,
): Result<{ metrics: ForexBacktestMetrics; notes: Note[] }> {
  const { baseline, operations } = input;
  const observed = input.sessions.filter((session) => session.observed);
  const postWarmUp = input.sessions.filter((session) => session.postWarmUp);
  const equityOf = (session: ForexCurveSession): Decimal =>
    new Decimal(session.point.equity.minorUnits);
  const last = postWarmUp.at(-1);
  const equityLast = last ? equityOf(last) : baseline;
  const { cagr, sharpe, notes } = annualised(
    observed.map(equityOf),
    equityLast,
    baseline,
    postWarmUp.length,
  );
  const totalReturn = baseline.lte(0) ? new Decimal(0) : equityLast.div(baseline).sub(1);
  const maxDrawdown = postWarmUp.reduce(
    (max, session) => Decimal.max(max, new Decimal(session.point.drawdown)),
    new Decimal(0),
  );
  const exposure =
    observed.length === 0
      ? new Decimal(0)
      : new Decimal(observed.filter((session) => session.held).length).div(observed.length);

  const settled = operations
    .filter((op) => op.closeReason !== "period_end")
    .map((op) => new Decimal(op.pnl.minorUnits));
  const wins = settled.filter((pnl) => pnl.gt(0));
  const grossWins = wins.reduce((sum, pnl) => sum.add(pnl), new Decimal(0));
  const grossLosses = settled
    .filter((pnl) => pnl.lt(0))
    .reduce((sum, pnl) => sum.add(pnl.abs()), new Decimal(0));

  const costs = costTotals(operations, input.currency);
  if (!costs.ok) return costs;
  return {
    ok: true,
    value: {
      metrics: {
        sessions: observed.length,
        operations: operations.length,
        totalReturn: toDecimalString(totalReturn, RATIO_SCALE),
        cagr,
        maxDrawdown: toDecimalString(maxDrawdown, RATIO_SCALE),
        sharpe,
        winRate:
          settled.length === 0
            ? null
            : toDecimalString(new Decimal(wins.length).div(settled.length), RATIO_SCALE),
        profitFactor: grossLosses.isZero()
          ? null
          : toDecimalString(grossWins.div(grossLosses), RATIO_SCALE),
        exposure: toDecimalString(exposure, RATIO_SCALE),
        stopOuts: operations.filter((op) => op.closeReason === "stop_out").length,
        ...costs.value,
      },
      notes,
    },
  };
}

export type ForexWalkForwardInput = {
  windowSessions: number;
  sessions: readonly ForexCurveSession[];
  initialCapital: Decimal;
  operations: readonly ForexSimulatedOperation[];
  currency: ForexAccountCurrency;
};

// ADR-0089 section 9, after `walk-forward.ts` and ADR-0023 items 3 and 5: consecutive windows of
// curve points, each on the previous point's equity, its drawdown restarting there, holding the
// operations whose `openedAt` session falls in it.
export function computeForexWalkForward(
  input: ForexWalkForwardInput,
): Result<ForexWalkForwardWindow[]> {
  const { windowSessions, sessions } = input;
  const openedIn = input.operations.map((op) => ({
    op,
    session: forexSessionOfInstant(op.openedAt).date,
  }));
  const windows: ForexWalkForwardWindow[] = [];
  for (let start = 0; start < sessions.length; start += windowSessions) {
    const slice = sessions.slice(start, start + windowSessions);
    const from = assertDefined(slice[0], "walk-forward: a non-empty window").point.session;
    const to = assertDefined(slice.at(-1), "walk-forward: a non-empty window").point.session;
    const previous = sessions[start - 1];
    const baseline = previous
      ? new Decimal(previous.point.equity.minorUnits)
      : input.initialCapital;
    const computed = computeForexMetrics({
      sessions: withDrawdowns(slice, baseline),
      baseline,
      operations: openedIn
        .filter(({ session }) => session >= from && session <= to)
        .map(({ op }) => op),
      currency: input.currency,
    });
    if (!computed.ok) return computed;
    windows.push({ from, to, metrics: computed.value.metrics });
  }
  return { ok: true, value: windows };
}
