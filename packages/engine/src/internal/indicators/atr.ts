import Decimal from "decimal.js";
import { assertPresent } from "../invariant";

export type PriceBar = { high: Decimal; low: Decimal; close: Decimal };

export function trueRanges(bars: readonly PriceBar[]): Decimal[] {
  const ranges: Decimal[] = [];
  for (let i = 1; i < bars.length; i += 1) {
    const bar = assertPresent(bars[i], "trueRanges: missing bar at i");
    const prevClose = assertPresent(bars[i - 1], "trueRanges: missing bar at i - 1").close;
    ranges.push(
      Decimal.max(
        bar.high.sub(bar.low),
        bar.high.sub(prevClose).abs(),
        bar.low.sub(prevClose).abs(),
      ),
    );
  }
  return ranges;
}

export function atr(bars: readonly PriceBar[], length: number): (Decimal | null)[] {
  const result: (Decimal | null)[] = bars.map(() => null);
  if (bars.length <= length) return result;

  const ranges = trueRanges(bars);

  let value = ranges
    .slice(0, length)
    .reduce((acc, tr) => acc.add(tr), new Decimal(0))
    .div(length);
  result[length] = value;

  for (let i = length; i < ranges.length; i += 1) {
    const trueRange = assertPresent(ranges[i], "atr: missing true range at i");
    value = value
      .mul(length - 1)
      .add(trueRange)
      .div(length);
    result[i + 1] = value;
  }

  return result;
}
