import { chartReadingKinds, chartReadingThresholds, type ChartReadingKind } from "../../api";
import { breakoutAt, type Breakout } from "./breakout";
import type { ChartBars } from "./chart-series";
import { findFigures, type Figure } from "./figures";
import { findLevels, levelTest, type Level } from "./levels";
import { isInRetracementZone, retracementAt, type Retracement } from "./retracement";
import { findSwings, swingsWithin, type Swing } from "./swings";

export type ChartState = {
  swings: Swing[];
  levels: Level[];
  breakout: Breakout | null;
  retracement: Retracement | null;
  figures: Figure[];
  holding: ChartReadingKind[];
};

export type ChartScan = {
  stateAt(position: number): ChartState;
  startedAt(position: number): ChartReadingKind[];
};

const { lookbackSessions, requiredSessions } = chartReadingThresholds;

export function isReadable(position: number): boolean {
  return position >= requiredSessions - 1;
}

// The one place a session's readings come from: `chartReadings` asks for the latest session and
// `chartReadingOutcomes` for every one, so an occurrence counted in the history is by
// construction a reading the engine would have given at that close. `stateAt(position)` reads no
// bar after `position`.
export function scanChart(bars: ChartBars): ChartScan {
  const swings = findSwings(bars);
  const figures = findFigures(bars, swings);
  const states = new Map<number, ChartState>();
  let levelsOf: { key: string; levels: Level[] } | null = null;

  const levelsAt = (visible: readonly Swing[]): Level[] => {
    const key = `${String(visible[0]?.position)}|${String(visible.length)}|${String(visible.at(-1)?.position)}`;
    if (levelsOf?.key !== key) levelsOf = { key, levels: findLevels(visible) };
    return levelsOf.levels;
  };

  const figuresAt = (position: number): Figure[] =>
    figures.filter((f) => f.confirmed <= position && position <= f.until);

  const stateAt = (position: number): ChartState => {
    const cached = states.get(position);
    if (cached) return cached;
    const visible = swingsWithin(swings, Math.max(0, position - lookbackSessions + 1), position);
    const levels = levelsAt(visible);
    const breakout = breakoutAt(bars, position);
    const retracement = retracementAt(bars, visible, position);
    const held = figuresAt(position);
    const state = {
      swings: visible,
      levels,
      breakout,
      retracement,
      figures: held,
      holding: holdingKinds(bars, position, { levels, breakout, retracement, figures: held }),
    };
    states.set(position, state);
    return state;
  };

  return {
    stateAt,
    startedAt(position) {
      const { holding } = stateAt(position);
      if (bars[position - 1]) {
        const before = stateAt(position - 1).holding;
        return holding.filter((kind) => !before.includes(kind));
      }
      // A figure is read from closes that go back further, so it is known to be new even so.
      const kindsAt = (session: number) => figuresAt(session).map((f): ChartReadingKind => f.kind);
      const before = kindsAt(position - 1);
      const now = kindsAt(position).filter((kind) => !before.includes(kind));
      return holding.filter((kind) => now.includes(kind));
    },
  };
}

function holdingKinds(
  bars: ChartBars,
  position: number,
  state: Pick<ChartState, "levels" | "breakout" | "retracement" | "figures">,
): ChartReadingKind[] {
  const bar = bars[position];
  if (!bar) return [];
  const kinds = new Set<ChartReadingKind>(state.figures.map((f) => f.kind));
  for (const level of state.levels) {
    const test = levelTest(level, bars[position - 1], bar);
    if (test) kinds.add(test);
  }
  if (state.breakout) kinds.add(`breakout_${state.breakout.direction}`);
  if (state.retracement && isInRetracementZone(state.retracement))
    kinds.add(`${state.retracement.direction}swing_retracement`);
  return chartReadingKinds.filter((kind) => kinds.has(kind));
}
