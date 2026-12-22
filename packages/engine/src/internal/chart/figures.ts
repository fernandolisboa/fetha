import type Decimal from "decimal.js";
import { chartReadingThresholds, type ChartFigureKind, type ChartSwingKind } from "../../api";
import type { ChartBars } from "./chart-series";
import { confirmedAt, isBeyond, isWithinTolerance, swingsWithin, type Swing } from "./swings";

type Point = { position: number; price: Decimal };

// A figure whose last swing is known, waiting for a close beyond its neckline.
type Candidate = {
  kind: ChartFigureKind;
  points: Point[];
  neckline: [Point, Point];
  // A close past this price undoes the figure, before or after it is confirmed.
  invalidation: Decimal;
};

export type Figure = {
  kind: ChartFigureKind;
  points: Point[];
  neckline: { from: Point; to: Point };
  confirmed: number;
  // The last session the figure holds at.
  until: number;
};

const {
  lookbackSessions,
  doubleSeparationSessions,
  figureConfirmationSessions,
  figureHoldingSessions,
} = chartReadingThresholds;

const opposite = { high: "low", low: "high" } as const satisfies Record<
  ChartSwingKind,
  ChartSwingKind
>;
const headAndShoulders = {
  high: "head_and_shoulders",
  low: "inverse_head_and_shoulders",
} as const satisfies Record<ChartSwingKind, ChartFigureKind>;
const double = { high: "double_top", low: "double_bottom" } as const satisfies Record<
  ChartSwingKind,
  ChartFigureKind
>;

// Every figure confirmed in the series, by confirmation. `swings` is oldest first.
export function findFigures(bars: ChartBars, swings: readonly Swing[]): Figure[] {
  const figures: Figure[] = [];
  for (const last of swings) {
    const known = confirmedAt(last);
    const from = Math.max(0, known - lookbackSessions + 1);
    const before = swingsWithin(swings, from, known).filter((s) => s.position < last.position);
    for (const candidate of [
      headAndShouldersEndingAt(last, before, swings),
      doubleEndingAt(last, before, bars),
    ]) {
      const figure = candidate && confirm(candidate, last, bars);
      if (figure) figures.push(figure);
    }
  }
  return figures.sort((a, b) => a.confirmed - b.confirmed);
}

// Lo, Mamaysky and Wang (2000), definition 1, over five consecutive alternating extremes.
function headAndShouldersEndingAt(
  last: Swing,
  before: readonly Swing[],
  swings: readonly Swing[],
): Candidate | null {
  const extremes = alternatingExtremes(last, before, swings);
  if (extremes === null) return null;
  const [e1, e2, e3, e4, e5] = extremes;
  const matches =
    isBeyond(e3.price, e1.price, last.kind) &&
    isBeyond(e3.price, e5.price, last.kind) &&
    isWithinTolerance(e1.price, e5.price) &&
    isWithinTolerance(e2.price, e4.price);
  if (!matches) return null;
  return {
    kind: headAndShoulders[last.kind],
    points: [e1, e2, e3, e4, e5],
    neckline: [e2, e4],
    invalidation: e5.price,
  };
}

// The last five extremes up to `last`, alternating between highs and lows: of consecutive swings
// of one kind only the furthest counts. A session that is both a swing high and a swing low has
// no order between the two and is left out. Null when `last` is not the furthest of its own run.
function alternatingExtremes(
  last: Swing,
  before: readonly Swing[],
  swings: readonly Swing[],
): [Swing, Swing, Swing, Swing, Swing] | null {
  const isAmbiguous = (swing: Swing): boolean =>
    swings.some((s) => s.position === swing.position && s.kind !== swing.kind);
  if (isAmbiguous(last)) return null;
  const extremes: Swing[] = [last];
  for (const swing of [...before].reverse()) {
    if (isAmbiguous(swing)) continue;
    const current = extremes.at(-1);
    if (current?.kind === swing.kind) {
      if (isBeyond(current.price, swing.price, swing.kind)) continue;
      if (current === last) return null;
      extremes[extremes.length - 1] = swing;
    } else {
      if (extremes.length === 5) break;
      extremes.push(swing);
    }
  }
  const [e5, e4, e3, e2, e1] = extremes;
  return e1 && e2 && e3 && e4 && e5 ? [e1, e2, e3, e4, e5] : null;
}

