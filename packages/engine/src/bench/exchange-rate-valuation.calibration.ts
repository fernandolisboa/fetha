import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import {
  exchangeRateValuationThresholds,
  exchangeRateVerdicts,
  type ExchangeRateObservation,
  type ExchangeRateStanding,
  type ExchangeRateValuation,
  type ExchangeRateVerdict,
  type MonthlyValue,
} from "../api";
import { computeExchangeRateValuation } from "../internal/exchange-rate-valuation";
import { decimalString } from "../test/support";

// The engine has no Node types on purpose; this file alone runs outside it.
declare const process: {
  env: Record<string, string | undefined>;
  getBuiltinModule: (id: "node:fs") => { readFileSync: (path: string, encoding: "utf8") => string };
};
declare const console: { log(text: string): void };

// ADR-0104's record of what followed each standing of the dollar. VALUATION_STUDY_FILES lists,
// comma-separated, Bacen SGS answers named sgs-<series>-<anything>.json (1 the PTAX, 11753 the real
// exchange rate index, 1178 the effective Selic, % a year, standing for the CDI) and FRED's
// dff.csv (https://fred.stlouisfed.org/graph/fredgraph.csv?id=DFF), the fed funds rate.
const files = process.env.VALUATION_STUDY_FILES?.split(",") ?? [];

const PUBLICATION_LAG_MONTHS = 3;
const INDEX_LAGS = [2, 3, 4, 5, 6] as const;
const CARRY_ERROR_SINCE = "1999-06";
const RECENT_STRETCH = "2017-01";
const LASTING_FROM = "2019-08";
const LASTING_TO = "2026-11";
const horizons = [3, 6, 12, 24, 36] as const;

type Point = { date: string; value: string };

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);
const read = (path: string): string =>
  process.getBuiltinModule("node:fs").readFileSync(path, "utf8");

function sgs(series: number): Point[] {
  return files
    .filter((file) => nameOf(file).startsWith(`sgs-${String(series)}-`))
    .flatMap((file) => JSON.parse(read(file)) as { data: string; valor: string }[])
    .map(({ data, valor }) => ({ date: data.split("/").reverse().join("-"), value: valor }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

function fred(): Point[] {
  return files
    .filter((file) => nameOf(file) === "dff.csv")
    .flatMap((file) => read(file).trim().split("\n").slice(1))
    .map((line) => line.trim().split(","))
    .flatMap(([date, value]) => (date && value && value !== "." ? [{ date, value }] : []));
}

const monthOf = (date: string): string => date.slice(0, 7);
const addMonths = (month: string, count: number): string =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + count, 1))
    .toISOString()
    .slice(0, 7);
const nextDay = (date: string): string =>
  new Date(Date.parse(`${date}T00:00:00.000Z`) + 86_400_000).toISOString().slice(0, 10);
const atOf = (date: string): string => `${date}T23:00:00.000Z`;

// The last point dated on or before `date`, in a series sorted by date.
function lastAt(series: readonly Point[], date: string): Point {
  let low = 0;
  let high = series.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((series[middle]?.date ?? "") <= date) low = middle + 1;
    else high = middle;
  }
  const found = series[low - 1];
  if (!found) throw new Error(`study: no point by ${date}`);
  return found;
}

const fraction = (value: string): string => new Decimal(value).div(100).toFixed();

function load() {
  const ptax = sgs(1).filter((p) => p.date >= exchangeRateValuationThresholds.since);
  const rates: ExchangeRateObservation[] = ptax.map((p) => ({
    date: p.date,
    asOf: `${p.date}T16:00:00.000Z`,
    rate: decimalString(p.value),
  }));
  const realIndex: MonthlyValue[] = sgs(11753).map((p) => ({
    month: p.date,
    value: decimalString(p.value),
  }));
  const selic = sgs(1178);
  const fed = fred();
  const lastDate = ptax.at(-1)?.date ?? "";
  const monthEnds = new Map(ptax.map((p) => [monthOf(p.date), p]));
  monthEnds.delete(monthOf(lastDate));
  return { ptax, rates, realIndex, selic, fed, monthEnds };
}

type Data = ReturnType<typeof load>;

