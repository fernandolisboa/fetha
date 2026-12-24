import type Decimal from "decimal.js";
import type { Instant, SessionDate, Ticker } from "@fetha/contracts";
import {
  chartReadingThresholds,
  type Candle,
  type ChartPriceJump,
  type CorporateActionFactor,
  type Result,
  type TruncationReport,
} from "../../api";
import { buildCandleSeries } from "../candle-series";
import { RATIO_SCALE, parseDecimal, toDecimalString } from "../decimal";
import { err, invalidInput } from "../errors";
import { assertDefined } from "../invariant";

const { priceJumpRatio, priceJumpInterruptRatio, priceJumpRangeSessions } = chartReadingThresholds;

// Prices are adjusted but not rounded: every rule is a comparison of prices or of their ratios,
// so an occurrence read before a split and the same one read after it agree only while the factor
// scales the whole window exactly (ADR-0094).
export type ChartBar = {
  open: Decimal;
  high: Decimal;
  low: Decimal;
  close: Decimal;
  quantity: Decimal;
};

// Indexed by calendar position; undefined where the ticker has no candle.
export type ChartBars = readonly (ChartBar | undefined)[];

export type ChartSeries = {
  last: number | null;
  latest: ChartBar | null;
  // One entry per run of sessions no interrupting price jump splits, oldest first.
  segments: ChartBars[];
  priceJumps: ChartPriceJump[];
  truncated: TruncationReport[];
};

export function calendarPositions(sessions: readonly { date: SessionDate }[]): Map<string, number> {
  return new Map(sessions.map((session, position) => [session.date, position]));
}

// Candles whose session the calendar does not carry are left out: every count here (swings,
// lookback, horizons) is a count of calendar sessions.
export function buildChartSeries(input: {
  candles: readonly Candle[];
  corporateActions: readonly CorporateActionFactor[];
  positions: ReadonlyMap<string, number>;
  ticker: Ticker;
  at: Instant;
}): Result<ChartSeries> {
  const { ticker, positions } = input;
  const series = buildCandleSeries({ ...input, timeframe: "D1" });
  if (!series.ok) return err(invalidInput(series.error.path, series.error.message));
  const { nominal, factors, truncated } = series.value;

  const rows = nominal
    .flatMap((candle, i) => {
      const position = positions.get(candle.session);
      if (position === undefined) return [];
      const factor = assertDefined(factors[i], "chart-series: factor of a nominal candle");
      const bar: ChartBar = {
        open: parseDecimal(candle.open).mul(factor),
        high: parseDecimal(candle.high).mul(factor),
        low: parseDecimal(candle.low).mul(factor),
        close: parseDecimal(candle.close).mul(factor),
        quantity: factor.pow(-1).mul(candle.tradedQuantity),
      };
      return [{ position, session: candle.session, bar }];
    })
    .sort((a, b) => a.position - b.position);

  const segments: (ChartBar | undefined)[][] = [];
  const priceJumps: ChartPriceJump[] = [];
  let previous: ChartBar | null = null;
  for (const [i, { position, session, bar }] of rows.entries()) {
    let interrupts = false;
    if (previous !== null && gapsBeyond(priceJumpRatio, previous.close, bar.open)) {
      const before = rows
        .slice(Math.max(0, i - priceJumpRangeSessions), i)
        .filter((row) => row.position >= position - priceJumpRangeSessions);
      interrupts =
        gapsBeyond(priceJumpInterruptRatio, previous.close, bar.open) ||
        !isWiderThanAll(
          bar,
          before.map((row) => row.bar),
        );
      const ratio = toDecimalString(bar.open.div(previous.close), RATIO_SCALE);
      priceJumps.push({ ticker, session, ratio, interrupts });
    }
    if (previous === null || interrupts) segments.push([]);
    assertDefined(segments.at(-1), "chart-series: current segment")[position] = bar;
    previous = bar;
  }

  return {
    ok: true,
    value: {
      last: rows.at(-1)?.position ?? null,
      latest: previous,
      segments,
      priceJumps,
      truncated,
    },
  };
}

// A gap down to `ratio` of the previous close or less, or up by its inverse or more.
function gapsBeyond(ratio: string, previousClose: Decimal, open: Decimal): boolean {
  return open.lte(previousClose.mul(ratio)) || previousClose.lte(open.mul(ratio));
}

// Compares high over low, which no factor changes. With a session missing, not told apart.
function isWiderThanAll(bar: ChartBar, before: readonly ChartBar[]): boolean {
  return (
    before.length === priceJumpRangeSessions &&
    before.every((b) => bar.high.mul(b.low).gt(b.high.mul(bar.low)))
  );
}
