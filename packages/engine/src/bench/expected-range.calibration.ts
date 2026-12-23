import { beforeAll, describe, expect, it } from "vitest";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import {
  expectedRangeThresholds,
  impliedComparisons,
  type Candle,
  type CorporateActionFactor,
  type ExchangeRateObservation,
  type ImpliedComparison,
  type MarketView,
  type TradingSession,
} from "../api";
import { buildChartSeries, calendarPositions } from "../internal/chart/chart-series";
import { computeExpectedRange } from "../internal/expected-range/expected-range";
import {
  bandsAround,
  comparisonOf,
  isInside,
  rangeTests,
  recentVolatilities,
  type PriceSegment,
  type RangeTest,
} from "../internal/expected-range/range-series";
import { computeImpliedVolatilityIndex } from "../internal/implied-volatility-index";

// The engine has no Node types on purpose; this file alone runs outside it.
declare const process: {
  env: Record<string, string | undefined>;
  getBuiltinModule(id: "node:fs"): { readFileSync(path: string, encoding: "utf8"): string };
};
declare const console: { log(text: string): void };

// ADR-0102's study, minutes of data outside the repository: run it with
// `EXPECTED_RANGE_STUDY=<dir> pnpm --filter @fetha/engine calibrate expected-range`, the directory
// holding the PTAX files (Bacen SGS 1 and 21619) and the two COTAHIST files, gunzipped.
const directory = process.env.EXPECTED_RANGE_STUDY;

const { horizons, sessionsPerYear, impliedHorizon } = expectedRangeThresholds;
const PTAX_FILES = ["1999", "2009", "2019"];
const SAMPLE_EVERY = 250;
const provenanceBase = {
  engineVersion: "calibration",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

type CandleRow = [date: string, open: string, high: string, low: string, close: string];
type FactorRow = [exDate: string, factor: string];
type CandlesFile = {
  sessions: string[];
  universe: Record<string, string[]>;
  candles: Record<string, CandleRow[]>;
  factors: Record<string, FactorRow[]>;
};
type OptionRow = [
  right: "call" | "put",
  strike: string,
  expiry: string,
  price: string,
  trades: number,
];
type OptionsFile = {
  selic: [date: string, annualPercent: string][];
  options: Record<string, Record<string, OptionRow[]>>;
};

const decimal = (value: string): DecimalString => value as DecimalString;
const openOf = (date: string): string => `${date}T13:00:00.000Z`;
const closeOf = (date: string): string => `${date}T21:00:00.000Z`;

function load(file: string): unknown {
  const fs = process.getBuiltinModule("node:fs");
  return JSON.parse(fs.readFileSync(`${String(directory)}/${file}`, "utf8"));
}

// The sessions of the file, then weekdays so that expiries past its end resolve.
function calendarOf(sessions: readonly string[]): TradingSession[] {
  const dates = [...sessions];
  const day = new Date(`${dates.at(-1) ?? ""}T00:00:00.000Z`);
  for (let added = 0; added < 130;) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (day.getUTCDay() % 6 === 0) continue;
    dates.push(day.toISOString().slice(0, 10));
    added += 1;
  }
  return dates.map((date) => ({ date, open: openOf(date), close: closeOf(date) }));
}

const candlesOf = (ticker: string, rows: readonly CandleRow[]): Candle[] =>
  rows.map(([session, open, high, low, close]) => ({
    ticker,
    timeframe: "D1",
    session,
    asOf: closeOf(session),
    open: decimal(open),
    high: decimal(high),
    low: decimal(low),
    close: decimal(close),
    tradedQuantity: 1000,
  }));

const actionsOf = (ticker: string, rows: readonly FactorRow[] = []): CorporateActionFactor[] =>
  rows.map(([exDate, factor]) => ({
    ticker,
    exDate,
    asOf: openOf(exDate),
    factor: decimal(factor),
  }));

// The same series `computeExpectedRange` reads for an asset: adjusted closes, cut at unexplained
// jumps.
function assetSegments(
  candles: readonly Candle[],
  corporateActions: readonly CorporateActionFactor[],
  positions: ReadonlyMap<string, number>,
  ticker: string,
  at: string,
): PriceSegment[] {
  const series = buildChartSeries({ candles, corporateActions, positions, ticker, at });
  if (!series.ok) throw new Error(series.error.code);
  return series.value.segments.map((bars) => bars.map((bar) => bar?.close.toNumber()));
}

