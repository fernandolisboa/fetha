import Decimal from "decimal.js";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Instant, SessionDate, Ticker } from "@fetha/contracts";
import type {
  Candle,
  CompanyFundamentalsInput,
  CompanyListing,
  CompanyStatement,
  CorporateActionFactor,
  ListedShareCount,
  ShareClass,
  StatementBalance,
} from "../api";
import { companySectors } from "../api";
import { addDays } from "../internal/calendar-days";
import { computeCompanyFundamentals } from "../internal/company-fundamentals";
import { assertDefined } from "../internal/invariant";
import {
  balance,
  candle,
  closeOf,
  deliveredOn,
  fundamentalsCalendar,
  income,
  listing,
  marketView,
  READING_AT,
  READING_DAY,
  shareCount,
} from "../test/company-fundamentals-fixture";
import { decimalString } from "../test/support";

const provenanceBase = {
  engineVersion: "0.0.0-test",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [] as string[],
};

const roots = ["ALFA", "BETA", "GAMA", "DELT"] as const;
const suffixes: [string, ShareClass][] = [
  ["3", "on"],
  ["4", "pn"],
  ["5", "pn"],
  ["11", "unit"],
];

const atMs = Date.parse(READING_AT);
const minutesAfterAt = (minutes: number): Instant =>
  new Date(atMs + minutes * 60_000).toISOString();

const listingsArbitrary: fc.Arbitrary<CompanyListing[]> = fc
  .uniqueArray(fc.integer({ min: 0, max: roots.length - 1 }), { minLength: 1, maxLength: 4 })
  .chain((indexes) =>
    fc.tuple(
      ...indexes.map((index) =>
        fc
          .tuple(
            fc.constantFrom(...companySectors, "other", "other", "other"),
            fc.subarray(suffixes),
          )
          .map(([sector, chosen]) => {
            const root = assertDefined(roots[index], "root");
            return listing(
              `C${String(index)}`,
              chosen.map(([suffix, shareClass]): [Ticker, ShareClass] => [
                `${root}${suffix}`,
                shareClass,
              ]),
              sector,
            );
          }),
      ),
    ),
  );

type PeriodTemplate = Pick<
  CompanyStatement,
  "form" | "periodEnd" | "quarterStart" | "fiscalYearStart"
>;
const periods: PeriodTemplate[] = [
  {
    form: "quarterly",
    periodEnd: "2025-09-30",
    quarterStart: "2025-07-01",
    fiscalYearStart: "2025-01-01",
  },
  { form: "annual", periodEnd: "2025-12-31", quarterStart: null, fiscalYearStart: "2025-01-01" },
  {
    form: "quarterly",
    periodEnd: "2026-03-31",
    quarterStart: "2026-01-01",
    fiscalYearStart: "2026-01-01",
  },
  {
    form: "quarterly",
    periodEnd: "2026-06-30",
    quarterStart: "2026-04-01",
    fiscalYearStart: "2026-01-01",
  },
  {
    form: "quarterly",
    periodEnd: "2026-09-30",
    quarterStart: "2026-07-01",
    fiscalYearStart: "2026-01-01",
  },
  { form: "annual", periodEnd: "2026-06-30", quarterStart: null, fiscalYearStart: "2025-07-01" },
];

const amount = fc.integer({ min: -2000, max: 20000 }).map(String);
const line = fc.option(amount, { freq: 60, nil: null });
const balanceKeys = Object.keys(balance()) as (keyof StatementBalance)[];
const balanceArbitrary = fc
  .tuple(...balanceKeys.map(() => line))
  .map((values) =>
    balance(Object.fromEntries(balanceKeys.map((key, i) => [key, values[i] ?? null]))),
  );
const incomeArbitrary = fc
  .tuple(amount, fc.option(fc.integer({ min: 0, max: 300 }).map(String), { freq: 40, nil: null }))
  .map(([ebit, equity]) => income(ebit, equity));
const filedClass = fc
  .tuple(fc.integer({ min: 0, max: 3000 }), fc.integer({ min: 0, max: 3100 }))
  .map(([capital, treasury]) => ({ capital, treasury: Math.min(treasury, capital + 100) }));
const filedArbitrary = fc.option(fc.record({ on: filedClass, pn: filedClass }), {
  freq: 4,
  nil: null,
});

type Timed<T> = { row: T; future: boolean };

const futureArbitrary = fc.oneof(
  { weight: 3, arbitrary: fc.constant(false) },
  { weight: 1, arbitrary: fc.constant(true) },
);

