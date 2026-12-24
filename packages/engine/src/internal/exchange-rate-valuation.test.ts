import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  exchangeRateValuationThresholds,
  type ExchangeRateObservation,
  type ExchangeRateValuation,
  type ExchangeRateValuationInput,
  type MonthlyValue,
} from "../api";
import { engine } from "../engine";
import { decimalString } from "../test/support";
import { computeExchangeRateValuation } from "./exchange-rate-valuation";

const provenanceBase = {
  engineVersion: "0.0.0-test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [] as string[],
};

// Later than any `at` of these tests, for a row the reading must not see.
const END = "2030-01-01T00:00:00.000Z";

const DAY_MS = 86_400_000;
const daysAfter = (date: string, days: number): string =>
  new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

// The month `offset` months after January 1999, as `YYYY-MM`.
const monthOf = (offset: number): string =>
  new Date(Date.UTC(1999, offset, 1)).toISOString().slice(0, 7);
const firstDayOf = (offset: number): string => `${monthOf(offset)}-01`;

const observation = (date: string, rate: string): ExchangeRateObservation => ({
  date,
  asOf: `${date}T16:00:00.000Z`,
  rate: decimalString(rate),
});

const ratesIn = (offset: number, rate: string, count = 15): ExchangeRateObservation[] =>
  Array.from({ length: count }, (_, i) =>
    observation(`${monthOf(offset)}-${String(i + 1).padStart(2, "0")}`, rate),
  );

const indexOf = (values: readonly (number | string)[], start = 0): MonthlyValue[] =>
  values.map((value, i) => ({
    month: firstDayOf(start + i),
    value: decimalString(String(value)),
  }));

const blocks = (...sizes: [number, number][]): number[] =>
  sizes.flatMap(([count, value]) => Array<number>(count).fill(value));

// Twenty months each at 100, 200 and 150 of the index. The newest month, the 60th, has PTAX
// averaging 3, so in its money the months are worth 2, 4 and 3 reais, 3 on average.
const index = indexOf(blocks([20, 100], [20, 200], [20, 150]));
const inNewestMonth = ratesIn(59, "3.0000");

// Read at the instant of the newest rate unless a test says otherwise.
const input = (
  today: string,
  over: Partial<ExchangeRateValuationInput> = {},
): ExchangeRateValuationInput => {
  const rates = over.rates ?? [...inNewestMonth, observation(`${monthOf(60)}-05`, today)];
  return {
    realIndex: index,
    interest: null,
    at: rates.at(-1)?.asOf ?? `${monthOf(60)}-10T00:00:00.000Z`,
    ...over,
    rates,
  };
};

