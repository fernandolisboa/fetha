"use client";

import { AxisBottom, AxisLeft } from "@visx/axis";
import { Group } from "@visx/group";
import { ParentSize } from "@visx/responsive";
import { scaleLinear } from "@visx/scale";
import { Bar } from "@visx/shape";
import { Decimal } from "decimal.js";

import { t } from "../strings";

const labels = t.report.histogram;

const MARGIN = { top: 8, right: 24, bottom: 28, left: 40 };
const HEIGHT = 180;
const MIN_BINS = 12;
// Two more may be added past the capped ends, for 40 in all.
const MAX_INNER_BINS = 38;
// A return this many interquartile ranges outside the quartiles goes to a capped end bar.
const FENCE = 3;
const MIN_STEP = new Decimal("0.000001");
const NICE_DIGITS = ["1", "2", "2.5", "5"];
// Tick labels are 10px mono, 0.6em a glyph, kept a few pixels apart.
const LABEL_CHAR_WIDTH = 6;
const LABEL_GAP = 10;

export interface Bin {
  // `null` on the open side of a capped end bar.
  lower: number | null;
  upper: number | null;
  count: number;
  tone: "down" | "up";
}

export interface Histogram {
  bins: Bin[];
  unchanged: number;
  step: number;
  // The inner bars span `-negative * step` to `positive * step`, so zero is always an edge.
  negative: number;
  positive: number;
  decimals: number;
}

