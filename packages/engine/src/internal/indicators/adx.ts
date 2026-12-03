import Decimal from "decimal.js";
import { assertPresent } from "../invariant";
import { trueRanges, type PriceBar } from "./atr";

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

function wilderSmooth(values: readonly Decimal[], length: number): Decimal[] {
  let value = values
    .slice(0, length)
    .reduce((acc, v) => acc.add(v), ZERO)
    .div(length);
  const smoothed = [value];
  for (let i = length; i < values.length; i += 1) {
    value = value
      .mul(length - 1)
      .add(assertPresent(values[i], "adx: missing value at i"))
      .div(length);
    smoothed.push(value);
  }
  return smoothed;
}

export function adx(bars: readonly PriceBar[], length: number): (Decimal | null)[] {
  const result: (Decimal | null)[] = bars.map(() => null);
  if (bars.length < 2 * length) return result;

  const plusMoves: Decimal[] = [];
  const minusMoves: Decimal[] = [];
  for (let i = 1; i < bars.length; i += 1) {
    const bar = assertPresent(bars[i], "adx: missing bar at i");
    const prev = assertPresent(bars[i - 1], "adx: missing bar at i - 1");
    const upMove = bar.high.sub(prev.high);
    const downMove = prev.low.sub(bar.low);
    plusMoves.push(upMove.gt(downMove) && upMove.gt(0) ? upMove : ZERO);
    minusMoves.push(downMove.gt(upMove) && downMove.gt(0) ? downMove : ZERO);
  }

  const smoothedTr = wilderSmooth(trueRanges(bars), length);
  const smoothedPlus = wilderSmooth(plusMoves, length);
  const smoothedMinus = wilderSmooth(minusMoves, length);

  const directionalIndexes = smoothedTr.map((tr, i) => {
    if (tr.isZero()) return ZERO;
    const plusDi = HUNDRED.mul(assertPresent(smoothedPlus[i], "adx: missing +DM")).div(tr);
    const minusDi = HUNDRED.mul(assertPresent(smoothedMinus[i], "adx: missing -DM")).div(tr);
    const sum = plusDi.add(minusDi);
    return sum.isZero() ? ZERO : HUNDRED.mul(plusDi.sub(minusDi).abs()).div(sum);
  });

  wilderSmooth(directionalIndexes, length).forEach((value, i) => {
    result[2 * length - 1 + i] = value;
  });
  return result;
}