// Lo, Mamaysky and Wang (2000), definition 5, with the trough between the two tops as neckline
// (Edwards and Magee), itself further from them than the tolerance that calls them equal. The
// nearest earlier top that qualifies is the one used.
function doubleEndingAt(last: Swing, before: readonly Swing[], bars: ChartBars): Candidate | null {
  const { kind } = last;
  const tops = new Map(before.filter((s) => s.kind === kind).map((s) => [s.position, s]));
  const earliest = before[0]?.position ?? last.position;
  let trough: Point | null = null;
  let highest: Decimal | null = null;
  for (let position = last.position - 1; position >= earliest; position -= 1) {
    const bar = bars[position];
    if (!bar) continue;
    const first = tops.get(position);
    if (first && trough && highest && last.position - position > doubleSeparationSessions) {
      const further = isBeyond(first.price, last.price, kind) ? first.price : last.price;
      const nearer = further === first.price ? last.price : first.price;
      const matches =
        isWithinTolerance(first.price, last.price) &&
        !isBeyond(highest, further, kind) &&
        !isWithinTolerance(trough.price, nearer);
      if (matches) {
        return {
          kind: double[kind],
          points: [first, trough, last],
          neckline: [trough, trough],
          invalidation: further,
        };
      }
    }
    const far = bar[kind];
    const near = bar[opposite[kind]];
    if (highest === null || isBeyond(far, highest, kind)) highest = far;
    if (trough === null || !isBeyond(trough.price, near, opposite[kind]))
      trough = { position, price: near };
  }
  return null;
}

// Confirmed at the first close beyond the neckline from the session the last swing is known at,
// within `figureConfirmationSessions` of that swing.
function confirm(candidate: Candidate, last: Swing, bars: ChartBars): Figure | null {
  const { kind, points, neckline, invalidation } = candidate;
  const deadline = Math.min(last.position + figureConfirmationSessions, bars.length - 1);
  for (let position = last.position + 1; position <= deadline; position += 1) {
    const close = bars[position]?.close;
    if (!close) continue;
    if (isBeyond(close, invalidation, last.kind)) return null;
    if (position < confirmedAt(last)) continue;
    if (!isBeyondNeckline(close, neckline, position, last.kind)) continue;
    return {
      kind,
      points,
      neckline: {
        from: neckline[0],
        to: { position, price: necklinePrice(neckline, position) },
      },
      confirmed: position,
      until: holdsUntil(position, invalidation, last.kind, bars),
    };
  }
  return null;
}

// Cross-multiplied, so the comparison is exact: the neckline's own price at a session divides.
function isBeyondNeckline(
  close: Decimal,
  [from, to]: [Point, Point],
  position: number,
  kind: ChartSwingKind,
): boolean {
  const run = to.position - from.position;
  if (run === 0) return isBeyond(close, from.price, opposite[kind]);
  const rise = to.price.sub(from.price).mul(position - from.position);
  return isBeyond(close.sub(from.price).mul(run), rise, opposite[kind]);
}

function necklinePrice([from, to]: [Point, Point], position: number): Decimal {
  const run = to.position - from.position;
  if (run === 0) return from.price;
  return from.price.add(
    to.price
      .sub(from.price)
      .mul(position - from.position)
      .div(run),
  );
}

function holdsUntil(
  confirmed: number,
  invalidation: Decimal,
  kind: ChartSwingKind,
  bars: ChartBars,
): number {
  const end = confirmed + figureHoldingSessions - 1;
  for (let position = confirmed + 1; position <= Math.min(end, bars.length - 1); position += 1) {
    const close = bars[position]?.close;
    if (close && isBeyond(close, invalidation, kind)) return position - 1;
  }
  return end;
}
