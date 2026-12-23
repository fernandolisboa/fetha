import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";
import {
  relativeStrengthExclusions,
  relativeStrengthGroups,
  type Candle,
  type CorporateActionFactor,
  type MarketView,
  type RankedStrength,
  type RelativeStrengthExclusion,
  type RelativeStrengthGroup,
  type TradingSession,
} from "../api";
import {
  buildChartSeries,
  calendarPositions,
  type ChartBars,
} from "../internal/chart/chart-series";
import {
  momentumAt,
  rankMomentums,
  type TickerMomentum,
} from "../internal/relative-strength/momentum";
import { computeRelativeStrength } from "../internal/relative-strength/relative-strength";

// The engine has no Node types on purpose; this file alone runs outside it.
declare const process: {
  env: Record<string, string | undefined>;
  getBuiltinModule(id: "node:fs"): { readFileSync(path: string, encoding: "utf8"): string };
};
declare const console: { log(text: string): void };

// ADR-0103's study, on data outside the repository: run it with
// `RELATIVE_STRENGTH_STUDY=<dir> pnpm --filter @fetha/engine calibrate relative-strength`, the
// directory holding `cotahist-stocks.json`, built as ADR-0103's Source paragraph describes, and
// NEFIN's two monthly factor files.
const directory = process.env.RELATIVE_STRENGTH_STUDY;

const HORIZONS = [21, 63, 126] as const;
type Horizon = (typeof HORIZONS)[number];
const STEP = 21;
const CHECK_EVERY = 40;
// Enough for the 258 closes a reading takes and for every jump among them to be told apart.
const CHECK_SESSIONS = 300;
const WORST_DATES = 6;
const NEFIN_FILES = [
  ["value weighted", "nefin_factors_monthly.csv"],
  ["equally weighted", "nefin_factors_equally_weighted_monthly.csv"],
] as const;
const PERIODS = [
  ["all years", 0, 9999],
  ["1998-2009", 1998, 2009],
  ["2010-2016", 2010, 2016],
  ["2017 on", 2017, 9999],
] as const;
// NEFIN's files start in 2001, so their first period is shorter than the study's.
const nefinLabel = (period: string): string => (period === "1998-2009" ? "2001-2009" : period);

type CandleRow = [date: string, open: string, high: string, low: string, close: string];
type StocksFile = {
  sessions: string[];
  universe: Record<string, string[]>;
  candles: Record<string, CandleRow[]>;
  factors: Record<string, [exDate: string, factor: string][]>;
};

const openOf = (date: string): string => `${date}T13:00:00.000Z`;
const closeOf = (date: string): string => `${date}T21:00:00.000Z`;

const read = (file: string): string =>
  process.getBuiltinModule("node:fs").readFileSync(`${String(directory)}/${file}`, "utf8");

const candlesOf = (ticker: string, rows: readonly CandleRow[]): Candle[] =>
  rows.map(([session, open, high, low, close]) => ({
    ticker,
    timeframe: "D1",
    session,
    asOf: closeOf(session),
    open: open as DecimalString,
    high: high as DecimalString,
    low: low as DecimalString,
    close: close as DecimalString,
    tradedQuantity: 1000,
  }));

const actionsOf = (
  ticker: string,
  rows: StocksFile["factors"][string] = [],
): CorporateActionFactor[] =>
  rows.map(([exDate, factor]) => ({
    ticker,
    exDate,
    asOf: openOf(exDate),
    factor: factor as DecimalString,
  }));

type History = {
  segments: ChartBars[];
  // The adjusted close at or before each position, across segments.
  closes: (number | undefined)[];
};

function historyOf(segments: ChartBars[], sessions: number): History {
  const closes: (number | undefined)[] = [];
  let latest: number | undefined;
  for (let position = 0; position < sessions; position += 1) {
    for (const segment of segments) latest = segment[position]?.close.toNumber() ?? latest;
    closes.push(latest);
  }
  return { segments, closes };
}

type Reading = {
  date: string;
  position: number;
  universe: readonly string[];
  ranked: RankedStrength[];
  excluded: RelativeStrengthExclusion[];
};

type Third = { mean: number; beat: number; size: number };
type Outcome = {
  date: string;
  all: number;
  thirds: Record<RelativeStrengthGroup, Third>;
};

