import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DecimalString, ForexAccountCurrency } from "@fetha/contracts";
import type { MarketView, Quote, Result, TruncationReport } from "../api";
import { markForexAccount } from "../internal/forex/mark-forex-account";
import { priceForexOperation } from "../internal/forex/price-forex-operation";
import { FOREX_PROVENANCE_BASE } from "../test/forex-support";
import {
  instantAtHour,
  markForexAccountInputArbitrary,
  priceForexOperationInputArbitrary,
  WINDOW_HOURS,
} from "./forex-arbitraries";

// ADR-0083 section 5: the own pair serves its conversion leg before its reciprocal is looked
// at, so a row of the reciprocal can never change a figure.
const cases: { pair: string; reciprocal: string; account: ForexAccountCurrency }[] = [
  { pair: "USDJPY", reciprocal: "JPYUSD", account: "USD" },
  { pair: "USDCAD", reciprocal: "CADUSD", account: "USD" },
  { pair: "GBPUSD", reciprocal: "USDGBP", account: "GBP" },
  { pair: "EURUSD", reciprocal: "USDEUR", account: "EUR" },
];

function reciprocalQuotes(ticker: string): fc.Arbitrary<Quote[]> {
  return fc
    .uniqueArray(
      fc.record({
        hour: fc.integer({ min: 0, max: WINDOW_HOURS + 100 }),
        price: fc.integer({ min: 1, max: 2_000_000 }),
      }),
      { selector: (row) => row.hour, minLength: 1, maxLength: 6 },
    )
    .map((rows) =>
      rows.map(({ hour, price }) => {
        const value = (price / 1e6).toFixed(6) as DecimalString;
        return { ticker, asOf: instantAtHour(hour), bid: value, ask: value, last: value };
      }),
    );
}

const caseArbitrary = fc
  .constantFrom(...cases)
  .chain((c) => reciprocalQuotes(c.reciprocal).map((rows) => ({ ...c, rows })));

function withReciprocal(view: MarketView, quotes: Quote[]): MarketView {
  return { ...view, quotes: [...view.quotes, ...quotes] };
}

// The reciprocal is not a referenced instrument, so its rows only ever add an
// `unreferenced_instrument` report.
function expectSameExceptReciprocalTruncation<
  T extends { provenance: { truncated: TruncationReport[] } },
>(without: Result<T>, withRows: Result<T>, reciprocal: string): void {
  if (!without.ok || !withRows.ok) {
    expect(withRows).toEqual(without);
    return;
  }
  const strip = (value: T) => ({ ...value, provenance: { ...value.provenance, truncated: null } });
  expect(strip(withRows.value)).toEqual(strip(without.value));
  expect(
    withRows.value.provenance.truncated.filter((report) => report.ticker !== reciprocal),
  ).toEqual(without.value.provenance.truncated);
  for (const report of withRows.value.provenance.truncated) {
    if (report.ticker === reciprocal) expect(report.reason).toBe("unreferenced_instrument");
  }
}

describe("a reciprocal row never changes a forex figure (ADR-0083 section 5, review of #413)", () => {
  it("priceForexOperation is deep-equal with and without reciprocal rows", () => {
    fc.assert(
      fc.property(
        priceForexOperationInputArbitrary,
        caseArbitrary,
        (generated, { pair, reciprocal, account, rows }) => {
          const input = {
            ...generated,
            account: { currency: account },
            instrument: { ...generated.instrument, pair },
          };
          expectSameExceptReciprocalTruncation(
            priceForexOperation(input, FOREX_PROVENANCE_BASE),
            priceForexOperation(
              { ...input, view: withReciprocal(input.view, rows) },
              FOREX_PROVENANCE_BASE,
            ),
            reciprocal,
          );
        },
      ),
    );
  });

  it("markForexAccount is deep-equal with and without reciprocal rows", () => {
    fc.assert(
      fc.property(
        markForexAccountInputArbitrary,
        caseArbitrary,
        (generated, { pair, reciprocal, account, rows }) => {
          const input = {
            ...generated,
            account: { currency: account },
            operations: generated.operations.map((operation) => ({
              ...operation,
              instrument: { ...operation.instrument, pair },
            })),
          };
          expectSameExceptReciprocalTruncation(
            markForexAccount(input, FOREX_PROVENANCE_BASE),
            markForexAccount(
              { ...input, view: withReciprocal(input.view, rows) },
              FOREX_PROVENANCE_BASE,
            ),
            reciprocal,
          );
        },
      ),
    );
  });

  it("the cases reach priced artifacts, so the comparison is not vacuous", () => {
    const priced = fc
      .sample(fc.tuple(priceForexOperationInputArbitrary, caseArbitrary), {
        numRuns: 200,
        seed: 413,
      })
      .filter(
        ([generated, { pair, account }]) =>
          priceForexOperation(
            {
              ...generated,
              account: { currency: account },
              instrument: { ...generated.instrument, pair },
            },
            FOREX_PROVENANCE_BASE,
          ).ok,
      );
    expect(priced.length).toBeGreaterThan(50);
  });
});