const statementsOf = (company: string): fc.Arbitrary<Timed<CompanyStatement>[]> =>
  fc
    .uniqueArray(
      fc.record({
        period: fc.constantFrom(0, 1, 2, 3, 4, 5, 5, 5),
        version: fc.integer({ min: 1, max: 3 }),
        future: futureArbitrary,
        basis: fc.constantFrom("consolidated" as const, "individual" as const),
        chart: fc.oneof(
          { weight: 15, arbitrary: fc.constant("standard" as const) },
          { weight: 1, arbitrary: fc.constant("financial" as const) },
        ),
        quarter: incomeArbitrary,
        yearToDate: incomeArbitrary,
        balance: balanceArbitrary,
        filedCapital: filedArbitrary,
      }),
      { minLength: 1, maxLength: 6, selector: (s) => `${String(s.period)}|${String(s.version)}` },
    )
    .map((drawn) =>
      drawn.map((s) => {
        const period = assertDefined(periods[s.period], "period template");
        const asOf = s.future
          ? minutesAfterAt(s.period * 10 + s.version)
          : deliveredOn(addDays(period.periodEnd, 30 + s.version));
        return {
          future: s.future,
          row: {
            company,
            ...period,
            version: s.version,
            asOf,
            basis: s.basis,
            chart: s.chart,
            quarter: period.form === "quarterly" ? s.quarter : null,
            yearToDate: s.yearToDate,
            balance: s.balance,
            filedCapital: s.filedCapital,
          },
        };
      }),
    );

const shareCountsOf = (ticker: Ticker): fc.Arbitrary<Timed<ListedShareCount>[]> =>
  fc.array(
    fc
      .record({
        shares: fc.integer({ min: 0, max: 3000 }),
        age: fc.integer({ min: 0, max: 110 }),
        future: futureArbitrary,
      })
      .map(({ shares, age, future }) => {
        const session = addDays(READING_DAY, -age);
        const asOf = future ? minutesAfterAt(age + 1) : closeOf(session);
        return { future, row: shareCount(ticker, shares, session, asOf) };
      }),
    { maxLength: 2 },
  );

const sessionDates = fundamentalsCalendar.map((s) => s.date);

const candlesOf = (ticker: Ticker): fc.Arbitrary<Timed<Candle>[]> =>
  fc
    .uniqueArray(
      fc.record({
        session: fc.integer({ min: 0, max: sessionDates.length - 1 }),
        version: fc.integer({ min: 0, max: 2 }),
        future: futureArbitrary,
        cents: fc.integer({ min: 1, max: 10000 }),
        tradedQuantity: fc.integer({ min: 0, max: 5000 }),
      }),
      {
        maxLength: 5,
        selector: (c) => `${String(c.session)}|${String(c.version)}|${String(c.future)}`,
      },
    )
    .map((drawn) =>
      drawn.map((c) => {
        const session: SessionDate = assertDefined(sessionDates[c.session], "session");
        const asOf = c.future
          ? minutesAfterAt(c.session * 10 + c.version + 1)
          : new Date(Date.parse(closeOf(session)) - c.version * 60_000).toISOString();
        return {
          future: c.future,
          row: candle(ticker, session, (c.cents / 100).toFixed(2), c.tradedQuantity, asOf),
        };
      }),
    );

const corporateActionsOf = (tickers: Ticker[]): fc.Arbitrary<Timed<CorporateActionFactor>[]> =>
  fc
    .uniqueArray(
      fc.record({
        ticker: fc.constantFrom(...tickers),
        offset: fc.integer({ min: -5, max: 120 }),
        future: futureArbitrary,
      }),
      { maxLength: 3, selector: (a) => `${a.ticker}|${String(a.offset)}` },
    )
    .map((drawn) =>
      drawn
        .filter((a) => a.future || a.offset >= 0)
        .map((a) => {
          const exDate = addDays(READING_DAY, -a.offset);
          return {
            future: a.future,
            row: {
              ticker: a.ticker,
              exDate,
              asOf: a.future ? minutesAfterAt(a.offset + 10) : closeOf(addDays(exDate, -1)),
              factor: decimalString("0.5"),
            },
          };
        }),
    );

type Fixture = {
  companies: CompanyListing[];
  statements: Timed<CompanyStatement>[];
  shareCounts: Timed<ListedShareCount>[];
  candles: Timed<Candle>[];
  corporateActions: Timed<CorporateActionFactor>[];
};

const flatten = <T>(groups: T[][]): T[] => groups.flat();

