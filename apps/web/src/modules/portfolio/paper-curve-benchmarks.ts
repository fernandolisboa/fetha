import { Decimal } from "decimal.js";
import { decimalStringSchema, type DecimalString } from "@fetha/contracts";

const DRAWDOWN_SCALE = 6;
// docs/adr/0091 "Benchmarks": CDI is quoted per business day on a 252-session year.
const SESSIONS_PER_YEAR = 252;

function toCentavos(value: Decimal): number {
  return value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

// The magnitude of the drop from the running peak, as a fraction: the formula and scale of the
// backtest's own `EquityPoint.drawdown`, so both reports read the same.
export function drawdowns(equities: readonly number[]): DecimalString[] {
  let peak = -Infinity;
  return equities.map((equity) => {
    peak = Math.max(peak, equity);
    const drawdown = peak <= 0 ? new Decimal(0) : new Decimal(1).sub(new Decimal(equity).div(peak));
    return decimalStringSchema.parse(drawdown.toFixed(DRAWDOWN_SCALE));
  });
}

// `annualRates[i]` is the CDI annual rate (a fraction) visible at session i's close. The first
// session is the starting point, so its own rate never accrues.
export function cdiBenchmark(
  startEquity: number,
  annualRates: readonly (DecimalString | null)[],
): number[] | null {
  let value = new Decimal(startEquity);
  const values: number[] = [];
  for (const [index, rate] of annualRates.entries()) {
    if (index > 0) {
      if (rate === null) return null;
      value = value.mul(new Decimal(1).add(rate).pow(new Decimal(1).div(SESSIONS_PER_YEAR)));
    }
    values.push(toCentavos(value));
  }
  return values;
}

// `closes[i]` is IBOV11's close visible at session i's close; a session without one keeps the
// last close seen.
export function ibovBenchmark(
  startEquity: number,
  closes: readonly (DecimalString | null)[],
): number[] | null {
  const [first] = closes;
  if (first === null || first === undefined) return null;
  const base = new Decimal(first);
  let last = base;
  return closes.map((close) => {
    if (close !== null) last = new Decimal(close);
    return toCentavos(new Decimal(startEquity).mul(last).div(base));
  });
}