function valuationAt(data: Data, date: string, lastIndexMonth: string): ExchangeRateValuation {
  const result = computeExchangeRateValuation(
    {
      rates: data.rates.filter((r) => r.date <= date),
      realIndex: data.realIndex.filter((p) => monthOf(p.month) <= lastIndexMonth),
      interest: {
        domestic: {
          date: lastAt(data.selic, date).date,
          annualRate: decimalString(fraction(lastAt(data.selic, date).value)),
        },
        foreign: {
          date: lastAt(data.fed, date).date,
          annualRate: decimalString(fraction(lastAt(data.fed, date).value)),
        },
      },
      at: atOf(date),
    },
    {
      engineVersion: "calibration",
      pricingModel: "bsm_continuous_yield",
      dataVersion: null,
      datasetNotes: [],
    },
  );
  if (!result.ok) throw new Error(`${result.error.code} at ${date}`);
  return result.value;
}

type Reading = { month: string; date: string; rate: number; valuation: ExchangeRateValuation };

const readingsOf = (data: Data): Reading[] =>
  [...data.monthEnds].map(([month, { date, value }]) => ({
    month,
    date,
    rate: Number(value),
    valuation: valuationAt(data, date, addMonths(month, -PUBLICATION_LAG_MONTHS)),
  }));

const mean = (values: readonly number[]): number =>
  values.reduce((sum, v) => sum + v, 0) / values.length;
const percent = (value: number, places = 1): string =>
  Number.isFinite(value) ? (100 * value).toFixed(places) : "-";
const row = (cells: readonly (string | number)[]): string => `| ${cells.join(" | ")} |`;
const header = (cells: readonly string[]): string[] => [row(cells), row(cells.map(() => "---"))];
const print = (title: string, lines: readonly string[]): void => {
  console.log(`\n### ${title}\n\n${lines.join("\n")}`);
};

// How far today's figure stands from the one the index of that very month would give, since it is
// read off an index that old.
function carryErrors(data: Data, readings: readonly Reading[]): string[] {
  const sums = new Map<string, { sum: number; count: number }>();
  for (const { date, value } of data.ptax) {
    const month = sums.get(monthOf(date)) ?? { sum: 0, count: 0 };
    sums.set(monthOf(date), { sum: month.sum + Number(value), count: month.count + 1 });
  }
  const index = new Map(data.realIndex.map((p) => [monthOf(p.month), Number(p.value)]));
  const perDollar = (month: string): number | null => {
    const value = index.get(month);
    const ptax = sums.get(month);
    return value && ptax ? value / (ptax.sum / ptax.count) : null;
  };
  const errorAt = (month: string, lag: number): number | null => {
    const cut = perDollar(addMonths(month, -lag));
    const own = perDollar(month);
    return month < CARRY_ERROR_SINCE || cut === null || own === null ? null : cut / own - 1;
  };
  const errors = readings.flatMap(({ month, date, valuation }) => {
    const error = errorAt(month, PUBLICATION_LAG_MONTHS);
    if (error === null) return [];
    const ownReal = valuationAt(data, date, month).real;
    const first = valuation.real?.points[0];
    if (first && ownReal?.points[0]) {
      const byEngine = Number(ownReal.points[0].value) / Number(first.value) - 1;
      expect(Math.abs(byEngine - error)).toBeLessThan(0.001);
    }
    return [{ month, error }];
  });
  const rowOf = (name: string | number, sample: typeof errors): string => {
    const worst = sample.reduce((a, b) => (Math.abs(b.error) > Math.abs(a.error) ? b : a));
    return row([
      name,
      sample.length,
      percent(mean(sample.map((e) => e.error)), 2),
      percent(Math.sqrt(mean(sample.map((e) => e.error ** 2))), 2),
      `${percent(Math.abs(worst.error), 2)} (${worst.month})`,
    ]);
  };
  const names = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  const columns = ["months", "mean %", "rms %", "largest absolute %"];
  const byLag = INDEX_LAGS.map((lag) =>
    rowOf(
      lag,
      readings.flatMap(({ month }) => {
        const error = errorAt(month, lag);
        return error === null ? [] : [{ month, error }];
      }),
    ),
  );
  return [
    ...header(["month", ...columns]),
    rowOf("all", errors),
    ...names.map((name, i) =>
      rowOf(
        name,
        errors.filter((e) => Number(e.month.slice(5, 7)) === i + 1),
      ),
    ),
    "",
    ...header(["months of lag", ...columns]),
    ...byLag,
  ];
}

