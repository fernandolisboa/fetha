import Decimal from "decimal.js";
import { describe, expect, it } from "vitest";
import { chartOutcomeThresholds, exchangeRateReadingThresholds } from "../api";
import { edgeOf, type Observation } from "../internal/chart/edge-statistics";
import { findSwings } from "../internal/chart/swings";
import {
  computeExchangeRateReading,
  rateLevelsAt,
  ratePoint,
  rateTrend,
  type RatePoint,
} from "../internal/exchange-rate-reading";
import { sma } from "../internal/indicators/sma";
import { decimalString } from "../test/support";

// The engine has no Node types on purpose; this file alone runs outside it.
declare const process: {
  env: Record<string, string | undefined>;
  getBuiltinModule: (id: "node:fs") => { readFileSync: (path: string, encoding: "utf8") => string };
};
declare const console: { log(text: string): void };

// ADR-0101's record of what followed each reading of the PTAX since 1999. PTAX_STUDY_FILES lists,
// comma-separated, Bacen SGS answers named <pair>-<anything>.json (series 1 for usd, 21619 for eur):
// https://api.bcb.gov.br/dados/serie/bcdata.sgs.1/dados?formato=json&dataInicial=01/01/1999&dataFinal=31/12/2008
const files = process.env.PTAX_STUDY_FILES?.split(",") ?? [];
const pairs = [...new Set(files.map(pairOf))];
const { trendLengths } = exchangeRateReadingThresholds;
const firstRead = Math.max(...trendLengths) - 1;
const sampled = 50;

function pairOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1).split("-")[0] ?? "";
}

function ratesOf(pair: string): RatePoint[] {
  const { readFileSync } = process.getBuiltinModule("node:fs");
  return files
    .filter((file) => pairOf(file) === pair)
    .flatMap((file) => JSON.parse(readFileSync(file, "utf8")) as { data: string; valor: string }[])
    .map(({ data, valor }) => ratePoint(data.split("/").reverse().join("-"), new Decimal(valor)))
    .sort((a, b) => a.date.localeCompare(b.date));
}

const kinds = [
  { name: "up trend", direction: "up" },
  { name: "down trend", direction: "down" },
  { name: "support test", direction: "up" },
  { name: "resistance test", direction: "down" },
] as const;
type Kind = (typeof kinds)[number]["name"];

function readingsOf(points: readonly RatePoint[]): Set<Kind>[] {
  const closes = points.map((p) => p.close);
  const [short, long] = trendLengths.map((length) => sma(closes, length));
  const swings = findSwings(points);
  return points.map((point, position) => {
    const read = new Set<Kind>();
    if (position < firstRead) return read;
    const trend = rateTrend(point.close, short?.[position] ?? null, long?.[position] ?? null);
    if (trend === "up") read.add("up trend");
    if (trend === "down") read.add("down trend");
    for (const { test } of rateLevelsAt(points, swings, position)) {
      if (test === "support_test") read.add("support test");
      if (test === "resistance_test") read.add("resistance test");
    }
    return read;
  });
}

function expectEngineAgrees(points: readonly RatePoint[], readings: readonly Set<Kind>[]): void {
  const rates = points.map(({ date, close }) => ({
    date,
    asOf: `${date}T16:00:00.000Z`,
    rate: decimalString(close.toFixed()),
  }));
  const step = (points.length - 1 - firstRead) / (sampled - 1);
  for (let i = 0; i < sampled; i += 1) {
    const position = firstRead + Math.round(i * step);
    const result = computeExchangeRateReading(
      { rates, at: rates[position]?.asOf ?? "" },
      {
        engineVersion: "calibration",
        pricingModel: "bsm_continuous_yield",
        dataVersion: null,
        datasetNotes: [],
      },
    );
    if (!result.ok) throw new Error(result.error.code);
    const { trend, levels, date } = result.value;
    const read = readings[position] ?? new Set<Kind>();
    expect([date, read.has("up trend"), read.has("down trend")]).toEqual([
      points[position]?.date,
      trend === "up",
      trend === "down",
    ]);
    expect([read.has("support test"), read.has("resistance test")]).toEqual([
      levels.some((level) => level.test === "support_test"),
      levels.some((level) => level.test === "resistance_test"),
    ]);
  }
}