// Zero-mean, equal weights, over the next `horizon` sessions; null without a price at the last.
function realizedDaily(
  segments: readonly PriceSegment[],
  position: number,
  horizon: number,
): number | null {
  const segment = segments.find((s) => s[position] !== undefined);
  if (segment?.[position + horizon] === undefined) return null;
  let previous = { position, price: segment[position] ?? 0 };
  let squares = 0;
  for (let next = position + 1; next <= position + horizon; next += 1) {
    const price = segment[next];
    if (price === undefined) continue;
    squares += Math.log(price / previous.price) ** 2;
    previous = { position: next, price };
  }
  return Math.sqrt(squares / horizon);
}

type Tested = RangeTest & { horizon: number; date: string; ticker: string };
type Forecast = { recent: number; realized: number };

function testsOf(
  segments: readonly PriceSegment[],
  dates: readonly string[],
  ticker: string,
): { tests: Tested[]; forecasts: (Forecast & { date: string })[] } {
  const volatilities = recentVolatilities(segments);
  const tests = horizons.flatMap((horizon) =>
    rangeTests(segments, volatilities, horizon).map((test) => ({
      ...test,
      horizon,
      ticker,
      date: dates[test.position] ?? "",
    })),
  );
  const forecasts = tests
    .filter((test) => test.horizon === impliedHorizon)
    .flatMap(({ position, volatility, date }) => {
      const realized = realizedDaily(segments, position, impliedHorizon);
      return realized === null || realized === 0 ? [] : [{ recent: volatility, realized, date }];
    });
  return { tests, forecasts };
}

const percent = (share: number): string => `${(100 * share).toFixed(1)}%`;
const shareOf = <T>(rows: readonly T[], holds: (row: T) => boolean): number =>
  rows.filter(holds).length / rows.length;
const meanOf = (values: readonly number[]): number =>
  values.reduce((sum, v) => sum + v, 0) / values.length;

function quantileOf(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q;
  const low = sorted[Math.floor(at)] ?? Number.NaN;
  const high = sorted[Math.ceil(at)] ?? Number.NaN;
  return low + (high - low) * (at - Math.floor(at));
}

function correlationOf(pairs: readonly [number, number][]): number {
  const x = meanOf(pairs.map(([a]) => a));
  const y = meanOf(pairs.map(([, b]) => b));
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (const [a, b] of pairs) {
    xy += (a - x) * (b - y);
    xx += (a - x) ** 2;
    yy += (b - y) ** 2;
  }
  return xy / Math.sqrt(xx * yy);
}

const logCorrelation = <T extends Forecast>(rows: readonly T[], of: (row: T) => number): string =>
  correlationOf(rows.map((row) => [Math.log(of(row)), Math.log(row.realized)])).toFixed(2);

const table = (header: readonly string[], rows: readonly (readonly string[])[]): string =>
  [header, header.map(() => "---"), ...rows].map((row) => `| ${row.join(" | ")} |`).join("\n");

const inside = (tests: readonly Tested[], k: 1 | 2): number =>
  shareOf(tests, (t) => isInside(t, k, t.horizon));

function shareRows(label: readonly string[], tests: readonly Tested[]): string[][] {
  return horizons.map((horizon) => {
    const at = tests.filter((t) => t.horizon === horizon);
    return [
      ...label,
      String(horizon),
      String(at.length),
      percent(inside(at, 1)),
      percent(inside(at, 2)),
    ];
  });
}

function yearRow(label: readonly string[], tests: readonly Tested[]): string[] {
  const byYear = new Map<string, Tested[]>();
  for (const test of tests) {
    if (test.horizon !== impliedHorizon) continue;
    const year = test.date.slice(0, 4);
    byYear.set(year, [...(byYear.get(year) ?? []), test]);
  }
  const extremes = ([1, 2] as const).flatMap((k) => {
    const years = [...byYear]
      .map(([year, rows]) => ({ year, share: inside(rows, k) }))
      .sort((a, b) => a.share - b.share);
    return [years[0], years.at(-1)].map((y) => `${percent(y?.share ?? 0)} (${y?.year ?? ""})`);
  });
  return [...label, ...extremes];
}

const SHARE_COLUMNS = ["Sessions ahead", "Sessions", "Inside 1", "Inside 2"];
const YEAR_COLUMNS = ["Lowest year, 1", "Highest year, 1", "Lowest year, 2", "Highest year, 2"];