type Followed = Reading & { change: number };

function followed(data: Data, readings: readonly Reading[], horizon: number): Followed[] {
  return readings.flatMap((reading) => {
    const later = data.monthEnds.get(addMonths(reading.month, horizon));
    return later ? [{ ...reading, change: Math.log(Number(later.value) / reading.rate) }] : [];
  });
}

function separateWindows(sample: readonly Followed[], horizon: number): number {
  let count = 0;
  let free = "";
  for (const { month } of sample) {
    if (month < free) continue;
    count += 1;
    free = addMonths(month, horizon);
  }
  return count;
}

const standings = [
  {
    name: "all",
    of: (v: ExchangeRateValuation): ExchangeRateStanding | null => v.real?.all ?? null,
  },
  { name: "recent", of: (v: ExchangeRateValuation) => v.real?.recent ?? null },
];
const verdicts: readonly (ExchangeRateVerdict | null)[] = [...exchangeRateVerdicts].reverse();

function byVerdict(data: Data, readings: readonly Reading[]): string[] {
  const lines = header([
    "standing",
    "months ahead",
    "verdict",
    "months",
    "PTAX higher %",
    "mean log change %",
    "separate windows",
  ]);
  for (const standing of standings)
    for (const horizon of horizons) {
      const read = followed(data, readings, horizon).filter((r) => standing.of(r.valuation));
      for (const verdict of [...verdicts, null]) {
        const sample = read.filter(
          (r) => verdict === null || standing.of(r.valuation)?.verdict === verdict,
        );
        lines.push(
          row([
            standing.name,
            horizon,
            verdict ?? "all",
            sample.length,
            percent(mean(sample.map((r) => (r.change > 0 ? 1 : 0))), 0),
            percent(mean(sample.map((r) => r.change))),
            separateWindows(sample, horizon),
          ]),
        );
      }
    }
  return lines;
}

function slope(x: readonly number[], y: readonly number[]): number {
  const mx = mean(x);
  const my = mean(y);
  let product = 0;
  let square = 0;
  for (const [i, v] of x.entries()) {
    product += (v - mx) * ((y[i] ?? 0) - my);
    square += (v - mx) ** 2;
  }
  return product / square;
}

// Two-sided: the share of circular shifts of the predictor, none closer than the horizon to the
// true alignment, whose slope is at least as far from zero.
function shiftP(x: readonly number[], y: readonly number[], horizon: number): number {
  const observed = Math.abs(slope(x, y));
  const shifted: number[] = [];
  for (let k = horizon; k <= x.length - horizon; k += 1)
    shifted.push(Math.abs(slope([...x.slice(k), ...x.slice(0, k)], y)));
  return mean(shifted.map((s) => (s >= observed ? 1 : 0)));
}

const predictors = [
  {
    name: "log(today / average)",
    of: ({ real, rate }: ExchangeRateValuation) =>
      real && rate ? Math.log(Number(rate) / Number(real.all.average)) : null,
  },
  {
    name: "log(1 + invested change)",
    of: ({ interest }: ExchangeRateValuation) =>
      interest ? Math.log1p(Number(interest.breakEven.invested.change)) : null,
  },
];

function slopes(data: Data, readings: readonly Reading[]): string[] {
  const lines = header(["predictor", "months ahead", "months", "from", "slope", "shift p"]);
  for (const predictor of predictors)
    for (const horizon of horizons) {
      const sample = followed(data, readings, horizon).flatMap((r) => {
        const x = predictor.of(r.valuation);
        return x === null ? [] : [{ month: r.month, x, y: r.change }];
      });
      const x = sample.map((s) => s.x);
      const y = sample.map((s) => s.y);
      lines.push(
        row([
          predictor.name,
          horizon,
          sample.length,
          sample[0]?.month ?? "-",
          slope(x, y).toFixed(2),
          shiftP(x, y, horizon).toFixed(2),
        ]),
      );
    }
  return lines;
}