const fixtureArbitrary: fc.Arbitrary<Fixture> = listingsArbitrary.chain((companies) => {
  const tickers = [...companies.flatMap((c) => c.tickers.map((t) => t.ticker)), "ZZZZ3"];
  return fc.record({
    companies: fc.constant(companies),
    statements: fc
      .tuple(...[...companies.map((c) => c.company), "C9"].map(statementsOf))
      .map(flatten),
    shareCounts: fc.tuple(...tickers.map(shareCountsOf)).map(flatten),
    candles: fc.tuple(...tickers.map(candlesOf)).map(flatten),
    corporateActions: corporateActionsOf(tickers),
  });
});

const rows = <T>(timed: readonly Timed<T>[], withFuture: boolean): T[] =>
  timed.filter((t) => withFuture || !t.future).map((t) => t.row);

function inputOf(fixture: Fixture, withFuture: boolean): CompanyFundamentalsInput {
  return {
    view: marketView(rows(fixture.candles, withFuture), rows(fixture.corporateActions, withFuture)),
    companies: fixture.companies,
    statements: rows(fixture.statements, withFuture),
    shareCounts: rows(fixture.shareCounts, withFuture),
    at: READING_AT,
  };
}

const shuffle = <T>(items: readonly T[], seed: number): T[] => {
  const copy = [...items];
  let s = seed;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1);
    const a = assertDefined(copy[i], "shuffle");
    copy[i] = assertDefined(copy[j], "shuffle");
    copy[j] = a;
  }
  return copy;
};

const read = (input: CompanyFundamentalsInput) => computeCompanyFundamentals(input, provenanceBase);

describe("companyFundamentals invariants", () => {
  it("reads every generated fixture without an error", () => {
    fc.assert(
      fc.property(fixtureArbitrary, (fixture) => {
        const result = read(inputOf(fixture, true));
        expect(result.ok).toBe(true);
        if (result.ok) expect(result.value.companies).toHaveLength(fixture.companies.length);
      }),
    );
  });

  it("is order-invariant: permuting every input array never changes the reading", () => {
    fc.assert(
      fc.property(fixtureArbitrary, fc.integer({ min: 0, max: 1_000_000 }), (fixture, seed) => {
        const input = inputOf(fixture, true);
        const permuted: CompanyFundamentalsInput = {
          view: marketView(
            shuffle(input.view.candles, seed),
            shuffle(input.view.corporateActions, seed + 1),
            shuffle(input.view.calendar, seed + 2),
          ),
          companies: shuffle(
            input.companies.map((c) => ({ ...c, tickers: shuffle(c.tickers, seed + 3) })),
            seed + 4,
          ),
          statements: shuffle(input.statements, seed + 5),
          shareCounts: shuffle(input.shareCounts, seed + 6),
          at: input.at,
        };
        expect(read(permuted)).toEqual(read(input));
      }),
    );
  });

  it("is deterministic: the same input reads deep-equal twice", () => {
    fc.assert(
      fc.property(fixtureArbitrary, (fixture) => {
        const input = inputOf(fixture, true);
        expect(read(structuredClone(input))).toEqual(read(input));
      }),
    );
  });

  it("is future-blind: rows visible only after `at` never change the reading", () => {
    fc.assert(
      fc.property(fixtureArbitrary, (fixture) => {
        expect(read(inputOf(fixture, true))).toEqual(read(inputOf(fixture, false)));
      }),
    );
  });

  it("computes market cap in exact decimals, never in floating point", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2_000_000_000 }),
        fc.integer({ min: 1, max: 1_000_000 }),
        (shares, cents) => {
          const close = new Decimal(cents).div(100).toFixed(2);
          const result = read({
            view: marketView([candle("ALFA3", READING_DAY, close, 1)]),
            companies: [listing("C0", [["ALFA3", "on"]])],
            statements: [
              {
                company: "C0",
                form: "annual",
                periodEnd: "2026-06-30",
                version: 1,
                asOf: deliveredOn("2026-09-25"),
                basis: "consolidated",
                chart: "standard",
                fiscalYearStart: "2025-07-01",
                quarterStart: null,
                quarter: null,
                yearToDate: income("1"),
                balance: balance(),
                filedCapital: {
                  on: { capital: shares, treasury: 0 },
                  pn: { capital: 0, treasury: 0 },
                },
              },
            ],
            shareCounts: [shareCount("ALFA3", shares)],
            at: READING_AT,
          });
          const expected = new Decimal(shares).mul(cents).toNumber();
          expect(result.ok && result.value.companies[0]?.marketCap).toBe(expected);
        },
      ),
    );
  });
});
