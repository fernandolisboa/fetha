import { Decimal } from "decimal.js";
import { decimalStringSchema, sessionDateSchema, type SessionDate } from "@fetha/contracts";
import {
  expectedRangeThresholds,
  type ExpectedRange,
  type ExpectedRangeBand,
  type ExpectedRangeImplied,
  type ExpectedRangeRecord,
} from "@fetha/engine";

const decimal = (value: string) => decimalStringSchema.parse(value);
export const sessionOf = (value: string): SessionDate => sessionDateSchema.parse(value);

const shifted = (value: string, by: number) => decimal(new Decimal(value).plus(by).toFixed());

export const bands = (low: string, high: string): ExpectedRangeBand[] => [
  { deviations: 1, low: decimal(low), high: decimal(high) },
  { deviations: 2, low: shifted(low, -1.5), high: shifted(high, 1.5) },
];

export const record = (narrow: string, wide: string): ExpectedRangeRecord => ({
  from: sessionOf("2017-03-01"),
  to: sessionOf("2026-11-20"),
  sessions: 2000,
  windows: 100,
  inside: [
    { deviations: 1, rate: decimal(narrow) },
    { deviations: 2, rate: decimal(wide) },
  ],
});

export const implied = (
  comparison: ExpectedRangeImplied["comparison"],
  session = "2026-12-22",
): ExpectedRangeImplied => ({
  session: sessionOf(session),
  impliedVolatility: decimal("0.3"),
  recentVolatility: decimal("0.2449"),
  ratio: decimal("1.22"),
  comparison,
  horizon: 20,
  bands: bands("34.5", "41.5"),
});

export function expectedRange(overrides: Partial<ExpectedRange> = {}): ExpectedRange {
  return {
    session: sessionOf("2026-12-22"),
    price: decimal("38"),
    volatility: decimal("0.2449"),
    horizons: [
      { horizon: 5, bands: bands("36.5", "39.5"), record: record("0.675", "0.938") },
      { horizon: 10, bands: bands("35.9", "40.2"), record: record("0.694", "0.934") },
      { horizon: 20, bands: bands("34.9", "41.3"), record: null },
    ],
    implied: implied("higher"),
    thresholds: expectedRangeThresholds,
    notes: [],
    provenance: { truncated: [] } as unknown as ExpectedRange["provenance"],
    ...overrides,
  };
}

export const aheadSessions: SessionDate[] = Array.from({ length: 20 }, (_, index) =>
  sessionOf(new Date(Date.UTC(2027, 0, 4 + index)).toISOString().slice(0, 10)),
);