// Both currencies compounded as their rates came over the 12 months from each month end.
function againstCdi(data: Data, readings: readonly Reading[]): string[] {
  const outcomes = readings.flatMap(({ month, date, rate }) => {
    const end = data.monthEnds.get(
      addMonths(month, exchangeRateValuationThresholds.breakEvenMonths),
    );
    if (!end) return [];
    let cdi = 1;
    for (const day of data.ptax)
      if (day.date > date && day.date <= end.date)
        cdi *= (1 + Number(lastAt(data.selic, day.date).value) / 100) ** (1 / 252);
    let us = 1;
    for (let day = nextDay(date); day <= end.date; day = nextDay(day))
      us *= 1 + Number(lastAt(data.fed, day).value) / 100 / 360;
    const dollar = Number(end.value) / rate;
    return [{ year: month.slice(0, 4), invested: dollar * us > cdi, idle: dollar > cdi }];
  });
  const rowOf = (name: string, sample: typeof outcomes): string =>
    row([
      name,
      sample.length,
      percent(mean(sample.map((o) => (o.invested ? 1 : 0))), 0),
      percent(mean(sample.map((o) => (o.idle ? 1 : 0))), 0),
    ]);
  return [
    ...header(["starting year", "months", "invested dollar won %", "idle dollar won %"]),
    rowOf("all", outcomes),
    ...[...new Set(outcomes.map((o) => o.year))].map((year) =>
      rowOf(
        year,
        outcomes.filter((o) => o.year === year),
      ),
    ),
  ];
}

function verdictRuns(readings: readonly Reading[]): string[] {
  const runs: { from: string; verdict: ExchangeRateVerdict; months: number }[] = [];
  for (const { month, valuation } of readings) {
    const verdict = valuation.real?.all.verdict;
    if (!verdict) continue;
    const last = runs.at(-1);
    if (last?.verdict === verdict) last.months += 1;
    else runs.push({ from: month, verdict, months: 1 });
  }
  const stretch = readings.filter(
    ({ month, valuation }) => month >= LASTING_FROM && month <= LASTING_TO && valuation.real,
  );
  const expensive = stretch.filter((r) => r.valuation.real?.all.verdict === "expensive");
  return [
    `Expensive at ${String(expensive.length)} of the ${String(stretch.length)} month ends from ${LASTING_FROM} to ${LASTING_TO}.`,
    "",
    ...header(["first month", "verdict", "months"]),
    ...runs.map((run) => row([run.from, run.verdict, run.months])),
  ];
}

function today(data: Data): string[] {
  const date = data.ptax.at(-1)?.date ?? "";
  const { rate, real, interest } = valuationAt(data, date, monthOf(date));
  if (!real || !interest) throw new Error("study: no reading today");
  return [
    `PTAX ${String(rate)} on ${date}, index through ${monthOf(real.indexMonth)} (${String(real.monthsBehind)} months behind).`,
    "",
    ...header([
      "standing",
      "from",
      "to",
      "months",
      "share below",
      "average",
      "distance",
      "verdict",
    ]),
    ...[real.all, real.recent].flatMap((s, i) =>
      s
        ? [
            row([
              standings[i]?.name ?? "",
              monthOf(s.from),
              monthOf(s.to),
              s.months,
              s.shareBelow,
              s.average,
              s.distance,
              s.verdict,
            ]),
          ]
        : [],
    ),
    "",
    `Break-even in 12 months: invested ${interest.breakEven.invested.change} (${interest.breakEven.invested.rate}), idle ${interest.breakEven.idle.change} (${interest.breakEven.idle.rate}).`,
  ];
}

describe.skipIf(files.length === 0)("the dollar against its real rate since 1999", () => {
  it("prints what followed each standing", { timeout: 600_000 }, () => {
    const data = load();
    const readings = readingsOf(data);
    print("Reading today", today(data));
    print(
      "1. Error of carrying an index three months old, and at each lag, since 1999-06",
      carryErrors(data, readings),
    );
    print("2. What the PTAX did after each verdict", byVerdict(data, readings));
    print("3. Slope of the later log change", slopes(data, readings));
    print(
      "4. Dollars against the CDI over 12 months, from each month end since 1999-01",
      againstCdi(data, readings),
    );
    print(
      "5. Table 2 for months since 2017",
      byVerdict(
        data,
        readings.filter((r) => r.month >= RECENT_STRETCH),
      ),
    );
    print("6. The verdict since 1999 at each month end, as runs", verdictRuns(readings));
  });
});