const percent = (value: number): string => (100 * value).toFixed(2);

function sampleOf(
  { name, direction }: (typeof kinds)[number],
  horizon: number,
  points: readonly RatePoint[],
  readings: readonly Set<Kind>[],
  from = "",
  before = "9999",
): { ordinary: Observation[]; occurrences: Observation[] } {
  const ordinary: Observation[] = [];
  const occurrences: Observation[] = [];
  for (let position = firstRead; position + horizon < points.length; position += 1) {
    const now = points[position]?.close;
    const later = points[position + horizon]?.close;
    const date = points[position]?.date;
    if (!now || !later || !date) throw new Error("study: rate within bounds");
    if (date < from || date >= before) continue;
    const observation = {
      position,
      hit: direction === "up" ? later.gt(now) : later.lt(now),
      value: later.div(now).sub(1).toNumber(),
    };
    ordinary.push(observation);
    if (readings[position]?.has(name)) occurrences.push(observation);
  }
  return { ordinary, occurrences };
}

function rowOf(
  pair: string,
  kind: (typeof kinds)[number],
  horizon: number,
  points: readonly RatePoint[],
  readings: readonly Set<Kind>[],
): string {
  const sample = sampleOf(kind, horizon, points, readings);
  const edge = edgeOf([sample], horizon);
  const cells = [pair.toUpperCase(), kind.name, String(horizon), String(sample.occurrences.length)];
  if (edge === null)
    return `| ${[...cells, "-", "-", "-", "-", "-", "-", "too few"].join(" | ")} |`;
  const verdict = edge.low > 0 ? "better" : edge.high < 0 ? "worse" : "no difference";
  return `| ${[
    ...cells,
    `${percent(edge.rate)}%`,
    `${percent(edge.ordinaryRate)}%`,
    percent(edge.edge),
    `${percent(edge.low)} to ${percent(edge.high)}`,
    `${percent(edge.average)}%`,
    `${percent(edge.ordinaryAverage)}%`,
    verdict,
  ].join(" | ")} |`;
}

const stretches = [
  { name: "1999 to 2007", from: "1999", before: "2008" },
  { name: "2008 to 2016", from: "2008", before: "2017" },
  { name: "2017 on", from: "2017", before: "9999" },
];

function stretchRowOf(
  pair: string,
  stretch: (typeof stretches)[number],
  horizon: number,
  points: readonly RatePoint[],
  readings: readonly Set<Kind>[],
): string {
  const [upTrend] = kinds;
  const { from, before } = stretch;
  const edge = edgeOf([sampleOf(upTrend, horizon, points, readings, from, before)], horizon);
  const figures = edge
    ? [percent(edge.edge), `${percent(edge.low)} to ${percent(edge.high)}`]
    : ["-", "-"];
  return `| ${[pair.toUpperCase(), stretch.name, String(horizon), ...figures].join(" | ")} |`;
}

describe.skipIf(files.length === 0)("exchange-rate readings over the PTAX since 1999", () => {
  it("prints what followed each reading", { timeout: 600_000 }, () => {
    const lines = [
      "| pair | reading | rates ahead | occurrences | went its way | ordinary | edge, points | interval, points | average return | ordinary average | verdict |",
      "| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | --- |",
    ];
    const stretchLines = [
      "| pair | up trend, from | rates ahead | edge, points | interval, points |",
      "| --- | --- | ---: | ---: | --- |",
    ];
    for (const pair of pairs) {
      const points = ratesOf(pair);
      const readings = readingsOf(points);
      expectEngineAgrees(points, readings);
      const read = `${String(points.length)} rates, ${String(points[0]?.date)} to ${String(points.at(-1)?.date)}`;
      console.log(`${pair.toUpperCase()}: ${read}, read from ${String(points[firstRead]?.date)}`);
      for (const kind of kinds)
        for (const horizon of chartOutcomeThresholds.horizons)
          lines.push(rowOf(pair, kind, horizon, points, readings));
      for (const stretch of stretches)
        for (const horizon of chartOutcomeThresholds.horizons)
          stretchLines.push(stretchRowOf(pair, stretch, horizon, points, readings));
    }
    console.log(lines.join("\n"));
    console.log(stretchLines.join("\n"));
  });
});
