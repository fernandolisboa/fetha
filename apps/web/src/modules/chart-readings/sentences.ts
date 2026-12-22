import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";
import type {
  ChartFigure,
  ChartOutcome,
  ChartPriceJump,
  ChartReadingKind,
  ChartReadings,
  ChartRetracement,
} from "@fetha/engine";

import { formatPriceBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";

import { t } from "./strings";

const strings = t.sentences;

export type ChartReadingState = "started" | "holding" | "drawn";

export interface ChartReadingItem {
  id: string;
  name: string;
  state: ChartReadingState;
  sentences: string[];
  kinds: ChartReadingKind[];
  // The levels item's first sentence, taken apart: the joined one has no length bound.
  levels?: { intro: string; supports: string[]; resistances: string[] };
}

export interface ChartOutcomesRecord {
  tickers: number;
  fromSession: string | null;
  toSession: string | null;
  outcomes: ChartOutcome[];
}

function stateOf(readings: ChartReadings, kinds: readonly ChartReadingKind[]): ChartReadingState {
  if (kinds.some((kind) => readings.started.includes(kind))) return "started";
  return kinds.some((kind) => readings.holding.includes(kind)) ? "holding" : "drawn";
}

function retracedShare(retracement: ChartRetracement): string {
  return formatPercent(new Decimal(retracement.retraced).toFixed(3) as DecimalString);
}

function volumeText(ratio: DecimalString | null): string | null {
  return ratio === null ? null : strings.volume(formatDecimal(ratio, 1));
}

function levelsItem(readings: ChartReadings): ChartReadingItem[] {
  const { levels, thresholds } = readings;
  if (levels.length === 0) return [];
  const prices = (role: "support" | "resistance") =>
    levels.filter((level) => level.role === role).map((level) => formatPriceBRL(level.price));
  const supportPrices = prices("support");
  const resistancePrices = prices("resistance");
  const supports = supportPrices.join(", ");
  const resistances = resistancePrices.join(", ");
  const intro = strings.levels(thresholds.levelTurns, thresholds.lookbackSessions);
  const base = [
    intro,
    supports ? strings.supports(supports) : "",
    resistances ? strings.resistances(resistances) : "",
  ]
    .filter(Boolean)
    .join(" ");
  const tests = levels.flatMap((level) => {
    if (level.test === null) return [];
    const price = formatPriceBRL(level.price);
    return [
      level.test === "support_test" ? strings.supportTest(price) : strings.resistanceTest(price),
    ];
  });
  const tested = (["support_test", "resistance_test"] as const).filter((kind) =>
    levels.some((level) => level.test === kind),
  );
  const kinds: ChartReadingKind[] =
    tested.length > 0 ? [...tested] : ["support_test", "resistance_test"];
  return [
    {
      id: "levels",
      name: t.panel.names.levels,
      state: stateOf(readings, tested),
      sentences: [base, ...tests],
      kinds,
      levels: { intro, supports: supportPrices, resistances: resistancePrices },
    },
  ];
}

function breakoutItem(readings: ChartReadings): ChartReadingItem[] {
  const { breakout, thresholds } = readings;
  if (!breakout) return [];
  const up = breakout.direction === "up";
  const kind = up ? "breakout_up" : "breakout_down";
  const sentence = (up ? strings.breakoutUp : strings.breakoutDown)(
    formatPriceBRL(breakout.level),
    thresholds.breakoutSessions,
    volumeText(breakout.volumeRatio),
  );
  return [
    {
      id: "breakout",
      name: t.panel.names.breakout,
      state: stateOf(readings, [kind]),
      sentences: [sentence],
      kinds: [kind],
    },
  ];
}

function retracementItem(readings: ChartReadings): ChartReadingItem[] {
  const { retracement, thresholds } = readings;
  if (!retracement) return [];
  const up = retracement.direction === "up";
  const kind = up ? "upswing_retracement" : "downswing_retracement";
  const ratios = thresholds.retracementRatios;
  const low = formatPercent(ratios[0] as DecimalString);
  const high = formatPercent(ratios[2] as DecimalString);
  const move = (up ? strings.upswing : strings.downswing)(
    formatPriceBRL(retracement.start.price),
    formatPriceBRL(retracement.end.price),
    retracedShare(retracement),
  );
  const band = readings.holding.includes(kind)
    ? (up ? strings.upswingInside : strings.downswingInside)(low, high)
    : strings.outsideBand(low, high);
  return [
    {
      id: "retracement",
      name: t.panel.names.retracement,
      state: stateOf(readings, [kind]),
      sentences: [`${move} ${band}`],
      kinds: [kind],
    },
  ];
}

export function figureSentence(figure: ChartFigure): string {
  const date = formatSessionDate(figure.confirmedAt);
  switch (figure.kind) {
    case "head_and_shoulders":
    case "inverse_head_and_shoulders":
      return strings.figure[figure.kind](date);
    case "double_top":
    case "double_bottom":
      return strings.figure[figure.kind](
        date,
        formatPriceBRL(figure.points[0]?.price ?? figure.neckline.to.price),
      );
  }
}

export function chartReadingItems(readings: ChartReadings): ChartReadingItem[] {
  return [
    ...levelsItem(readings),
    ...breakoutItem(readings),
    ...retracementItem(readings),
    ...readings.figures.map((figure) => ({
      id: `${figure.kind}-${figure.confirmedAt}-${figure.points[0]?.session ?? ""}`,
      name: t.panel.names[figure.kind],
      state: stateOf(readings, [figure.kind]),
      sentences: [figureSentence(figure)],
      kinds: [figure.kind],
    })),
  ];
}

export function priceJumpSentence(jump: ChartPriceJump): string {
  return strings.priceJump(formatSessionDate(jump.session), formatPercent(jump.ratio));
}

export function recordFooter(outcomes: ChartOutcomesRecord | null): string | null {
  if (!outcomes) return t.panel.noOutcomes;
  const { tickers, fromSession, toSession } = outcomes;
  if (!fromSession || !toSession) return null;
  return t.panel.footer(tickers, formatSessionDate(fromSession), formatSessionDate(toSession));
}

export function rateText(rate: DecimalString): string {
  return formatPercent(new Decimal(rate).toFixed(3) as DecimalString);
}

export function readingQuestion(ticker: string, kind: ChartReadingKind): string {
  switch (kind) {
    case "support_test":
    case "resistance_test":
      return t.ask.levels(ticker);
    case "breakout_up":
    case "breakout_down":
      return t.ask[kind](ticker);
    case "upswing_retracement":
    case "downswing_retracement":
      return t.ask.retracement(ticker);
    case "head_and_shoulders":
    case "inverse_head_and_shoulders":
    case "double_top":
    case "double_bottom":
      return t.ask[kind](ticker);
  }
}

export function noticeSentence(kind: ChartReadingKind, readings: ChartReadings): string | null {
  const sentence = t.notices.sentence;
  const { breakout, retracement, levels, figures, thresholds } = readings;
  switch (kind) {
    case "breakout_up":
    case "breakout_down":
      return breakout
        ? sentence[kind](thresholds.breakoutSessions, formatPriceBRL(breakout.level))
        : null;
    case "support_test":
    case "resistance_test": {
      const level = levels.find((candidate) => candidate.test === kind);
      return level ? sentence[kind](formatPriceBRL(level.price)) : null;
    }
    case "upswing_retracement":
    case "downswing_retracement":
      return retracement ? sentence[kind](retracedShare(retracement)) : null;
    case "head_and_shoulders":
    case "inverse_head_and_shoulders":
    case "double_top":
    case "double_bottom": {
      const confirmed = figures
        .filter((figure) => figure.kind === kind)
        .map((figure) => figure.confirmedAt)
        .sort()
        .at(-1);
      return confirmed ? sentence[kind](formatSessionDate(confirmed)) : null;
    }
  }
}
