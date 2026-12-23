import { describe, expect, it } from "vitest";
import {
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
  type SessionDate,
} from "@fetha/contracts";
import { engine, type ChartReadings } from "@fetha/engine";

import { chartDrawings } from "./drawings";

const ticker = tickerSchema.parse("TEST3");

function weekdays(count: number): SessionDate[] {
  const days: SessionDate[] = [];
  const cursor = new Date("2024-01-02T00:00:00.000Z");
  while (days.length < count) {
    if (cursor.getUTCDay() % 6 !== 0) {
      days.push(sessionDateSchema.parse(cursor.toISOString().slice(0, 10)));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

const SESSIONS = weekdays(200);
const price = (value: number) => decimalStringSchema.parse(value.toFixed(2));

// A triangle wave of 20 sessions between 10 and 12: swings at the same two prices, so the engine
// reads a support, a resistance and a retracement; `last` overrides the final close.
async function readingsOf(last?: number): Promise<ChartReadings> {
  const closes = SESSIONS.map((_session, i) => 10 + Math.abs(10 - ((i + 5) % 20)) / 5);
  if (last !== undefined) closes[closes.length - 1] = last;
  const at = (session: string) => instantSchema.parse(`${session}T20:00:00.000Z`);
  const result = await engine.chartReadings({
    ticker,
    at: at(SESSIONS.at(-1) ?? ""),
    view: {
      calendar: SESSIONS.map((date) => ({
        date,
        open: instantSchema.parse(`${date}T13:00:00.000Z`),
        close: at(date),
      })),
      candles: SESSIONS.map((session, i) => ({
        ticker,
        timeframe: "D1" as const,
        session,
        asOf: at(session),
        open: price(closes[i] ?? 0),
        high: price((closes[i] ?? 0) + 0.05),
        low: price((closes[i] ?? 0) - 0.05),
        close: price(closes[i] ?? 0),
        tradedQuantity: 1000,
      })),
      corporateActions: [],
      optionSeries: [],
      optionPrices: [],
      quotes: [],
      macro: [],
      dividendYields: [],
      impliedVolatilityIndex: [],
    },
  });
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

describe("chartDrawings", () => {
  it("draws each level at the engine's price, from its first turn to the session read", async () => {
    const readings = await readingsOf();
    expect(readings.levels.length).toBeGreaterThan(0);

    const levels = chartDrawings(readings, SESSIONS).filter((d) => d.group === "levels");

    expect(levels.map((d) => [d.label, d.line, d.points])).toEqual(
      readings.levels.map((level) => [
        { key: level.role },
        "solid",
        [
          { session: level.firstTurn, price: level.price },
          { session: readings.session, price: level.price },
        ],
      ]),
    );
  });

  it("draws the retracement's leg and each of its ratios at the engine's prices", async () => {
    const readings = await readingsOf();
    const { retracement } = readings;
    if (!retracement) throw new Error("the wave should give a retracement");

    const drawn = chartDrawings(readings, SESSIONS).filter((d) => d.group === "retracement");

    expect(drawn[0]?.points).toEqual([retracement.start, retracement.end]);
    expect(drawn.slice(1).map((d) => d.points)).toEqual(
      retracement.levels.map((level) => [
        { session: retracement.start.session, price: level.price },
        { session: readings.session, price: level.price },
      ]),
    );
    expect(drawn.slice(1).map((d) => d.label)).toEqual(
      retracement.levels.map(({ ratio }) => ({ key: "retracement_ratio", ratio })),
    );
  });

  it("draws a breakout's channel level over the 20 sessions before it and its own", async () => {
    const readings = await readingsOf(13);
    const { breakout } = readings;
    if (!breakout) throw new Error("the close above the wave should be a breakout");

    const [drawn] = chartDrawings(readings, SESSIONS).filter((d) => d.group === "breakout");

    expect(drawn?.label).toEqual({ key: "channel_high" });
    expect(drawn?.points).toEqual([
      { session: SESSIONS.at(-21), price: breakout.level },
      { session: SESSIONS.at(-1), price: breakout.level },
    ]);
  });

  it("outlines a figure through its points and draws its neckline", async () => {
    const point = (index: number, value: string) => ({
      session: SESSIONS[index] ?? SESSIONS[0] ?? sessionDateSchema.parse("2024-01-02"),
      price: decimalStringSchema.parse(value),
    });
    const figure = {
      points: [point(10, "12"), point(20, "10"), point(40, "12.1")],
      neckline: { from: point(20, "10"), to: point(45, "10") },
      confirmedAt: point(45, "10").session,
    };
    const readings: ChartReadings = {
      ...(await readingsOf()),
      levels: [],
      breakout: null,
      retracement: null,
      figures: [
        { kind: "double_top", ...figure },
        { kind: "inverse_head_and_shoulders", ...figure },
      ],
    };

    expect(
      chartDrawings(readings, SESSIONS).map((d) => [d.group, d.line, d.label.key, d.points]),
    ).toEqual([
      ["double", "solid", "outline", figure.points],
      ["double", "dashed", "neckline", [figure.neckline.from, figure.neckline.to]],
      ["head_and_shoulders", "solid", "outline", figure.points],
      ["head_and_shoulders", "dashed", "neckline", [figure.neckline.from, figure.neckline.to]],
    ]);
  });

  it.each([
    ["resistance", "support_test", "support"],
    ["support", "resistance_test", "resistance"],
  ] as const)("labels a %s level that gave a %s as %s", async (role, test, key) => {
    const base = await readingsOf();
    const [level] = base.levels;
    if (!level) throw new Error("the wave should give a level");

    const [drawn] = chartDrawings({ ...base, levels: [{ ...level, role, test }] }, SESSIONS);

    expect(drawn?.label).toEqual({ key });
  });

  it("gives figures that differ only in their last point distinct drawings", async () => {
    const point = (date: string) => ({
      session: sessionDateSchema.parse(date),
      price: decimalStringSchema.parse("10"),
    });
    const figure = (last: string) => ({
      kind: "double_top" as const,
      points: [point("2024-02-01"), point("2024-02-15"), point(last)],
      neckline: { from: point("2024-02-15"), to: point("2024-03-15") },
      confirmedAt: point("2024-03-15").session,
    });
    const readings: ChartReadings = {
      ...(await readingsOf()),
      levels: [],
      breakout: null,
      retracement: null,
      figures: [figure("2024-03-01"), figure("2024-03-04")],
    };

    const ids = chartDrawings(readings, SESSIONS).map((d) => d.id);

    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });

  it("draws nothing for a ticker with no session read", async () => {
    expect(chartDrawings({ ...(await readingsOf()), session: null }, SESSIONS)).toEqual([]);
  });
});
