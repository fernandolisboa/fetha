import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";
import type { CashDistributionRecord } from "@/modules/market-data";

import type { LedgerFill } from "./bookkeeping";
import { creditPaperDistributions, paperDistributionCreditsCentavos } from "./paper-distributions";

let seq = 0;
function fill(overrides: Partial<LedgerFill>): LedgerFill {
  seq += 1;
  return {
    ticker: "PETR4",
    assetClass: "stock",
    side: "buy",
    quantity: 100,
    price: "10" as DecimalString,
    session: "2026-09-01",
    seq,
    expiry: null,
    costsCentavos: 0,
    ...overrides,
  };
}

function dividend(overrides: Partial<CashDistributionRecord> = {}): CashDistributionRecord {
  return {
    ticker: "PETR4",
    kind: "dividend",
    amountPerShare: "0.50",
    lastComSession: "2026-09-10",
    paymentDate: "2026-09-20",
    ...overrides,
  };
}

const NO_FACTORS = new Map<string, never[]>();

describe("creditPaperDistributions", () => {
  it("credits the held position times the amount, on the payment date", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 100 })],
      [dividend()],
      "2026-09-20",
      NO_FACTORS,
    );
    expect(credits).toEqual([
      { ticker: "PETR4", kind: "dividend", creditedOn: "2026-09-20", amountCentavos: 5000 },
    ]);
  });

  it("credits nothing before the payment date", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 100 })],
      [dividend()],
      "2026-09-19",
      NO_FACTORS,
    );
    expect(credits).toEqual([]);
  });

  it("credits nothing for a zero or short position", () => {
    const flat = creditPaperDistributions(
      [fill({ quantity: 100, side: "buy" }), fill({ quantity: 100, side: "sell" })],
      [dividend()],
      "2026-09-20",
      NO_FACTORS,
    );
    expect(flat).toEqual([]);

    const short = creditPaperDistributions(
      [fill({ quantity: 100, side: "sell" })],
      [dividend()],
      "2026-09-20",
      NO_FACTORS,
    );
    expect(short).toEqual([]);
  });

  it("never credits a fill dated after the com session (no look-ahead)", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 100, session: "2026-09-11" })],
      [dividend({ lastComSession: "2026-09-10" })],
      "2026-09-20",
      NO_FACTORS,
    );
    expect(credits).toEqual([]);
  });

  it("credits JCP net of the 15% withholding, half-up on the rounded gross", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 100 })],
      [dividend({ kind: "jcp", amountPerShare: "0.47156696" })],
      "2026-09-20",
      NO_FACTORS,
    );
    // gross = round(100 * 0.47156696 * 100) = round(4715.6696) = 4716
    // withheld = round(4716 * 0.15) = round(707.4) = 707
    expect(credits).toEqual([
      { ticker: "PETR4", kind: "jcp", creditedOn: "2026-09-20", amountCentavos: 4716 - 707 },
    ]);
  });

  it("rounds the JCP withholding half-up when it lands exactly on .5 centavo", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 942 })],
      [dividend({ kind: "jcp", amountPerShare: "0.05" })],
      "2026-09-20",
      NO_FACTORS,
    );
    // gross = round(942 * 0.05 * 100) = round(4710) = 4710
    // withheld = round(4710 * 0.15) = round(706.5) = 707 (half-up)
    expect(credits).toEqual([
      { ticker: "PETR4", kind: "jcp", creditedOn: "2026-09-20", amountCentavos: 4710 - 707 },
    ]);
  });

  it("rounds the gross amount half-up when it lands exactly on .5 centavo", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 100 })],
      [dividend({ amountPerShare: "0.47005" })],
      "2026-09-20",
      NO_FACTORS,
    );
    // gross = round(100 * 0.47005 * 100) = round(4700.5) = 4701 (half-up)
    expect(credits).toEqual([
      { ticker: "PETR4", kind: "dividend", creditedOn: "2026-09-20", amountCentavos: 4701 },
    ]);
  });

  it("credits FII income gross, like a dividend", () => {
    const credits = creditPaperDistributions(
      [fill({ ticker: "HGLG11", quantity: 100 })],
      [dividend({ ticker: "HGLG11", kind: "income", amountPerShare: "0.90" })],
      "2026-09-20",
      NO_FACTORS,
    );
    expect(credits).toEqual([
      { ticker: "HGLG11", kind: "income", creditedOn: "2026-09-20", amountCentavos: 9000 },
    ]);
  });

  it("skips an undated distribution defensively", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 100 })],
      [dividend({ paymentDate: null })],
      "2026-09-20",
      NO_FACTORS,
    );
    expect(credits).toEqual([]);
  });

  it("splits a holding forward to the com session before crediting it", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 100, session: "2026-09-01" })],
      [dividend({ lastComSession: "2026-09-10" })],
      "2026-09-20",
      new Map([
        [
          "PETR4",
          [
            {
              ticker: "PETR4",
              exDate: "2026-09-05",
              asOf: "2026-09-05T00:00:00.000",
              factor: "0.5" as DecimalString,
            },
          ],
        ],
      ]),
    );
    // 100 shares split 2-for-1 by the ex-date (quantity ÷ factor), before the com
    // session: 200 shares held.
    expect(credits).toEqual([
      { ticker: "PETR4", kind: "dividend", creditedOn: "2026-09-20", amountCentavos: 10000 },
    ]);
  });
  it("skips the distribution when the holding's rebase was refused, rather than crediting the unadjusted quantity", () => {
    const credits = creditPaperDistributions(
      [fill({ quantity: 100, session: "2026-09-01" })],
      [dividend({ lastComSession: "2026-09-10" })],
      "2026-09-20",
      new Map([
        [
          "PETR4",
          [
            {
              ticker: "PETR4",
              exDate: "2026-09-05",
              asOf: "2026-09-05T00:00:00.000",
              factor: "0" as DecimalString,
            },
          ],
        ],
      ]),
    );
    expect(credits).toEqual([]);
  });

  it("credits the whole shares a bonus delivered on the holding, not on each purchase", () => {
    const bonus = {
      ticker: "PETR4",
      exDate: "2026-09-05",
      asOf: "2026-09-05T00:00:00.000",
      factor: "0.97087379" as DecimalString,
    };
    const credits = creditPaperDistributions(
      [
        fill({ quantity: 20, session: "2026-09-01" }),
        fill({ quantity: 30, session: "2026-09-02" }),
      ],
      [dividend({ lastComSession: "2026-09-10" })],
      "2026-09-20",
      new Map([["PETR4", [bonus]]]),
    );
    expect(credits).toEqual([
      { ticker: "PETR4", kind: "dividend", creditedOn: "2026-09-20", amountCentavos: 2550 },
    ]);
  });
});