const meanOf = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

function medianOf(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const lower = sorted[Math.floor((sorted.length - 1) / 2)] ?? Number.NaN;
  const upper = sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
  return (lower + upper) / 2;
}

// Newey-West's standard error of a mean, Bartlett weights.
function tOf(values: readonly number[], lag: number): number {
  const mean = meanOf(values);
  const errors = values.map((value) => value - mean);
  const covariance = (l: number): number =>
    errors.slice(l).reduce((sum, e, i) => sum + e * (errors[i] ?? 0), 0) / values.length;
  let variance = covariance(0);
  for (let l = 1; l <= lag; l += 1) variance += 2 * (1 - l / (lag + 1)) * covariance(l);
  return mean / Math.sqrt(variance / values.length);
}

function outcomesOf(
  readings: readonly Reading[],
  histories: ReadonlyMap<string, History>,
  horizon: Horizon,
  sessions: number,
): Outcome[] {
  return readings.flatMap(({ date, position, ranked }) => {
    if (position + horizon >= sessions) return [];
    if (ranked.some((r) => r.group === null)) return [];
    const returns = ranked.map(({ ticker, group }) => {
      const closes = histories.get(ticker)?.closes;
      const before = closes?.[position];
      const after = closes?.[position + horizon];
      if (before === undefined || after === undefined) throw new Error(`no close: ${ticker}`);
      return { group, value: after / before - 1 };
    });
    const values = returns.map((r) => r.value);
    const median = medianOf(values);
    const third = (name: RelativeStrengthGroup): Third => {
      const own = returns.filter((r) => r.group === name).map((r) => r.value);
      return {
        mean: meanOf(own),
        beat: own.filter((value) => value > median).length,
        size: own.length,
      };
    };
    return [
      {
        date,
        all: meanOf(values),
        thirds: {
          strongest: third("strongest"),
          middle: third("middle"),
          weakest: third("weakest"),
        },
      },
    ];
  });
}

const within = <T extends { date: string }>(rows: readonly T[], from: number, to: number): T[] =>
  rows.filter(({ date }) => {
    const year = Number(date.slice(0, 4));
    return year >= from && year <= to;
  });

const percent = (value: number, digits = 2): string => (100 * value).toFixed(digits);