describe.skipIf(directory === undefined)("ADR-0102's study", () => {
  it("measures the ranges on PTAX", { timeout: 600_000 }, () => {
    const shares: string[][] = [];
    const years: string[][] = [];
    const correlations: string[][] = [];
    const coverage: string[] = [];
    for (const [name, code] of [
      ["USD/BRL", "1"],
      ["EUR/BRL", "21619"],
    ] as const) {
      const rates: ExchangeRateObservation[] = PTAX_FILES.flatMap(
        (file) => load(`ptax-${code}-${file}.json`) as { data: string; valor: string }[],
      ).map(({ data, valor }) => {
        const date: SessionDate = `${data.slice(6)}-${data.slice(3, 5)}-${data.slice(0, 2)}`;
        return { date, asOf: closeOf(date), rate: decimal(valor) };
      });
      const dates = rates.map((r) => r.date);
      expect([...new Set(dates)].sort()).toEqual(dates);
      coverage.push(
        `${name}: ${String(rates.length)} rates, ${dates[0] ?? ""} to ${dates.at(-1) ?? ""}`,
      );
      const { tests, forecasts } = testsOf([rates.map((r) => Number(r.rate))], dates, name);

      const reading = computeExpectedRange(
        { source: "exchange_rate", rates, at: closeOf(dates.at(-1) ?? "") },
        provenanceBase,
      );
      if (!reading.ok) throw new Error(reading.error.code);
      for (const { horizon, record } of reading.value.horizons) {
        const at = tests.filter((t) => t.horizon === horizon);
        expect(record?.sessions).toBe(at.length);
        expect(record?.inside[0]?.rate).toBe(inside(at, 1).toFixed(4));
      }

      for (const [period, from] of [
        ["all years", ""],
        ["since 2017", "2017"],
      ] as const) {
        const within = tests.filter((t) => t.date >= from);
        shares.push(...shareRows([name, period], within));
        years.push(yearRow([name, period], within));
        const rows = forecasts.filter((f) => f.date >= from);
        correlations.push([
          name,
          period,
          String(rows.length),
          logCorrelation(rows, (f) => f.recent),
        ]);
      }
    }
    console.log(
      [
        coverage.join("\n"),
        "PTAX, share of sessions whose later rate ended inside",
        table(["Pair", "Period", ...SHARE_COLUMNS], shares),
        "PTAX, lowest and highest calendar year, 20 sessions",
        table(["Pair", "Period", ...YEAR_COLUMNS], years),
        "PTAX, correlation of log recent volatility with log realized volatility of the next 20",
        table(["Pair", "Period", "Sessions", "Correlation"], correlations),
      ].join("\n\n"),
    );
  });

  describe("on B3", () => {
    let file: CandlesFile;
    let calendar: TradingSession[];
    let positions: Map<string, number>;
    let dates: string[];
    let at: string;

    beforeAll(() => {
      file = load("cotahist-candles.json") as CandlesFile;
      calendar = calendarOf(file.sessions);
      positions = calendarPositions(calendar);
      dates = calendar.map((s) => s.date);
      at = closeOf(file.sessions.at(-1) ?? "");
    });

    it("measures the ranges on assets", { timeout: 600_000 }, () => {
      const members = new Map(
        Object.entries(file.universe).map(([year, tickers]) => [year, new Set(tickers)]),
      );
      const counts = (ticker: string, date: string): boolean =>
        members.get(date.slice(0, 4))?.has(ticker) ?? false;
      const tests: Tested[] = [];
      const forecasts: (Forecast & { date: string })[] = [];
      const perTicker: [one: number, two: number][] = [];
      let tickersTested = 0;
      for (const [ticker, rows] of Object.entries(file.candles)) {
        const actions = actionsOf(ticker, file.factors[ticker]);
        const segments = assetSegments(candlesOf(ticker, rows), actions, positions, ticker, at);
        const own = testsOf(segments, dates, ticker);
        const counted = own.tests.filter((t) => counts(ticker, t.date));
        for (const test of counted) tests.push(test);
        for (const f of own.forecasts) if (counts(ticker, f.date)) forecasts.push(f);
        const month = counted.filter((t) => t.horizon === impliedHorizon);
        if (month.length > 0) tickersTested += 1;
        if (month.length >= 640) perTicker.push([inside(month, 1), inside(month, 2)]);
      }

      const periods = [
        ["2017 on", "2017"],
        ["2024 on", "2024"],
      ] as const;
      const misses = horizons.map((horizon) => {
        const rows = tests.filter((t) => t.horizon === horizon);
        const share = (above: boolean) =>
          percent(shareOf(rows, (t) => !isInside(t, 2, horizon) && t.move > 0 === above));
        return [String(horizon), share(true), share(false)];
      });
      console.log(
        [
          `B3 assets: ${String(Object.keys(file.candles).length)} tickers in the file, ${String(tickersTested)} with a session tested, sessions ${file.sessions[0] ?? ""} to ${file.sessions.at(-1) ?? ""} (${String(file.sessions.length)})`,
          "Assets, share of sessions whose later close ended inside",
          table(
            ["Period", ...SHARE_COLUMNS],
            periods.flatMap(([period, from]) =>
              shareRows(
                [period],
                tests.filter((t) => t.date >= from),
              ),
            ),
          ),
          "Assets, lowest and highest calendar year, 20 sessions",
          table(["Period", ...YEAR_COLUMNS], [yearRow(["2017 on"], tests)]),
          "Assets, correlation of log recent volatility with log realized volatility of the next 20",
          table(
            ["Period", "Sessions", "Correlation"],
            periods.map(([period, from]) => {
              const rows = forecasts.filter((f) => f.date >= from);
              return [period, String(rows.length), logCorrelation(rows, (f) => f.recent)];
            }),
          ),
          "Assets, sessions that ended outside 2 deviations, by side, 2017 on",
          table(["Sessions ahead", "Above", "Below"], misses),
          `Assets, share inside at 20 sessions by ticker, ${String(perTicker.length)} tickers with 640 sessions or more tested`,
          table(
            ["Deviations", "5th percentile", "50th", "95th"],
            ([0, 1] as const).map((k) => [
              String(k + 1),
              ...[0.05, 0.5, 0.95].map((q) =>
                percent(
                  quantileOf(
                    perTicker.map((shares) => shares[k]),
                    q,
                  ),
                ),
              ),
            ]),
          ),
        ].join("\n\n"),
      );
    });

    it("sets the options' side against the recent volatility", { timeout: 1_800_000 }, () => {
      const options = load("cotahist-options.json") as OptionsFile;
      const selic = new Map(options.selic);
      type Observed = Forecast & {
        date: string;
        ticker: string;
        implied: number;
        move: number;
        comparison: ImpliedComparison;
      };
      const observed: Observed[] = [];
      let indexPoints = 0;
      let sampled = 0;
      for (const [ticker, bySession] of Object.entries(options.options)) {
        const rows = file.candles[ticker] ?? [];
        const candles = candlesOf(ticker, rows);
        const candleOn = new Map(candles.map((c) => [c.session, c]));
        const actions = actionsOf(ticker, file.factors[ticker]);
        const segments = assetSegments(candles, actions, positions, ticker, at);
        const volatilities = recentVolatilities(segments);
        const tested = new Map(
          rangeTests(segments, volatilities, impliedHorizon).map((t) => [t.position, t]),
        );
        for (const [session, traded] of Object.entries(bySession)) {
          const candle = candleOn.get(session);
          const position = positions.get(session);
          const rate = selic.get(session);
          if (!candle || position === undefined || rate === undefined) continue;
          const asOf = closeOf(session);
          const series = traded.map(([right, strike, expiry]) => ({
            ticker: `${ticker} ${right} ${strike} ${expiry}`,
            underlying: ticker,
            right,
            strike: decimal(strike),
            expiry,
            style: "european" as const,
            asOf,
          }));
          const view: MarketView = {
            calendar,
            candles: [candle],
            corporateActions: [],
            optionSeries: series,
            optionPrices: traded.map(([right, strike, expiry, price, trades]) => ({
              ticker: `${ticker} ${right} ${strike} ${expiry}`,
              session,
              asOf,
              average: null,
              close: decimal(price),
              trades,
              tradedQuantity: trades,
            })),
            quotes: [],
            macro: [
              {
                series: "cdi",
                date: session,
                asOf,
                annualRate: decimal((Number(rate) / 100).toFixed(6)),
              },
            ],
            dividendYields: [],
            impliedVolatilityIndex: [],
          };
          const index = computeImpliedVolatilityIndex(view, ticker, asOf, provenanceBase);
          if (!index.ok) throw new Error(`${ticker} ${session} ${index.error.code}`);
          const implied = index.value.impliedVolatility;
          if (implied === null) continue;
          indexPoints += 1;
          const test = tested.get(position);
          const realized = realizedDaily(segments, position, impliedHorizon);
          if (!test || realized === null || realized === 0) continue;
          const recent = test.volatility * Math.sqrt(sessionsPerYear);
          const { comparison } = comparisonOf(implied, recent);
          observed.push({
            date: session,
            ticker,
            implied: Number(implied),
            recent,
            realized: realized * Math.sqrt(sessionsPerYear),
            move: test.move,
            comparison,
          });

          if (observed.length % SAMPLE_EVERY !== 1) continue;
          sampled += 1;
          const reading = computeExpectedRange(
            {
              source: "asset",
              view: {
                ...view,
                candles,
                corporateActions: actions,
                optionSeries: [],
                optionPrices: [],
                impliedVolatilityIndex: [
                  { underlying: ticker, session, asOf, impliedVolatility: implied },
                ],
              },
              ticker,
              at: asOf,
            },
            provenanceBase,
          );
          if (!reading.ok) throw new Error(reading.error.code);
          const price = Number(candle.close);
          const written = (spread: number) =>
            bandsAround(price, spread).map((b) => ({
              deviations: b.deviations,
              low: b.low.toFixed(2),
              high: b.high.toFixed(2),
            }));
          expect(reading.value.implied?.comparison).toBe(comparison);
          expect(reading.value.implied?.bands).toEqual(
            written(Number(implied) * Math.sqrt(impliedHorizon / sessionsPerYear)),
          );
          expect(reading.value.horizons.find((h) => h.horizon === impliedHorizon)?.bands).toEqual(
            written(test.volatility * Math.sqrt(impliedHorizon)),
          );
        }
      }

      const periods = [
        ["all years", ""],
        ["2024 on", "2024"],
      ] as const;
      const annualSpread = Math.sqrt(impliedHorizon / sessionsPerYear);
      const within = (rows: readonly Observed[], k: number, of: (o: Observed) => number) =>
        percent(shareOf(rows, (o) => Math.abs(o.move) <= k * of(o) * annualSpread));
      const above = (rows: readonly Observed[]) =>
        percent(shareOf(rows, (o) => o.implied > o.realized));
      const compared: string[][] = [];
      const labelled: string[][] = [];
      for (const [period, from] of periods) {
        const rows = observed.filter((o) => o.date >= from);
        for (const [name, of] of [
          ["implied", (o: Observed) => o.implied],
          ["recent", (o: Observed) => o.recent],
        ] as const) {
          compared.push([
            period,
            name,
            String(rows.length),
            logCorrelation(rows, of),
            meanOf(rows.map((o) => Math.log(of(o) ** 2) + o.realized ** 2 / of(o) ** 2)).toFixed(3),
            within(rows, 1, of),
            within(rows, 2, of),
          ]);
        }
        for (const label of impliedComparisons) {
          const group = rows.filter((o) => o.comparison === label);
          labelled.push([
            period,
            label,
            String(group.length),
            String(new Set(group.map((o) => o.date)).size),
            quantileOf(
              group.map((o) => o.realized / o.recent),
              0.5,
            ).toFixed(2),
            quantileOf(
              group.map((o) => o.implied / o.realized),
              0.5,
            ).toFixed(2),
            above(group),
            quantileOf(
              group.map((o) => o.implied / o.recent),
              0.5,
            ).toFixed(2),
            percent(shareOf(group, (o) => o.realized > o.recent)),
          ]);
        }
      }
      const tickers = Object.keys(options.options);
      const days = observed.map((o) => o.date).sort();
      console.log(
        [
          `B3 options: ${String(tickers.length)} underlyings (${tickers.join(", ")}); ${String(indexPoints)} index points, ${String(observed.length)} with a range and 20 later sessions, ${days[0] ?? ""} to ${days.at(-1) ?? ""}; ${String(sampled)} checked against computeExpectedRange`,
          "Options, implied against recent volatility as a forecast of the next 20 sessions",
          table(
            ["Period", "Volatility", "Sessions", "Correlation", "QLIKE", "Inside 1", "Inside 2"],
            compared,
          ),
          "Options, share of sessions the implied ended above the realized",
          table(
            ["Period", "Share"],
            periods.map(([period, from]) => [
              period,
              above(observed.filter((o) => o.date >= from)),
            ]),
          ),
          "Options, by comparison label",
          table(
            [
              "Period",
              "Label",
              "Sessions",
              "Distinct dates",
              "Median realized/recent",
              "Median implied/realized",
              "Implied above realized",
              "Median implied/recent",
              "Realized above recent",
            ],
            labelled,
          ),
        ].join("\n\n"),
      );
    });
  });
});