describe("paperDistributionCreditsCentavos", () => {
  it("sums every credit's amount", () => {
    expect(
      paperDistributionCreditsCentavos([
        { ticker: "PETR4", kind: "dividend", creditedOn: "2026-09-20", amountCentavos: 100 },
        { ticker: "HGLG11", kind: "income", creditedOn: "2026-09-21", amountCentavos: 50 },
      ]),
    ).toBe(150);
  });

  it("is zero for no credits", () => {
    expect(paperDistributionCreditsCentavos([])).toBe(0);
  });
});

const arbitraryFills = fc.array(
  fc.record({
    quantity: fc.integer({ min: 1, max: 1000 }),
    side: fc.constantFrom("buy" as const, "sell" as const),
    day: fc.integer({ min: 1, max: 28 }),
  }),
  { minLength: 0, maxLength: 20 },
);

describe("creditPaperDistributions (no look-ahead property)", () => {
  it("a fill dated after the com session never changes a distribution's credit", () => {
    fc.assert(
      fc.property(
        arbitraryFills,
        fc.integer({ min: 11, max: 28 }),
        fc.integer({ min: 1, max: 1000 }),
        fc.constantFrom<"buy" | "sell">("buy", "sell"),
        (rows, lateDay, lateQuantity, lateSide) => {
          const comSession = "2026-09-10";
          const baseline = rows.map((row) =>
            fill({
              quantity: row.quantity,
              side: row.side,
              session: `2026-09-${String(row.day).padStart(2, "0")}`,
            }),
          );
          const withLateFill = [
            ...baseline,
            fill({
              quantity: lateQuantity,
              side: lateSide,
              session: `2026-09-${String(lateDay).padStart(2, "0")}`,
            }),
          ];
          const distribution = dividend({ lastComSession: comSession, paymentDate: "2026-09-30" });
          const before = creditPaperDistributions(
            baseline,
            [distribution],
            "2026-09-30",
            NO_FACTORS,
          );
          const after = creditPaperDistributions(
            withLateFill,
            [distribution],
            "2026-09-30",
            NO_FACTORS,
          );
          expect(after).toEqual(before);
        },
      ),
    );
  });
});
