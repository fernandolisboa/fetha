import type { DecimalString } from "@fetha/contracts";
import type { PayoffPoint } from "@fetha/engine";

const AXIS_PRICE = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

export function formatAxisPrice(value: number): string {
  return AXIS_PRICE.format(value);
}

// The pointer snaps to the engine's own samples (each strike, each break-even, 0.8/1/1.2 of spot),
// so the read-out never shows a value the engine did not compute.
export function nearestIndex(xs: readonly number[], x: number): number | null {
  let nearest: number | null = null;
  xs.forEach((candidate, index) => {
    const best = nearest === null ? undefined : xs[nearest];
    if (best === undefined || Math.abs(candidate - x) < Math.abs(best - x)) nearest = index;
  });
  return nearest;
}

// Any scale with an `invert` (the real `scaleLinear` the chart already draws its own price axis
// with, in production): kept as a narrow interface, not the full visx type, so this stays a pure
// function a test can call against a bare fake.
export interface InvertibleScale {
  invert(value: number): number;
}

// Drag-to-adjust's own pixel→strike mapping (ticket #380): a pointer position on the chart's own
// price axis, inverted through the exact same scale the axis is drawn with (never a second,
// reconstructed one — the caller passes its own `xScale`), then snapped to the nearest of the
// given candidates by `nearestIndex`'s own rule (ties resolve to the lower one, for candidates
// supplied ascending, as every caller here already sorts strikes). Callers restrict `candidates`
// to traded strikes only, so a handle can never land on one nothing traded at the anchor session,
// even while it visually passes over a dimmed, untraded tick during the drag.
export function nearestStrikeAtPixel(
  scale: InvertibleScale,
  pixelX: number,
  candidates: readonly number[],
): number | null {
  const price = scale.invert(pixelX);
  const index = nearestIndex(candidates, price);
  return index === null ? null : (candidates[index] ?? null);
}

// Break-even labels sit above the zero line; one closer than `minGap` pixels to the label before it
// drops below the line instead, so a narrow butterfly's two labels never print over each other.
export function staggeredBelow(xs: readonly number[], minGap: number): boolean[] {
  const below: boolean[] = [];
  xs.forEach((x, index) => {
    const previous = xs[index - 1];
    const previousBelow = below[index - 1] ?? true;
    below.push(previous !== undefined && !previousBelow && x - previous < minGap);
  });
  return below;
}

// A max gain or max loss guide is drawn only where it falls inside the plotted range: a long stock
// leg's max loss sits at a price of zero, far left of the 0.8x spot the chart starts at.
export function guideVisible(pnl: number, maxAbsPnl: number): boolean {
  return pnl !== 0 && Math.abs(pnl) <= maxAbsPnl;
}

export function guideLabelY(
  y: number,
  side: "gain" | "loss",
  innerHeight: number,
  lineHeight: number,
): number {
  const above = y - 4;
  const below = y + lineHeight;
  if (side === "gain") return above - lineHeight + 4 < 0 ? below : above;
  return below > innerHeight ? above : below;
}

type Sample = { underlying: number; pnl: number };

function kinks(samples: readonly Sample[]): number[] {
  const slope = (a: Sample, b: Sample) => (b.pnl - a.pnl) / (b.underlying - a.underlying);
  return samples.flatMap((sample, index) => {
    const before = samples[index - 1];
    const after = samples[index + 1];
    if (!before || !after) return [];
    return Math.abs(slope(before, sample) - slope(sample, after)) > 1e-9 ? [sample.underlying] : [];
  });
}

// The engine samples 0.8x to 1.2x of spot, so a one-point spread near expiry bends inside a sliver
// of the chart. The focused window spans the kinks, break-evens and spot with a margin of three
// quarters of that span, at least 5% of spot each side, and never leaves the sampled range.
export function focusWindow(
  samples: readonly Sample[],
  spot: number,
  breakEvens: readonly number[],
): [number, number] {
  const first = samples[0]?.underlying ?? spot;
  const last = samples.at(-1)?.underlying ?? spot;
  const marks = [...kinks(samples), ...breakEvens, spot];
  const low = Math.min(...marks);
  const high = Math.max(...marks);
  const margin = Math.max((high - low) * 0.75, spot * 0.05);
  return [Math.max(first, low - margin), Math.min(last, high + margin)];
}