const table = (header: readonly string[], rows: readonly (readonly string[])[]): string =>
  [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");

const edgeAndT = (values: readonly number[], lag: number): string[] => [
  percent(meanOf(values)),
  tOf(values, lag).toFixed(1),
];

function returnsTable(
  outcomes: ReadonlyMap<Horizon, Outcome[]>,
  readings: readonly Reading[],
): string {
  return table(
    [
      "Period",
      "h",
      "Dates",
      "Mean ranked",
      "Strongest - all",
      "t",
      "Middle - all",
      "t",
      "Weakest - all",
      "t",
      "Strongest - weakest",
      "t",
    ],
    PERIODS.flatMap(([period, from, to]) =>
      HORIZONS.map((horizon) => {
        const rows = within(outcomes.get(horizon) ?? [], from, to);
        const dates = new Set(rows.map((r) => r.date));
        const lag = horizon / STEP - 1;
        return [
          period,
          String(horizon),
          String(rows.length),
          meanOf(readings.filter((r) => dates.has(r.date)).map((r) => r.ranked.length)).toFixed(1),
          ...relativeStrengthGroups.flatMap((group) =>
            edgeAndT(
              rows.map((r) => r.thirds[group].mean - r.all),
              lag,
            ),
          ),
          ...edgeAndT(
            rows.map((r) => r.thirds.strongest.mean - r.thirds.weakest.mean),
            lag,
          ),
        ];
      }),
    ),
  );
}

function sharesTable(outcomes: ReadonlyMap<Horizon, Outcome[]>): string {
  return table(
    ["Period", "h", "Strongest", "Middle", "Weakest", "Dates strongest beat all"],
    PERIODS.flatMap(([period, from, to]) =>
      HORIZONS.map((horizon) => {
        const rows = within(outcomes.get(horizon) ?? [], from, to);
        return [
          period,
          String(horizon),
          ...relativeStrengthGroups.map((group) => {
            const sum = (of: (third: Third) => number): number =>
              rows.reduce((total, r) => total + of(r.thirds[group]), 0);
            return percent(sum((t) => t.beat) / sum((t) => t.size), 1);
          }),
          percent(rows.filter((r) => r.thirds.strongest.mean > r.all).length / rows.length, 1),
        ];
      }),
    ),
  );
}

function yearsTable(monthly: readonly Outcome[]): string {
  const years = [...new Set(monthly.map((r) => r.date.slice(0, 4)))];
  const compounded = (rows: readonly Outcome[], of: (r: Outcome) => number): string =>
    percent(rows.reduce((value, r) => value * (1 + of(r)), 1) - 1, 1);
  return table(
    ["Year", "Dates", "Strongest", "All", "Weakest"],
    years.map((year) => {
      const rows = monthly.filter((r) => r.date.startsWith(year));
      return [
        year,
        String(rows.length),
        compounded(rows, (r) => r.thirds.strongest.mean),
        compounded(rows, (r) => r.all),
        compounded(rows, (r) => r.thirds.weakest.mean),
      ];
    }),
  );
}

function worstTable(monthly: readonly Outcome[]): string {
  const spread = (r: Outcome): number => r.thirds.strongest.mean - r.thirds.weakest.mean;
  return table(
    ["Date", "Strongest", "All", "Weakest", "Strongest - weakest"],
    [...monthly]
      .sort((a, b) => spread(a) - spread(b))
      .slice(0, WORST_DATES)
      .map((r) => [
        r.date,
        percent(r.thirds.strongest.mean),
        percent(r.all),
        percent(r.thirds.weakest.mean),
        percent(spread(r)),
      ]),
  );
}

function turnoverTable(readings: readonly Reading[], monthly: readonly Outcome[]): string {
  const strongest = readings.map(
    (r) => new Set(r.ranked.filter((t) => t.group === "strongest").map((t) => t.ticker)),
  );
  const replaced = readings.flatMap(({ date }, i) => {
    const now = strongest[i];
    const before = strongest[i - 1];
    if (!now?.size || !before?.size) return [];
    return [{ date, share: [...now].filter((t) => !before.has(t)).length / now.size }];
  });
  return table(
    ["Period", "Turnover", "Strongest - all, h 21", "Break-even cost per trade, one way"],
    PERIODS.map(([period, from, to]) => {
      const turnover = meanOf(within(replaced, from, to).map((r) => r.share));
      const edge = meanOf(within(monthly, from, to).map((r) => r.thirds.strongest.mean - r.all));
      return [period, percent(turnover, 1), percent(edge), percent(edge / (2 * turnover))];
    }),
  );
}

function nefinTable(): string {
  return table(
    ["Weighting", "Period", "Months", "Mean a month", "t", "Months positive"],
    NEFIN_FILES.flatMap(([weighting, file]) => {
      const [header = "", ...lines] = read(file).trim().split("\n");
      const column = header.trim().split(",").indexOf("WML");
      expect(column).toBeGreaterThan(0);
      const months = lines.map((line) => {
        const cells = line.split(",");
        return { date: cells[0] ?? "", wml: Number(cells[column]) };
      });
      expect(months.every((m) => Number.isFinite(m.wml))).toBe(true);
      return PERIODS.map(([period, from, to]) => {
        const values = within(months, from, to).map((m) => m.wml);
        return [
          weighting,
          nefinLabel(period),
          String(values.length),
          ...edgeAndT(values, 0),
          percent(values.filter((v) => v > 0).length / values.length, 1),
        ];
      });
    }),
  );
}

function exclusionsTable(readings: readonly Reading[]): string {
  return table(
    ["Period", "Dates x tickers", ...relativeStrengthExclusions, "All not ranked"],
    PERIODS.map(([period, from, to]) => {
      const rows = within(readings, from, to);
      const total = rows.reduce((sum, r) => sum + r.universe.length, 0);
      const reasons = rows.flatMap((r) => r.excluded);
      return [
        period,
        String(total),
        ...relativeStrengthExclusions.map((reason) =>
          percent(reasons.filter((r) => r === reason).length / total),
        ),
        percent(reasons.length / total),
      ];
    }),
  );
}

describe.skipIf(!directory)("relative strength study", () => {
  it("ranks the most traded stocks every 21 sessions", { timeout: 1_800_000 }, () => {
    const file = JSON.parse(read("cotahist-stocks.json")) as StocksFile;
    const calendar: TradingSession[] = file.sessions.map((date) => ({
      date,
      open: openOf(date),
      close: closeOf(date),
    }));
    const positions = calendarPositions(calendar);
    const at = closeOf(file.sessions.at(-1) ?? "");

    const histories = new Map<string, History>();
    for (const [ticker, rows] of Object.entries(file.candles)) {
      const series = buildChartSeries({
        candles: candlesOf(ticker, rows),
        corporateActions: actionsOf(ticker, file.factors[ticker]),
        positions,
        ticker,
        at,
      });
      if (!series.ok) throw new Error(`${ticker} ${series.error.code}`);
      histories.set(ticker, historyOf(series.value.segments, calendar.length));
    }

    const readings: Reading[] = Object.entries(file.universe)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([date, universe]) => {
        const position = positions.get(date);
        if (position === undefined) throw new Error(`not a session: ${date}`);
        const momentums: TickerMomentum[] = [];
        const excluded: RelativeStrengthExclusion[] = [];
        for (const ticker of universe) {
          const result = momentumAt(histories.get(ticker)?.segments ?? [], position);
          if ("reason" in result) excluded.push(result.reason);
          else momentums.push({ ticker, momentum: result.momentum });
        }
        return { date, position, universe, ranked: rankMomentums(momentums).ranked, excluded };
      });
    expect(
      readings.slice(1).every((r, i) => r.position - (readings[i]?.position ?? 0) === STEP),
    ).toBe(true);

    let checked = 0;
    for (const reading of readings.filter((_, i) => i % CHECK_EVERY === 0)) {
      const from = file.sessions[Math.max(0, reading.position - CHECK_SESSIONS)] ?? "";
      const view: MarketView = {
        calendar,
        candles: reading.universe.flatMap((ticker) =>
          candlesOf(
            ticker,
            (file.candles[ticker] ?? []).filter(([date]) => date >= from),
          ),
        ),
        corporateActions: reading.universe.flatMap((ticker) =>
          actionsOf(ticker, file.factors[ticker]),
        ),
        optionSeries: [],
        optionPrices: [],
        quotes: [],
        macro: [],
        dividendYields: [],
        impliedVolatilityIndex: [],
      };
      const result = computeRelativeStrength(
        { view, tickers: [...reading.universe], at: closeOf(reading.date) },
        {
          engineVersion: "calibration",
          pricingModel: "bsm_continuous_yield",
          dataVersion: null,
          datasetNotes: [],
        },
      );
      if (!result.ok) throw new Error(result.error.code);
      expect(result.value.ranked).toEqual(reading.ranked);
      checked += 1;
    }

    const outcomes = new Map(
      HORIZONS.map((h) => [h, outcomesOf(readings, histories, h, calendar.length)]),
    );
    const monthly = outcomes.get(STEP) ?? [];
    console.log(
      [
        `${String(histories.size)} tickers, sessions ${file.sessions[0] ?? ""} to ${file.sessions.at(-1) ?? ""} (${String(file.sessions.length)}); ${String(readings.length)} reading dates, ${readings[0]?.date ?? ""} to ${readings.at(-1)?.date ?? ""}; ${String(checked)} checked against computeRelativeStrength`,
        "A. Mean return of each third less that of all ranked, in %",
        returnsTable(outcomes, readings),
        "B. Share of stock and date pairs that beat the date's median, and of dates the strongest third beat all, in %",
        sharesTable(outcomes),
        "C. Calendar years, 21 sessions compounded, in %",
        yearsTable(monthly),
        `C. The ${String(WORST_DATES)} worst dates of strongest - weakest, 21 sessions, in %`,
        worstTable(monthly),
        "D. Turnover of the strongest third and break-even cost, in %",
        turnoverTable(readings, monthly),
        "E. NEFIN WML, in %",
        nefinTable(),
        "F. Share of dates x tickers not ranked, by reason, in %",
        exclusionsTable(readings),
      ].join("\n\n"),
    );
  });
});
