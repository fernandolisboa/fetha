import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import {
  exchangeRateValuationThresholds,
  type ExchangeRateStanding,
  type ExchangeRateValuation,
} from "@fetha/engine";

const day = (date: string) => sessionDateSchema.parse(date);
const figure = (value: string) => decimalStringSchema.parse(value);
const month = (date: string, value: string) => ({ month: day(date), value: figure(value) });

export const standing = (over: Partial<ExchangeRateStanding> = {}): ExchangeRateStanding => ({
  from: day("1999-01-01"),
  to: day("2026-09-01"),
  months: 333,
  shareBelow: figure("0.8529"),
  average: figure("4.4147"),
  distance: figure("0.2813"),
  verdict: "expensive",
  ...over,
});

export const recentStanding = (over: Partial<ExchangeRateStanding> = {}): ExchangeRateStanding =>
  standing({
    from: day("2016-10-01"),
    months: 120,
    shareBelow: figure("0.7583"),
    average: figure("5.0302"),
    distance: figure("0.1246"),
    ...over,
  });

export const realReading: NonNullable<ExchangeRateValuation["real"]> = {
  indexMonth: day("2026-09-01"),
  monthsBehind: 3,
  points: [
    month("1999-01-01", "4.1000"),
    month("2002-10-01", "7.3900"),
    month("2011-07-01", "2.4300"),
    month("2026-09-01", "5.3000"),
  ],
  highest: month("2002-10-01", "7.3900"),
  lowest: month("2011-07-01", "2.4300"),
  all: standing(),
  recent: recentStanding(),
};

export const interestReading: NonNullable<ExchangeRateValuation["interest"]> = {
  domestic: { date: day("2026-12-22"), annualRate: figure("0.1365") },
  foreign: { date: day("2026-12-22"), annualRate: figure("0.0414") },
  foreignEffective: figure("0.042856"),
  breakEven: {
    invested: { change: figure("0.089785"), rate: figure("6.1647") },
    idle: { change: figure("0.136500"), rate: figure("6.4290") },
  },
};

export const valuation: ExchangeRateValuation = {
  date: day("2026-12-23"),
  rate: figure("5.6568"),
  real: realReading,
  missing: null,
  interest: interestReading,
  thresholds: exchangeRateValuationThresholds,
  notes: [],
  provenance: {
    engineVersion: "test",
    pricingModel: "bsm_continuous_yield",
    dataVersion: null,
    datasetNotes: [],
    truncated: [],
  },
};