// The engine's outermost spot samples (packages/engine price-operation.ts), rounded to a price.
const SPOT_RANGE = { lower: 0.8, upper: 1.2 };
const SAMPLE_TOLERANCE = 0.01;

// The price axis: the focused window (or every sample), widened until each break-even and the spot
// have at least 5% of spot, and 15% of their span, on both sides, so both sides of a crossing of
// zero are drawn even when the engine's samples stop at it. It widens past an outermost sample only
// when that sample is a break-even or the engine's own 0.8x / 1.2x of spot, where the expiry line
// goes on straight. Past an outermost strike the slope changes and the samples do not say to what,
// so the axis stops there: the break-even is already inside.
export function priceDomain(
  samples: readonly Sample[],
  spot: number,
  breakEvens: readonly number[],
  framed: boolean,
): [number, number] {
  const [from, to] = framed
    ? focusWindow(samples, spot, breakEvens)
    : [samples[0]?.underlying ?? spot, samples.at(-1)?.underlying ?? spot];
  const marks = [...breakEvens, spot];
  const low = Math.min(...marks);
  const high = Math.max(...marks);
  const room = Math.max(spot * 0.05, (high - low) * 0.15);
  const first = samples[0]?.underlying ?? spot;
  const last = samples.at(-1)?.underlying ?? spot;
  const straightPast = (edge: number, factor: number) =>
    [...breakEvens, spot * factor].some((mark) => Math.abs(edge - mark) < SAMPLE_TOLERANCE);
  const floor = straightPast(first, SPOT_RANGE.lower) ? 0 : first;
  const ceiling = straightPast(last, SPOT_RANGE.upper) ? Infinity : last;
  return [
    Math.max(floor, Math.min(from, low - room)),
    Math.min(ceiling, Math.max(to, high + room)),
  ];
}

// Carries the outermost segments of the expiry payoff to the edges `priceDomain` allows. The
// engine's own maximum gain and loss bound them, for a break-even that sits exactly on a strike.
// The extended values are drawn and size the y axis, never printed.
export function expiryCurve(
  samples: readonly Sample[],
  [low, high]: readonly [number, number],
  {
    maxGain,
    maxLoss,
  }: { maxGain?: number | "unbounded" | undefined; maxLoss?: number | "unbounded" | undefined },
): Sample[] {
  const ceiling = typeof maxGain === "number" ? maxGain : Infinity;
  const floor = typeof maxLoss === "number" ? -maxLoss : -Infinity;
  const extend = (a: Sample, b: Sample, underlying: number): Sample => ({
    underlying,
    pnl: Math.max(floor, Math.min(ceiling, lineAt(a, b, underlying))),
  });
  const [first, second] = samples;
  const last = samples.at(-1);
  const beforeLast = samples.at(-2);
  if (!first || !second || !last || !beforeLast) return [...samples];
  return [
    ...(low < first.underlying ? [extend(first, second, low)] : []),
    ...samples,
    ...(high > last.underlying ? [extend(beforeLast, last, high)] : []),
  ];
}

function lineAt(a: Sample, b: Sample, underlying: number): number {
  return a.pnl + ((b.pnl - a.pnl) * (underlying - a.underlying)) / (b.underlying - a.underlying);
}

// Linear between samples and held at the end values outside them: the T+0 curve is not linear,
// so it is never carried past its last sample. It only sizes the y axis and is never printed.
export function pnlAt(samples: readonly Sample[], underlying: number): number {
  const after = samples.findIndex((sample) => sample.underlying >= underlying);
  if (after <= 0) return (after === 0 ? samples[0] : samples.at(-1))?.pnl ?? 0;
  const a = samples[after - 1];
  const b = samples[after];
  if (!a || !b) return 0;
  return lineAt(a, b, underlying);
}

// The engine samples the T+0 curve at every underlying the expiry curve has (ADR-0077), so the
// read-out pairs the two by the engine's own price string; pricing stored before the curve existed
// has none, and the read-out then shows the expiry value alone.
export function pnlNowAt(
  points: readonly PayoffPoint[] | null | undefined,
  underlying: DecimalString,
): PayoffPoint["pnl"] | null {
  return points?.find((point) => point.underlying === underlying)?.pnl ?? null;
}