function value(given: ExchangeRateValuationInput): ExchangeRateValuation {
  const result = computeExchangeRateValuation(given, provenanceBase);
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

const realOf = (given: ExchangeRateValuationInput) => {
  const { real } = value(given);
  if (!real) throw new Error("no real reading");
  return real;
};

describe("exchangeRateValuation: today against the real rate", () => {
  it("states every month in the money of the newest index month and compares today with it", () => {
    const reading = value(input("3.5000"));
    expect(reading).toMatchObject({
      date: `${monthOf(60)}-05`,
      rate: "3.5000",
      missing: null,
      interest: null,
      notes: [],
      thresholds: exchangeRateValuationThresholds,
      provenance: { engineVersion: "0.0.0-test", truncated: [] },
    });
    const real = realOf(input("3.5000"));
    expect(real.indexMonth).toBe("2003-12-01");
    expect(real.monthsBehind).toBe(1);
    expect(real.points).toHaveLength(60);
    expect([real.points[0], real.points[20], real.points[59]]).toEqual([
      { month: "1999-01-01", value: "2.0000" },
      { month: "2000-09-01", value: "4.0000" },
      { month: "2003-12-01", value: "3.0000" },
    ]);
    expect(real.highest).toEqual({ month: "2000-09-01", value: "4.0000" });
    expect(real.lowest).toEqual({ month: "1999-01-01", value: "2.0000" });
    expect(real.all).toEqual({
      from: "1999-01-01",
      to: "2003-12-01",
      months: 60,
      shareBelow: "0.6667",
      average: "3.0000",
      distance: "0.1667",
      verdict: "expensive",
    });
    expect(real.recent).toBeNull();
  });

  it.each([
    // below counts: months worth strictly less than today, of 60
    ["2.0000", "0.0000", "cheap"],
    ["3.0000", "0.3333", "cheap"],
    ["3.0001", "0.6667", "expensive"],
    ["4.0001", "1.0000", "expensive"],
  ])("reads %s as %s of the months below: %s", (today, shareBelow, verdict) => {
    expect(realOf(input(today)).all).toMatchObject({ shareBelow, verdict });
  });

  it.each([
    [20, "cheap"],
    [21, "middle"],
    [39, "middle"],
    [40, "expensive"],
  ])("with %i of 60 months below, reads %s", (below, verdict) => {
    const realIndex = indexOf(blocks([below, 100], [60 - below, 200]));
    expect(realOf(input("2.0000", { realIndex })).all.verdict).toBe(verdict);
  });

  it("ignores index months before 1999", () => {
    const before = indexOf([900, 900], -2);
    expect(realOf(input("3.5000", { realIndex: [...before, ...index] }))).toEqual(
      realOf(input("3.5000")),
    );
  });

  it("does not depend on the order of the index", () => {
    expect(realOf(input("3.5000", { realIndex: [...index].reverse() }))).toEqual(
      realOf(input("3.5000")),
    );
  });

  it("gives the newest 120 months their own standing", () => {
    const longer = (months: number) =>
      realOf({
        rates: [...ratesIn(months - 1, "3.0000"), observation(`${monthOf(months)}-05`, "3.5000")],
        realIndex: indexOf(blocks([months - 100, 200], [100, 100])),
        interest: null,
        at: `${monthOf(months)}-05T16:00:00.000Z`,
      });
    expect(longer(119).recent).toBeNull();
    expect(longer(120).recent).toEqual(longer(120).all);
    // In the money of the newest month the first 30 are worth 6 reais and the rest 3.
    expect(longer(130).all).toMatchObject({ months: 130, shareBelow: "0.7692", average: "3.6923" });
    expect(longer(130).recent).toEqual({
      from: firstDayOf(10),
      to: firstDayOf(129),
      months: 120,
      shareBelow: "0.8333",
      average: "3.5000",
      distance: "0.0000",
      verdict: "expensive",
    });
  });
});

describe("exchangeRateValuation: too short a series", () => {
  const missingOf = (given: ExchangeRateValuationInput) => {
    const reading = value(given);
    expect(reading.real).toBeNull();
    return reading.missing;
  };

  it("has no rate", () => {
    expect(missingOf(input("3.5000", { rates: [] }))).toBe("no_rate");
    expect(value(input("3.5000", { rates: [] }))).toMatchObject({ date: null, rate: null });
  });

  it("has no index", () => {
    expect(missingOf(input("3.5000", { realIndex: [] }))).toBe("no_index");
  });

  it("takes an index six months behind the latest rate and not seven", () => {
    const at = (offset: number) => [...inNewestMonth, observation(`${monthOf(offset)}-05`, "3.5")];
    expect(realOf(input("3.5", { rates: at(65) })).monthsBehind).toBe(6);
    expect(missingOf(input("3.5", { rates: at(66) }))).toBe("index_too_old");
  });

  it("needs 15 rates in the newest index month", () => {
    const rates = [...ratesIn(59, "3.0000", 14), observation(`${monthOf(60)}-05`, "3.5000")];
    expect(missingOf(input("3.5", { rates }))).toBe("index_month_without_rates");
  });

  it("needs 60 months since 1999", () => {
    const realIndex = index.slice(1);
    expect(missingOf(input("3.5", { realIndex }))).toBe("too_few_months");
  });
});

describe("exchangeRateValuation: stale figures", () => {
  const latest = `${monthOf(60)}-05`;
  const at = (days: number) => `${daysAfter(latest, days)}T12:00:00.000Z`;
  const interest = (domestic: string, foreign: string) => ({
    domestic: { date: domestic, annualRate: decimalString("0.1365") },
    foreign: { date: foreign, annualRate: decimalString("0.0414") },
  });

  it("still reads a PTAX 15 days older than `at`", () => {
    const reading = value(input("3.5", { at: at(15), interest: interest(at(0), at(0)) }));
    expect(reading.missing).toBeNull();
    expect(reading.real).not.toBeNull();
    expect(reading.interest).not.toBeNull();
  });

  it("says nothing about today with a PTAX 16 days old", () => {
    const fresh = daysAfter(latest, 16);
    const reading = value(input("3.5", { at: at(16), interest: interest(fresh, fresh) }));
    expect(reading).toMatchObject({
      date: latest,
      rate: "3.5000",
      real: null,
      missing: "rate_too_old",
      interest: null,
    });
  });

  it.each(["domestic", "foreign"] as const)(
    "prices the break-even with a %s rate 15 days old and not 16",
    (side) => {
      const read = (age: number) => {
        const given = interest(latest, latest);
        given[side].date = daysAfter(latest, -age);
        return value(input("3.5", { interest: given }));
      };
      expect(read(15).interest).not.toBeNull();
      expect(read(16).interest).toBeNull();
      expect(read(16).real).not.toBeNull();
    },
  );
});

describe("exchangeRateValuation: errors", () => {
  const errorOf = (given: ExchangeRateValuationInput) => {
    const result = computeExchangeRateValuation(given, provenanceBase);
    return result.ok ? null : result.error;
  };
  const withRow = (at: number, row: Partial<MonthlyValue>) =>
    input("3.5", { realIndex: index.map((r, i) => (i === at ? { ...r, ...row } : r)) });

  it.each([
    ["a month after the month of `at`", input("3.5", { at: "2003-11-30T23:00:00.000Z" }), 59],
    ["a day that is not the first", withRow(2, { month: "1999-03-02" }), 2],
    ["a duplicate month", withRow(2, { month: "1999-02-01" }), 2],
    ["a gap", input("3.5", { realIndex: index.filter((_, i) => i !== 2) }), 2],
  ])("refuses %s in the index", (_, given, row) => {
    expect(errorOf(given)).toMatchObject({
      code: "invalid_input",
      path: `realIndex[${String(row)}].month`,
    });
  });

  it.each(["0", "0.00", "-5", "abc", ""])("refuses the index value %j", (bad) => {
    expect(errorOf(withRow(3, { value: decimalString(bad) }))).toMatchObject({
      code: "invalid_input",
      path: "realIndex[3].value",
    });
  });

  it("refuses a bad rate as the exchange-rate reading does", () => {
    expect(errorOf(input("0"))).toMatchObject({ code: "invalid_input", path: "rates[15].rate" });
  });
});

describe("exchangeRateValuation: invariants", () => {
  const series = fc.record({
    values: fc.array(fc.integer({ min: 50, max: 400 }), { minLength: 60, maxLength: 140 }),
    // ten-thousandths of a real
    newestMonth: fc.integer({ min: 10_000, max: 80_000 }),
    today: fc.integer({ min: 10_000, max: 80_000 }),
  });
  type Series = { values: number[]; newestMonth: number; today: number };

  const rate = (ticks: number, factor = 1): string =>
    new Decimal(ticks).mul(factor).div(10_000).toFixed(4);

  const givenBy = (
    { values, newestMonth, today }: Series,
    { indexFactor = 1, rateFactor = 1 } = {},
  ): ExchangeRateValuationInput => ({
    rates: [
      ...ratesIn(values.length - 1, rate(newestMonth, rateFactor)),
      observation(`${monthOf(values.length)}-05`, rate(today, rateFactor)),
    ],
    realIndex: indexOf(values.map((v) => v * indexFactor)),
    interest: null,
    at: `${monthOf(values.length)}-05T16:00:00.000Z`,
  });

  const factor = fc.integer({ min: 2, max: 9 });

  it("does not change when the whole index is scaled", () => {
    fc.assert(
      fc.property(series, factor, (s, indexFactor) => {
        expect(value(givenBy(s, { indexFactor }))).toEqual(value(givenBy(s)));
      }),
    );
  });

  it("scales the money with the PTAX and keeps share, distance and verdict", () => {
    fc.assert(
      fc.property(series, factor, (s, rateFactor) => {
        const once = realOf(givenBy(s));
        const scaled = realOf(givenBy(s, { rateFactor }));
        const near = (a: string, b: string) => {
          expect(new Decimal(a).sub(new Decimal(b).mul(rateFactor)).abs().toNumber()).toBeLessThan(
            0.0001 * rateFactor,
          );
        };
        near(scaled.all.average, once.all.average);
        for (const [i, point] of scaled.points.entries())
          near(point.value, once.points[i]?.value ?? "0");
        for (const key of ["shareBelow", "distance", "verdict"] as const) {
          expect(scaled.all[key]).toBe(once.all[key]);
          expect(scaled.recent?.[key]).toBe(once.recent?.[key]);
        }
      }),
    );
  });

  it("never lowers the share when today's rate rises", () => {
    fc.assert(
      fc.property(series, fc.nat(20_000), (s, rise) => {
        const before = realOf(givenBy(s));
        const after = realOf(givenBy({ ...s, today: s.today + rise }));
        expect(new Decimal(after.all.shareBelow).gte(before.all.shareBelow)).toBe(true);
      }),
    );
  });

  it("never reads a rate published after `at`", () => {
    fc.assert(
      fc.property(series, fc.integer({ min: 1, max: 80_000 }), (s, ticks) => {
        const given = givenBy(s);
        const at = given.rates.at(-1)?.asOf ?? "";
        const future = observation(`${monthOf(s.values.length)}-06`, rate(ticks));
        const late = {
          ...observation(`${monthOf(s.values.length - 1)}-20`, rate(ticks)),
          asOf: END,
        };
        expect(value({ ...given, at, rates: [...given.rates, future, late] })).toEqual(
          value({ ...given, at }),
        );
      }),
    );
  });
});

describe("engine.exchangeRateValuation", () => {
  it("is the computation, stamped without a market view", async () => {
    const result = await engine.exchangeRateValuation(input("3.5000"));
    expect(result).toMatchObject({
      ok: true,
      value: { real: { all: { verdict: "expensive" } }, provenance: { dataVersion: null } },
    });
  });
});

describe("exchangeRateValuation: the 12-month break-even", () => {
  const dated = (date: string, annualRate: string) => ({
    date,
    annualRate: decimalString(annualRate),
  });
  const interest = {
    domestic: dated("2004-01-05", "0.1365"),
    foreign: dated("2004-01-02", "0.0414"),
  };
  const given = (over: Partial<ExchangeRateValuationInput> = {}) =>
    input("5.6568", { interest, ...over });

  it("compounds the foreign rate from 360 days and prices both ways of holding dollars", () => {
    // (1 + 0.0414 / 360)^365 - 1 = 0.042866; 1.1365 / 1.042866 - 1 = 0.089785
    expect(value(given()).interest).toEqual({
      ...interest,
      foreignEffective: "0.042866",
      breakEven: {
        invested: { change: "0.089785", rate: "6.1647" },
        idle: { change: "0.136500", rate: "6.4290" },
      },
    });
  });

  it("is there when the real reading is not", () => {
    const reading = value(given({ realIndex: [] }));
    expect(reading.real).toBeNull();
    expect(reading.interest?.breakEven.idle.change).toBe("0.136500");
  });

  it("is null without a rate to apply it to, or without the interest rates", () => {
    expect(value(given({ rates: [] })).interest).toBeNull();
    expect(value(given({ interest: null })).interest).toBeNull();
  });

  it.each(["domestic", "foreign"] as const)("refuses a bad %s rate or date", (side) => {
    const errorOf = (row: { date?: string; annualRate?: string }) => {
      const bad = { ...interest, [side]: { ...interest[side], ...row } };
      const result = computeExchangeRateValuation(
        given({ interest: bad, at: "2004-01-10T00:00:00.000Z" }),
        provenanceBase,
      );
      return result.ok ? null : result.error;
    };
    for (const annualRate of ["-1", "-2", "abc", ""]) {
      expect(errorOf({ annualRate })).toMatchObject({
        code: "invalid_input",
        path: `interest.${side}.annualRate`,
      });
    }
    expect(errorOf({ date: "2004-01-11" })).toMatchObject({ path: `interest.${side}.date` });
    expect(errorOf({ date: "2004-01-10", annualRate: "-0.5" })).toBeNull();
  });

  it("leaves the rate where it is when both currencies pay the same", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3000 }), (points) => {
        const foreign = new Decimal(points).div(10_000);
        const effective = foreign.div(360).add(1).pow(365).sub(1);
        const reading = value(
          given({
            interest: {
              domestic: dated("2004-01-05", effective.toFixed()),
              foreign: dated("2004-01-05", foreign.toFixed()),
            },
          }),
        );
        expect(reading.interest?.breakEven.invested).toEqual({
          change: "0.000000",
          rate: "5.6568",
        });
      }),
    );
  });
});