// True minus and pt-BR's comma decimal separator (DESIGN.md "Formatting (pt-BR)"); a value that
// rounds to zero never carries the sign.
export function percentLabel(fraction: number, decimals: number): string {
  const percent = new Decimal(fraction).times(100);
  const rounded = percent.abs().toDecimalPlaces(decimals);
  const formatted = rounded.toNumber().toLocaleString("pt-BR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${!rounded.isZero() && percent.isNegative() ? "−" : ""}${formatted}%`;
}

function quantile(sorted: readonly number[], q: number): number {
  const position = (sorted.length - 1) * q;
  const low = sorted[Math.floor(position)] ?? 0;
  const high = sorted[Math.ceil(position)] ?? low;
  return low + (high - low) * (position - Math.floor(position));
}

function sideCounts(low: number, high: number, step: Decimal) {
  return {
    negative: new Decimal(-low).div(step).ceil().toNumber(),
    positive: new Decimal(high).div(step).ceil().toNumber(),
  };
}

// The readable step whose bin count is closest to `target` inside the allowed range.
function niceStep(low: number, high: number, target: number): Decimal {
  const magnitude = Math.floor(Math.log10((high - low) / target));
  const candidates = [-1, 0, 1].flatMap((offset) =>
    NICE_DIGITS.map((digit) => new Decimal(digit).times(new Decimal(10).pow(magnitude + offset))),
  );
  const distance = (step: Decimal) => {
    const { negative, positive } = sideCounts(low, high, step);
    const count = negative + positive;
    const outside = count < MIN_BINS || count > MAX_INNER_BINS ? 1000 : 0;
    return outside + Math.abs(count - target);
  };
  const best = candidates.reduce((a, b) => (distance(b) < distance(a) ? b : a));
  return Decimal.max(best, MIN_STEP);
}

export function buildHistogram(returns: readonly number[]): Histogram {
  const values = returns.filter((value) => value !== 0).sort((a, b) => a - b);
  const unchanged = returns.length - values.length;
  const min = values[0];
  const max = values.at(-1);
  if (min === undefined || max === undefined) {
    return { bins: [], unchanged, step: 0, negative: 0, positive: 0, decimals: 0 };
  }
  const q1 = quantile(values, 0.25);
  const q3 = quantile(values, 0.75);
  const iqr = q3 - q1;
  const low = Math.min(0, iqr > 0 ? Math.max(min, q1 - FENCE * iqr) : min);
  const high = Math.max(0, iqr > 0 ? Math.min(max, q3 + FENCE * iqr) : max);
  // Freedman–Diaconis; with no interquartile spread, the square-root rule.
  const width = iqr > 0 ? (2 * iqr) / Math.cbrt(values.length) : 0;
  const wanted = width > 0 ? (high - low) / width : Math.sqrt(values.length);
  const target = Math.min(MAX_INNER_BINS, Math.max(MIN_BINS, Math.ceil(wanted)));
  const step = niceStep(low, high, target);
  const { negative, positive: reached } = sideCounts(low, high, step);
  // Returns a hair apart stop at the smallest step: empty bars make up the minimum.
  const positive = Math.max(reached, MIN_BINS - negative);
  const edge = (k: number) => step.times(k).toNumber();

  const bins: Bin[] = Array.from({ length: negative + positive }, (_, index) => {
    const k = index - negative;
    return { lower: edge(k), upper: edge(k + 1), count: 0, tone: k < 0 ? "down" : "up" };
  });
  const below: Bin = { lower: null, upper: edge(-negative), count: 0, tone: "down" };
  const above: Bin = { lower: edge(positive), upper: null, count: 0, tone: "up" };

  for (const value of values) {
    if (value < edge(-negative)) below.count += 1;
    else if (value > edge(positive)) above.count += 1;
    else {
      const k = new Decimal(value).div(step).floor().toNumber();
      const bin = bins[Math.min(k, positive - 1) + negative];
      if (bin) bin.count += 1;
    }
  }

  return {
    bins: [...(below.count > 0 ? [below] : []), ...bins, ...(above.count > 0 ? [above] : [])],
    unchanged,
    step: step.toNumber(),
    negative,
    positive,
    decimals: Math.min(4, step.times(100).decimalPlaces()),
  };
}

export function binTitle(bin: Bin, decimals: number): string {
  const label = (value: number) => percentLabel(value, decimals);
  const range =
    bin.lower === null
      ? labels.below(label(bin.upper ?? 0))
      : bin.upper === null
        ? labels.above(label(bin.lower))
        : labels.between(label(bin.lower), label(bin.upper));
  return `${range}: ${labels.count(bin.count)}`;
}

// Every `stride`-th inner edge counted from zero, so zero is always labelled and none repeats.
export function edgeTicks(histogram: Histogram, maxTicks: number): number[] {
  const { negative, positive, step } = histogram;
  const stride = Math.max(1, Math.ceil((negative + positive) / Math.max(1, maxTicks - 1)));
  const ticks: number[] = [];
  for (let k = -negative; k <= positive; k += 1) {
    if (k % stride === 0) ticks.push(new Decimal(step).times(k).toNumber());
  }
  return ticks;
}

function Chart({ width, histogram }: { width: number; histogram: Histogram }) {
  const { bins, step, negative, positive, decimals } = histogram;
  const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const domainLow = -step * (negative + (bins[0]?.lower === null ? 1 : 0));
  const domainHigh = step * (positive + (bins.at(-1)?.upper === null ? 1 : 0));

  const xScale = scaleLinear<number>({ domain: [domainLow, domainHigh], range: [0, innerWidth] });
  const yScale = scaleLinear<number>({
    domain: [0, Math.max(1, ...bins.map((bin) => bin.count))],
    range: [innerHeight, 0],
    nice: true,
  });
  const labelWidth =
    Math.max(
      percentLabel(-step * negative, decimals).length,
      percentLabel(step * positive, decimals).length,
    ) *
      LABEL_CHAR_WIDTH +
    LABEL_GAP;
  const maxTicks = Math.floor((xScale(step * positive) - xScale(-step * negative)) / labelWidth);

  return (
    <svg width={width} height={HEIGHT} role="img" aria-label="Distribuição de retornos">
      <Group left={MARGIN.left} top={MARGIN.top}>
        {bins.map((bin) => {
          const x = xScale(bin.lower ?? domainLow);
          return (
            <Bar
              key={String(bin.lower)}
              x={x + 0.5}
              y={yScale(bin.count)}
              width={Math.max(0, xScale(bin.upper ?? domainHigh) - x - 1)}
              height={innerHeight - yScale(bin.count)}
              fill={bin.tone === "down" ? "var(--down)" : "var(--up)"}
              fillOpacity={0.7}
            >
              <title>{binTitle(bin, decimals)}</title>
            </Bar>
          );
        })}
        <AxisLeft
          scale={yScale}
          stroke="var(--line-soft)"
          tickStroke="var(--line-soft)"
          tickLabelProps={{ fill: "var(--muted)", fontSize: 11, fontFamily: "var(--font-mono)" }}
          numTicks={3}
        />
        <AxisBottom
          top={innerHeight}
          scale={xScale}
          stroke="var(--line-soft)"
          tickStroke="var(--line-soft)"
          tickValues={edgeTicks(histogram, maxTicks)}
          tickFormat={(value) => percentLabel(Number(value), decimals)}
          tickLabelProps={{ fill: "var(--muted)", fontSize: 10, fontFamily: "var(--font-mono)" }}
        />
      </Group>
    </svg>
  );
}

export function DistributionChart({ returns }: { returns: number[] }) {
  if (returns.length === 0) {
    return null;
  }
  const histogram = buildHistogram(returns);
  if (histogram.bins.length === 0) {
    return <p className="text-muted-foreground text-sm">{t.report.distributionFlat}</p>;
  }
  const { bins, decimals, unchanged } = histogram;
  const first = bins[0];
  const last = bins.at(-1);
  return (
    <div className="flex flex-col gap-1">
      <ParentSize style={{ height: HEIGHT }}>
        {({ width }) => <Chart width={width} histogram={histogram} />}
      </ParentSize>
      <div className="text-muted-foreground text-xs">
        {first?.lower === null ? (
          <p>{labels.cappedBelow(percentLabel(first.upper ?? 0, decimals))}</p>
        ) : null}
        {last?.upper === null ? (
          <p>{labels.cappedAbove(percentLabel(last.lower ?? 0, decimals))}</p>
        ) : null}
        {unchanged > 0 ? <p>{labels.unchanged(unchanged)}</p> : null}
      </div>
    </div>
  );
}
